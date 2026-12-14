use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Result, bail};
use serde::Deserialize;
use tokio::sync::Mutex;
use tokio::time::Instant;

const BUILD_URL: &str = "https://api.jup.ag/swap/v2/build";
/// Keyless limit is 0.5 req/s, the free key 1 req/s.
const KEYLESS_INTERVAL: Duration = Duration::from_millis(2_100);
const KEYED_INTERVAL: Duration = Duration::from_millis(1_050);

pub struct BuildParams<'a> {
    pub input_mint: &'a str,
    pub output_mint: &'a str,
    pub amount: u64,
    pub taker: &'a str,
    pub slippage_bps: u16,
    /// Restrict routing to these DEX labels; empty means any.
    pub dexes: &'a [&'a str],
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Build {
    #[serde(with = "string_u64")]
    pub in_amount: u64,
    #[serde(with = "string_u64")]
    pub out_amount: u64,
    #[serde(with = "string_u64")]
    pub other_amount_threshold: u64,
    pub route_plan: Vec<RouteStep>,
    pub compute_budget_instructions: Vec<JupInstruction>,
    pub setup_instructions: Vec<JupInstruction>,
    pub swap_instruction: JupInstruction,
    pub cleanup_instruction: Option<JupInstruction>,
    #[serde(default)]
    pub other_instructions: Vec<JupInstruction>,
    #[serde(default)]
    pub addresses_by_lookup_table_address: Option<HashMap<String, Vec<String>>>,
    pub blockhash_with_metadata: BlockhashMeta,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteStep {
    pub swap_info: SwapInfo,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwapInfo {
    pub amm_key: String,
    pub label: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JupInstruction {
    pub program_id: String,
    pub accounts: Vec<JupAccount>,
    pub data: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JupAccount {
    pub pubkey: String,
    pub is_signer: bool,
    pub is_writable: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BlockhashMeta {
    pub blockhash: Vec<u8>,
}

#[derive(Clone)]
pub struct JupiterClient {
    http: reqwest::Client,
    api_key: Option<String>,
    next_slot: Arc<Mutex<Instant>>,
}

impl JupiterClient {
    pub fn new(api_key: Option<String>) -> Self {
        Self {
            http: reqwest::Client::new(),
            api_key,
            next_slot: Arc::new(Mutex::new(Instant::now())),
        }
    }

    pub async fn build(&self, params: &BuildParams<'_>) -> Result<Build> {
        self.wait_for_rate_limit().await;
        let mut query = vec![
            ("inputMint", params.input_mint.to_owned()),
            ("outputMint", params.output_mint.to_owned()),
            ("amount", params.amount.to_string()),
            ("taker", params.taker.to_owned()),
            ("slippageBps", params.slippage_bps.to_string()),
        ];
        if !params.dexes.is_empty() {
            query.push(("dexes", params.dexes.join(",")));
        }
        let mut request = self.http.get(BUILD_URL).query(&query);
        if let Some(key) = &self.api_key {
            request = request.header("x-api-key", key);
        }
        let res = request.send().await?;
        let status = res.status();
        let body = res.text().await?;
        if !status.is_success() {
            bail!(
                "Jupiter {status}: {}",
                body.chars().take(300).collect::<String>()
            );
        }
        Ok(serde_json::from_str(&body)?)
    }

    async fn wait_for_rate_limit(&self) {
        let interval = if self.api_key.is_some() {
            KEYED_INTERVAL
        } else {
            KEYLESS_INTERVAL
        };
        let mut next_slot = self.next_slot.lock().await;
        let now = Instant::now();
        let start = (*next_slot).max(now);
        *next_slot = start + interval;
        drop(next_slot);
        tokio::time::sleep_until(start).await;
    }
}

mod string_u64 {
    use serde::{Deserialize, Deserializer};

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u64, D::Error> {
        String::deserialize(deserializer)?
            .parse()
            .map_err(serde::de::Error::custom)
    }
}
