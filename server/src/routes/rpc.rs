//! Browser JSON-RPC proxy: Privy and the web app need a mainnet RPC that accepts browser
//! origins (the public one 403s them) without shipping our Helius key to the client.

use axum::Json;
use axum::extract::State;
use serde_json::Value;

use crate::error::{AppError, AppResult};
use crate::state::AppState;

/// What wallet signing and the app's reads need; nothing scan-heavy (getProgramAccounts) or
/// state-changing beyond sending a signed transaction.
const ALLOWED_METHODS: &[&str] = &[
    "getAccountInfo",
    "getBalance",
    "getBlockHeight",
    "getEpochInfo",
    "getFeeForMessage",
    "getGenesisHash",
    "getHealth",
    "getLatestBlockhash",
    "getMinimumBalanceForRentExemption",
    "getMultipleAccounts",
    "getRecentPrioritizationFees",
    "getSignatureStatuses",
    "getSignaturesForAddress",
    "getSlot",
    "getTokenAccountBalance",
    "getTokenAccountsByOwner",
    "getTransaction",
    "getVersion",
    "isBlockhashValid",
    "sendTransaction",
    "simulateTransaction",
];
const MAX_BATCH: usize = 20;

/// ponytail: unauthenticated (Privy calls it without our token), so only the allowlist and CORS
/// guard it; add a per-IP rate limit if credits get burned.
pub async fn proxy(State(state): State<AppState>, Json(body): Json<Value>) -> AppResult<Json<Value>> {
    let methods: Vec<&str> = match &body {
        Value::Array(batch) => batch.iter().filter_map(|r| r["method"].as_str()).collect(),
        request => request["method"].as_str().into_iter().collect(),
    };
    tracing::info!(?methods, allowed = is_allowed(&body), "rpc proxy");
    if !is_allowed(&body) {
        return Err(AppError::BadRequest("RPC method not allowed".into()));
    }
    Ok(Json(state.rpc.forward(&body).await?))
}

fn is_allowed(body: &Value) -> bool {
    let allowed = |request: &Value| request["method"].as_str().is_some_and(|m| ALLOWED_METHODS.contains(&m));
    match body {
        Value::Array(batch) => !batch.is_empty() && batch.len() <= MAX_BATCH && batch.iter().all(allowed),
        request => allowed(request),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_allowlisted_methods_pass_single_and_batch() {
        assert!(is_allowed(&json!({"method": "simulateTransaction"})));
        assert!(is_allowed(&json!([{"method": "getLatestBlockhash"}, {"method": "sendTransaction"}])));
        assert!(!is_allowed(&json!({"method": "getProgramAccounts"})));
        assert!(!is_allowed(&json!([{"method": "getBalance"}, {"method": "requestAirdrop"}])));
        assert!(!is_allowed(&json!([])));
        assert!(!is_allowed(&json!({"no": "method"})));
    }
}
