//! `POST /trade`: the web app's trade button. Same pipeline, rules and caps as a tweet; the
//! app shows `/preview` and asks the user to confirm before calling this.

use axum::Json;
use axum::extract::State;
use axum::http::HeaderMap;
use redis::AsyncCommands;
use serde::Deserialize;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::routes::auth::Caller;
use crate::services::preview::{self, Preview};
use crate::state::AppState;

const MAX_COMMAND_CHARS: usize = 280;
const TRADES_PER_MINUTE: u64 = 5;
/// How long a confirmed trade's key blocks a resend (double clicks, retries).
const IDEMPOTENCY_SECS: u64 = 60;
const IDEMPOTENCY_HEADER: &str = "idempotency-key";
const MAX_IDEMPOTENCY_KEY_LEN: usize = 64;

#[derive(Deserialize)]
pub struct TradeInput {
    text: String,
}

pub async fn trade(
    State(state): State<AppState>,
    caller: Caller,
    headers: HeaderMap,
    Json(input): Json<TradeInput>,
) -> AppResult<Json<Preview>> {
    let user = caller.registered()?;
    if input.text.chars().count() > MAX_COMMAND_CHARS {
        return Err(AppError::BadRequest("command too long".into()));
    }
    let key = idempotency_key(&headers)?;
    admit(&state, user.id, key).await?;
    Ok(Json(preview::execute(&state, user.id, &input.text).await))
}

fn idempotency_key(headers: &HeaderMap) -> AppResult<&str> {
    headers
        .get(IDEMPOTENCY_HEADER)
        .and_then(|v| v.to_str().ok())
        .filter(|k| is_valid_key(k))
        .ok_or_else(|| AppError::BadRequest(format!("send a unique {IDEMPOTENCY_HEADER} header per trade")))
}

fn is_valid_key(key: &str) -> bool {
    (1..=MAX_IDEMPOTENCY_KEY_LEN).contains(&key.len()) && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// Rejects a replayed key, then counts the trade against the user's per-minute budget.
async fn admit(state: &AppState, user_id: Uuid, key: &str) -> AppResult<()> {
    let mut redis = state.redis.clone();
    let claimed: Option<String> = redis::cmd("SET")
        .arg(format!("trade:idem:{user_id}:{key}"))
        .arg(1)
        .arg("NX")
        .arg("EX")
        .arg(IDEMPOTENCY_SECS)
        .query_async(&mut redis)
        .await?;
    if claimed.is_none() {
        return Err(AppError::Conflict("this trade was already sent".into()));
    }
    let minute = chrono::Utc::now().timestamp() / 60;
    let rate_key = format!("trade:rate:{user_id}:{minute}");
    let count: u64 = redis.incr(&rate_key, 1).await?;
    if count == 1 {
        let _: () = redis.expire(&rate_key, 60).await?;
    }
    if count > TRADES_PER_MINUTE {
        return Err(AppError::TooManyRequests("too many trades, wait a minute"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn idempotency_keys_are_short_and_plain() {
        assert!(is_valid_key("3f2c9a1e-7b4d-4c1a-9e2f-0a1b2c3d4e5f"));
        assert!(!is_valid_key(""));
        assert!(!is_valid_key("a b"));
        assert!(!is_valid_key(&"a".repeat(65)));
    }
}
