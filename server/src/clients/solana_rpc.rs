use std::time::Duration;

use anyhow::{Context, Result, bail};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

const TOKEN_PROGRAMS: [&str; 2] = [
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
];

const CONFIRM_POLL: Duration = Duration::from_secs(2);
const CONFIRM_ATTEMPTS: u32 = 30;

pub enum Confirmation {
    Confirmed,
    Failed(String),
    /// Not seen as confirmed before we stopped polling; it may still land.
    Unknown,
}

#[derive(Debug, Clone)]
pub struct TokenHolding {
    pub mint: String,
    pub raw: u64,
    pub decimals: u8,
    /// Owning token program (Token or Token-2022).
    pub program: String,
}

#[derive(Clone)]
pub struct SolanaRpc {
    http: reqwest::Client,
    url: String,
}

impl SolanaRpc {
    pub fn new(url: &str) -> Self {
        Self {
            http: reqwest::Client::new(),
            url: url.to_owned(),
        }
    }

    /// Compute units the transaction would consume. Signatures are not verified and the
    /// blockhash is replaced, so an unsigned transaction can be simulated.
    pub async fn simulate_units(&self, transaction_base64: &str) -> Result<u64> {
        let config =
            json!({ "encoding": "base64", "sigVerify": false, "replaceRecentBlockhash": true });
        let result: Value = self
            .call("simulateTransaction", json!([transaction_base64, config]))
            .await?;
        let value = &result["value"];
        if !value["err"].is_null() {
            let logs: Vec<&str> = value["logs"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
            let tail = logs[logs.len().saturating_sub(4)..].join(" | ");
            bail!("simulation failed: {} {tail}", value["err"]);
        }
        value["unitsConsumed"]
            .as_u64()
            .context("simulation returned no unitsConsumed")
    }

    pub async fn balance(&self, address: &str) -> Result<u64> {
        let result: Value = self.call("getBalance", json!([address])).await?;
        result["value"].as_u64().context("getBalance returned no value")
    }

    pub async fn latest_blockhash(&self) -> Result<String> {
        let result: Value = self
            .call("getLatestBlockhash", json!([{ "commitment": "confirmed" }]))
            .await?;
        result["value"]["blockhash"]
            .as_str()
            .map(str::to_owned)
            .context("getLatestBlockhash returned no blockhash")
    }

    /// Raw balance of `mint` across the owner's token accounts (both token programs).
    pub async fn token_balance(&self, owner: &str, mint: &str) -> Result<u64> {
        Ok(self
            .token_accounts(owner)
            .await?
            .into_iter()
            .find(|t| t.mint == mint)
            .map_or(0, |t| t.raw))
    }

    /// Non-empty token holdings by mint, summed across accounts, for both token programs.
    pub async fn token_accounts(&self, owner: &str) -> Result<Vec<TokenHolding>> {
        let mut holdings: Vec<TokenHolding> = Vec::new();
        for program in TOKEN_PROGRAMS {
            let params = json!([owner, { "programId": program }, { "encoding": "jsonParsed" }]);
            let result: Value = self.call("getTokenAccountsByOwner", params).await?;
            for account in result["value"].as_array().into_iter().flatten() {
                let info = &account["account"]["data"]["parsed"]["info"];
                let (Some(mint), Some(raw), Some(decimals)) = (
                    info["mint"].as_str(),
                    info["tokenAmount"]["amount"].as_str().and_then(|a| a.parse::<u64>().ok()),
                    info["tokenAmount"]["decimals"].as_u64(),
                ) else {
                    continue;
                };
                match holdings.iter_mut().find(|h| h.mint == mint) {
                    Some(holding) => holding.raw = holding.raw.saturating_add(raw),
                    None => holdings.push(TokenHolding {
                        mint: mint.to_owned(),
                        raw,
                        decimals: decimals as u8,
                        program: program.to_string(),
                    }),
                }
            }
        }
        holdings.retain(|h| h.raw > 0);
        Ok(holdings)
    }

    pub async fn confirm(&self, signature: &str) -> Result<Confirmation> {
        for _ in 0..CONFIRM_ATTEMPTS {
            let result: Value = self
                .call("getSignatureStatuses", json!([[signature]]))
                .await?;
            let status = &result["value"][0];
            if !status["err"].is_null() {
                return Ok(Confirmation::Failed(status["err"].to_string()));
            }
            if matches!(
                status["confirmationStatus"].as_str(),
                Some("confirmed" | "finalized")
            ) {
                return Ok(Confirmation::Confirmed);
            }
            tokio::time::sleep(CONFIRM_POLL).await;
        }
        Ok(Confirmation::Unknown)
    }

    /// Sends a raw JSON-RPC body (single or batch) and returns the raw response.
    pub async fn forward(&self, body: &Value) -> Result<Value> {
        Ok(self.http.post(&self.url).json(body).send().await?.json().await?)
    }

    async fn call<T: DeserializeOwned>(&self, method: &str, params: Value) -> Result<T> {
        let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        let response: Value = self
            .http
            .post(&self.url)
            .json(&body)
            .send()
            .await?
            .json()
            .await?;
        if let Some(error) = response.get("error") {
            bail!("RPC {method} failed: {error}");
        }
        Ok(serde_json::from_value(response["result"].clone())?)
    }
}
