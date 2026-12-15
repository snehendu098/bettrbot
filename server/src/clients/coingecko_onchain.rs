//! CoinGecko onchain wallet and holder analytics (Analyst+): wallet PnL and trades, top
//! traders, top holders, holder count history. Solana only.

use anyhow::Result;
use serde::{Deserialize, Deserializer, Serialize};

use super::coingecko::CoingeckoClient;

const NETWORK: &str = "solana";

/// CoinGecko sends decimals as strings (sometimes numbers, sometimes null).
fn f64_lenient<'de, D: Deserializer<'de>>(d: D) -> Result<Option<f64>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Raw {
        Num(f64),
        Text(String),
    }
    Ok(match Option::<Raw>::deserialize(d)? {
        Some(Raw::Num(n)) => Some(n),
        Some(Raw::Text(s)) => s.parse().ok(),
        None => None,
    })
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct WalletPnl {
    #[serde(deserialize_with = "f64_lenient", default)]
    pub total_realized_pnl_usd: Option<f64>,
    #[serde(deserialize_with = "f64_lenient", default)]
    pub total_unrealized_pnl_usd: Option<f64>,
    #[serde(default)]
    pub token_stats: Vec<TokenPnl>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct TokenPnl {
    pub address: String,
    pub symbol: String,
    #[serde(deserialize_with = "f64_lenient", default)]
    pub realized_pnl_usd: Option<f64>,
    #[serde(deserialize_with = "f64_lenient", default)]
    pub unrealized_pnl_usd: Option<f64>,
    #[serde(deserialize_with = "f64_lenient", default)]
    pub average_buy_price_usd: Option<f64>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct WalletTrade {
    pub block_timestamp: chrono::DateTime<chrono::Utc>,
    pub tx_hash: String,
    pub kind: String,
    pub from_token_address: String,
    pub to_token_address: String,
    #[serde(deserialize_with = "f64_lenient", default)]
    pub from_token_amount: Option<f64>,
    #[serde(deserialize_with = "f64_lenient", default)]
    pub to_token_amount: Option<f64>,
    #[serde(deserialize_with = "f64_lenient", default)]
    pub volume_in_usd: Option<f64>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct TopTrader {
    pub address: String,
    #[serde(deserialize_with = "f64_lenient", default)]
    pub realized_pnl_usd: Option<f64>,
    #[serde(deserialize_with = "f64_lenient", default)]
    pub unrealized_pnl_usd: Option<f64>,
    #[serde(deserialize_with = "f64_lenient", default)]
    pub token_balance: Option<f64>,
    #[serde(default)]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct TopHolder {
    pub address: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(deserialize_with = "f64_lenient", default)]
    pub percentage: Option<f64>,
}

#[derive(Deserialize)]
struct Data<T> {
    data: T,
}

#[derive(Deserialize)]
struct Item<T> {
    attributes: T,
}

impl CoingeckoClient {
    /// Realized and unrealized PnL of a wallet on Solana, per token.
    pub async fn wallet_pnl(&self, wallet: &str) -> Result<WalletPnl> {
        let path = format!("/onchain/wallets/{wallet}/pnl?networks={NETWORK}");
        Ok(self.get::<Data<Item<WalletPnl>>>(&path).await?.data.attributes)
    }

    /// A wallet's swaps on Solana, newest first: the last 7 days, or `[from, to]` (at most 30
    /// days apart, `to` not in the future).
    pub async fn wallet_trades(
        &self,
        wallet: &str,
        per_page: u32,
        window: Option<(chrono::DateTime<chrono::Utc>, chrono::DateTime<chrono::Utc>)>,
    ) -> Result<Vec<WalletTrade>> {
        const FORMAT: &str = "%Y-%m-%dT%H:%M";
        let range = window
            .map(|(from, to)| format!("&from={}&to={}", from.format(FORMAT), to.format(FORMAT)))
            .unwrap_or_default();
        let path = format!("/onchain/networks/{NETWORK}/wallets/{wallet}/trades?per_page={per_page}{range}");
        let page: Data<Vec<Item<WalletTrade>>> = self.get(&path).await?;
        Ok(page.data.into_iter().map(|t| t.attributes).collect())
    }

    /// The token's most profitable traders (beta; tokens created after Sep 2023).
    pub async fn top_traders(&self, mint: &str, count: u32) -> Result<Vec<TopTrader>> {
        #[derive(Deserialize)]
        struct Traders {
            traders: Vec<TopTrader>,
        }
        let path = format!(
            "/onchain/networks/{NETWORK}/tokens/{mint}/top_traders?traders={count}&include_address_label=true"
        );
        Ok(self.get::<Data<Item<Traders>>>(&path).await?.data.attributes.traders)
    }

    pub async fn top_holders(&self, mint: &str, count: u32) -> Result<Vec<TopHolder>> {
        #[derive(Deserialize)]
        struct Holders {
            holders: Vec<TopHolder>,
        }
        let path = format!("/onchain/networks/{NETWORK}/tokens/{mint}/top_holders?holders={count}");
        Ok(self.get::<Data<Item<Holders>>>(&path).await?.data.attributes.holders)
    }

    /// Holder counts over the last 7 days, oldest first.
    pub async fn holders_week(&self, mint: &str) -> Result<Vec<u64>> {
        #[derive(Deserialize)]
        struct Snapshot {
            token_holders_list: Vec<(String, u64)>,
        }
        let path = format!("/onchain/networks/{NETWORK}/tokens/{mint}/holders_chart?timeframe=seven_days");
        let snapshot = self.get::<Data<Item<Snapshot>>>(&path).await?.data.attributes;
        Ok(snapshot.token_holders_list.into_iter().map(|(_, count)| count).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn decimal_strings_numbers_and_nulls_parse() {
        let pnl: Data<Item<WalletPnl>> = serde_json::from_value(json!({"data": {"attributes": {
            "total_realized_pnl_usd": "12.5", "total_unrealized_pnl_usd": 0,
            "token_stats": [{"address": "M", "symbol": "WIF", "realized_pnl_usd": "1.25",
                              "unrealized_pnl_usd": null, "average_buy_price_usd": "0.5"}]}}}))
        .unwrap();
        let pnl = pnl.data.attributes;
        assert_eq!((pnl.total_realized_pnl_usd, pnl.total_unrealized_pnl_usd), (Some(12.5), Some(0.0)));
        assert_eq!(pnl.token_stats[0].unrealized_pnl_usd, None);
        assert_eq!(pnl.token_stats[0].average_buy_price_usd, Some(0.5));

        let holders: Vec<TopHolder> = serde_json::from_value(json!([
            {"rank": 1, "address": "A", "label": null, "amount": "9", "percentage": "10.6207"}
        ]))
        .unwrap();
        assert_eq!(holders[0].percentage, Some(10.6207));
    }
}
