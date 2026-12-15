use std::collections::HashMap;

use anyhow::{Context, Result, bail};
use rust_decimal::Decimal;
use rust_decimal::prelude::FromPrimitive;
use serde::Deserialize;
use serde::de::DeserializeOwned;

const API_URL: &str = "https://pro-api.coingecko.com/api/v3";
const NETWORK: &str = "solana";
const TOKEN_ID_PREFIX: &str = "solana_";
const PER_PAGE_MAX: u32 = 250;

/// One perpetual market on a derivatives exchange. `index_id` is the base coin ("SOL").
#[derive(Debug, Clone, Deserialize)]
pub struct PerpTicker {
    pub exchange_id: String,
    pub symbol: String,
    pub index_id: Option<String>,
    pub coin_id: Option<String>,
    /// Last price on the venue (a decimal string).
    pub price: Option<Decimal>,
    pub index: Option<f64>,
    /// Coingecko's funding figure for the venue; units are not documented.
    pub funding_rate: Option<f64>,
    pub open_interest: Option<f64>,
}

/// Pool with the facts our safety checks and routing need.
#[derive(Debug, Clone)]
pub struct Pool {
    pub address: String,
    pub dex: String,
    pub base_mint: String,
    pub quote_mint: String,
    pub reserve_usd: Decimal,
    pub created_at: Option<chrono::DateTime<chrono::Utc>>,
    pub buys_24h: u64,
    pub sells_24h: u64,
}

/// Token found by symbol search, with liquidity summed over its pools.
#[derive(Debug, Clone)]
pub struct TokenMatch {
    pub mint: String,
    pub symbol: String,
    pub coingecko_coin_id: Option<String>,
    pub reserve_usd: Decimal,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TokenInfo {
    pub address: String,
    pub symbol: String,
    pub decimals: u8,
    pub coingecko_coin_id: Option<String>,
    pub gt_score: Option<f64>,
    #[serde(default)]
    pub gt_verified: bool,
    pub mint_authority: Option<String>,
    pub freeze_authority: Option<String>,
    pub is_honeypot: Option<String>,
    pub holders: Option<Holders>,
    pub launchpad_details: Option<LaunchpadDetails>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Holders {
    pub distribution_percentage: Option<HashMap<String, String>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LaunchpadDetails {
    pub graduation_percentage: Option<f64>,
    pub completed: Option<bool>,
}

#[derive(Deserialize)]
struct Envelope<T> {
    data: T,
    #[serde(default = "Vec::new")]
    included: Vec<Resource<IncludedToken>>,
}

#[derive(Deserialize)]
struct Resource<A> {
    id: String,
    attributes: A,
    #[serde(default)]
    relationships: Option<PoolRelationships>,
}

#[derive(Deserialize)]
struct IncludedToken {
    symbol: String,
    coingecko_coin_id: Option<String>,
}

#[derive(Deserialize)]
struct PoolAttributes {
    address: String,
    reserve_in_usd: Option<Decimal>,
    pool_created_at: Option<chrono::DateTime<chrono::Utc>>,
    transactions: Option<HashMap<String, TxCounts>>,
}

#[derive(Deserialize)]
struct TxCounts {
    buys: u64,
    sells: u64,
}

#[derive(Deserialize)]
struct PoolRelationships {
    base_token: Relation,
    quote_token: Relation,
    dex: Relation,
}

#[derive(Deserialize)]
struct Relation {
    data: RelationData,
}

#[derive(Deserialize)]
struct RelationData {
    id: String,
}

#[derive(Deserialize)]
struct TokenPriceAttributes {
    token_prices: HashMap<String, Option<Decimal>>,
}

#[derive(Clone)]
pub struct CoingeckoClient {
    http: reqwest::Client,
    api_key: String,
    /// Token names/symbols/logos barely change; cached for the process lifetime.
    meta_cache: std::sync::Arc<std::sync::Mutex<HashMap<String, TokenMeta>>>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TokenQuote {
    pub price_usd: f64,
    pub change_24h: Option<f64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TokenMeta {
    pub symbol: String,
    pub name: String,
    pub image: Option<String>,
}

/// Max addresses per onchain batch call.
const BATCH: usize = 30;

impl CoingeckoClient {
    pub fn new(api_key: &str) -> Self {
        Self {
            http: reqwest::Client::new(),
            api_key: api_key.to_owned(),
            meta_cache: Default::default(),
        }
    }

    /// USD price and 24h change per mint; mints Coingecko can't price are absent.
    pub async fn token_quotes(&self, mints: &[String]) -> Result<HashMap<String, TokenQuote>> {
        let mut quotes = HashMap::new();
        for chunk in mints.chunks(BATCH) {
            let path = format!(
                "/onchain/simple/networks/{NETWORK}/token_price/{}?include_24hr_price_change=true",
                chunk.join(",")
            );
            quotes.extend(parse_quotes(&self.get::<serde_json::Value>(&path).await?));
        }
        // Onchain pricing returns null for some majors (USDC); fall back to aggregated prices.
        let unpriced: Vec<&str> = mints.iter().map(String::as_str).filter(|m| !quotes.contains_key(*m)).collect();
        for chunk in unpriced.chunks(BATCH) {
            let path = format!(
                "/simple/token_price/{NETWORK}?contract_addresses={}&vs_currencies=usd&include_24hr_change=true",
                chunk.join(",")
            );
            quotes.extend(parse_simple_quotes(&self.get::<serde_json::Value>(&path).await?));
        }
        Ok(quotes)
    }

    /// Symbol, name and logo per mint (cached).
    pub async fn token_meta(&self, mints: &[String]) -> Result<HashMap<String, TokenMeta>> {
        let missing: Vec<String> = {
            let cache = self.meta_cache.lock().expect("meta cache poisoned");
            mints.iter().filter(|m| !cache.contains_key(*m)).cloned().collect()
        };
        for chunk in missing.chunks(BATCH) {
            let path = format!("/onchain/networks/{NETWORK}/tokens/multi/{}", chunk.join(","));
            let fetched = parse_meta(&self.get::<serde_json::Value>(&path).await?);
            self.meta_cache.lock().expect("meta cache poisoned").extend(fetched);
        }
        let cache = self.meta_cache.lock().expect("meta cache poisoned");
        Ok(mints.iter().filter_map(|m| Some((m.clone(), cache.get(m)?.clone()))).collect())
    }

    /// Solana tokens whose symbol matches exactly, deepest liquidity first.
    pub async fn find_tokens_by_symbol(&self, symbol: &str) -> Result<Vec<TokenMatch>> {
        let path =
            format!("/onchain/search/pools?query={symbol}&network={NETWORK}&include=base_token");
        let envelope: Envelope<Vec<Resource<PoolAttributes>>> = self.get(&path).await?;
        Ok(rank_symbol_matches(symbol, envelope))
    }

    pub async fn token_info(&self, mint: &str) -> Result<TokenInfo> {
        let path = format!("/onchain/networks/{NETWORK}/tokens/{mint}/info");
        let envelope: Envelope<Resource<TokenInfo>> = self.get(&path).await?;
        Ok(envelope.data.attributes)
    }

    /// Raw onchain token (market data) with its top pools included.
    pub async fn onchain_token(&self, mint: &str) -> Result<serde_json::Value> {
        self.get(&format!("/onchain/networks/{NETWORK}/tokens/{mint}?include=top_pools")).await
    }

    /// Raw onchain token info (description, socials, holders, GT score).
    pub async fn onchain_token_info(&self, mint: &str) -> Result<serde_json::Value> {
        self.get(&format!("/onchain/networks/{NETWORK}/tokens/{mint}/info")).await
    }

    pub async fn coin_markets(&self, coin_id: &str) -> Result<serde_json::Value> {
        self.get(&format!("/coins/markets?vs_currency=usd&ids={coin_id}")).await
    }

    pub async fn coin_chart(&self, coin_id: &str, days: u32) -> Result<serde_json::Value> {
        self.get(&format!("/coins/{coin_id}/market_chart?vs_currency=usd&days={days}")).await
    }

    /// `timeframe` minute|hour|day, each bar `aggregate` of them (minute: 1/5/15, hour: 1/4/12).
    pub async fn pool_ohlcv(&self, pool: &str, timeframe: &str, aggregate: u32, limit: u32) -> Result<serde_json::Value> {
        let path = format!("/onchain/networks/{NETWORK}/pools/{pool}/ohlcv/{timeframe}?aggregate={aggregate}&limit={limit}");
        self.get(&path).await
    }

    pub async fn token_pools(&self, mint: &str) -> Result<Vec<Pool>> {
        let path = format!("/onchain/networks/{NETWORK}/tokens/{mint}/pools");
        let envelope: Envelope<Vec<Resource<PoolAttributes>>> = self.get(&path).await?;
        Ok(envelope.data.into_iter().filter_map(to_pool).collect())
    }

    pub async fn token_price_usd(&self, mint: &str) -> Result<Decimal> {
        let path = format!("/onchain/simple/networks/{NETWORK}/token_price/{mint}");
        let envelope: Envelope<Resource<TokenPriceAttributes>> = self.get(&path).await?;
        envelope
            .data
            .attributes
            .token_prices
            .into_iter()
            .find_map(|(address, price)| {
                address
                    .eq_ignore_ascii_case(mint)
                    .then_some(price)
                    .flatten()
            })
            .context("Coingecko has no price for this token")
    }

    pub async fn sol_price_usd(&self) -> Result<Decimal> {
        self.coin_price_usd("solana").await
    }

    pub async fn coin_price_usd(&self, coin_id: &str) -> Result<Decimal> {
        let path = format!("/simple/price?ids={coin_id}&vs_currencies=usd");
        // JSON numbers: phoenix-rise turns on rust_decimal's `serde-str`, so Decimal only
        // parses strings here.
        let prices: HashMap<String, HashMap<String, f64>> = self.get(&path).await?;
        prices
            .get(coin_id)
            .and_then(|p| p.get("usd"))
            .and_then(|usd| Decimal::from_f64(*usd))
            .with_context(|| format!("Coingecko has no price for {coin_id}"))
    }

    /// Perpetual tickers on the given derivatives exchanges (e.g. `pacifica`, `phoenix`).
    pub async fn perp_tickers(&self, exchange_ids: &[&str]) -> Result<Vec<PerpTicker>> {
        let exchanges = exchange_ids.join(",");
        let path = format!(
            "/derivatives?exchange_ids={exchanges}&contract_type=perpetual&per_page={PER_PAGE_MAX}"
        );
        self.get(&path).await
    }

    /// Daily USD closes, oldest first.
    pub async fn daily_closes(&self, coin_id: &str, days: u32) -> Result<Vec<f64>> {
        #[derive(Deserialize)]
        struct Chart {
            prices: Vec<(f64, f64)>,
        }
        let path = format!("/coins/{coin_id}/market_chart?vs_currency=usd&days={days}&interval=daily");
        let chart: Chart = self.get(&path).await?;
        Ok(chart.prices.into_iter().map(|(_, price)| price).collect())
    }

    async fn get<T: DeserializeOwned>(&self, path: &str) -> Result<T> {
        let res = self
            .http
            .get(format!("{API_URL}{path}"))
            .header("x-cg-pro-api-key", &self.api_key)
            .send()
            .await?;
        let status = res.status();
        let body = res.text().await?;
        if !status.is_success() {
            bail!(
                "Coingecko {status}: {}",
                body.chars().take(300).collect::<String>()
            );
        }
        serde_json::from_str(&body)
            .with_context(|| format!("unexpected Coingecko response for {path}"))
    }
}

fn mint_from_id(id: &str) -> &str {
    id.strip_prefix(TOKEN_ID_PREFIX).unwrap_or(id)
}

fn to_pool(resource: Resource<PoolAttributes>) -> Option<Pool> {
    let relationships = resource.relationships?;
    let attributes = resource.attributes;
    let day = attributes.transactions.as_ref().and_then(|t| t.get("h24"));
    Some(Pool {
        address: attributes.address,
        dex: relationships.dex.data.id,
        base_mint: mint_from_id(&relationships.base_token.data.id).to_owned(),
        quote_mint: mint_from_id(&relationships.quote_token.data.id).to_owned(),
        reserve_usd: attributes.reserve_in_usd.unwrap_or_default(),
        created_at: attributes.pool_created_at,
        buys_24h: day.map_or(0, |d| d.buys),
        sells_24h: day.map_or(0, |d| d.sells),
    })
}

/// Copycat tokens share symbols, so rank exact matches by total liquidity and
/// prefer tokens Coingecko has listed.
fn rank_symbol_matches(
    symbol: &str,
    envelope: Envelope<Vec<Resource<PoolAttributes>>>,
) -> Vec<TokenMatch> {
    let mut by_mint: HashMap<String, TokenMatch> = envelope
        .included
        .into_iter()
        // Some listed tokens carry a `$` in their onchain symbol ($WIF), so ignore it on both sides.
        .filter(|token| {
            token.attributes.symbol.trim_start_matches('$').eq_ignore_ascii_case(symbol.trim_start_matches('$'))
        })
        .map(|token| {
            let mint = mint_from_id(&token.id).to_owned();
            let token_match = TokenMatch {
                mint: mint.clone(),
                symbol: token.attributes.symbol,
                coingecko_coin_id: token.attributes.coingecko_coin_id,
                reserve_usd: Decimal::ZERO,
            };
            (mint, token_match)
        })
        .collect();
    for pool in envelope.data.into_iter().filter_map(to_pool) {
        if let Some(token) = by_mint.get_mut(&pool.base_mint) {
            token.reserve_usd += pool.reserve_usd;
        }
    }
    let mut matches: Vec<TokenMatch> = by_mint.into_values().collect();
    matches.sort_by(|a, b| {
        (b.coingecko_coin_id.is_some(), b.reserve_usd)
            .cmp(&(a.coingecko_coin_id.is_some(), a.reserve_usd))
    });
    matches
}

fn number(value: &serde_json::Value) -> Option<f64> {
    value.as_str().and_then(|s| s.parse().ok()).or_else(|| value.as_f64())
}

fn parse_quotes(body: &serde_json::Value) -> HashMap<String, TokenQuote> {
    let attributes = &body["data"]["attributes"];
    let Some(prices) = attributes["token_prices"].as_object() else {
        return HashMap::new();
    };
    prices
        .iter()
        .filter_map(|(mint, price)| {
            let quote = TokenQuote {
                price_usd: number(price)?,
                change_24h: number(&attributes["h24_price_change_percentage"][mint]),
            };
            Some((mint.clone(), quote))
        })
        .collect()
}

fn parse_simple_quotes(body: &serde_json::Value) -> HashMap<String, TokenQuote> {
    body.as_object()
        .into_iter()
        .flatten()
        .filter_map(|(mint, entry)| {
            let quote = TokenQuote { price_usd: number(&entry["usd"])?, change_24h: number(&entry["usd_24h_change"]) };
            Some((mint.clone(), quote))
        })
        .collect()
}

fn parse_meta(body: &serde_json::Value) -> HashMap<String, TokenMeta> {
    body["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|token| {
            let a = &token["attributes"];
            let meta = TokenMeta {
                symbol: a["symbol"].as_str()?.to_owned(),
                name: a["name"].as_str().unwrap_or_default().to_owned(),
                // Coingecko returns the literal "missing.png" when there is no logo.
                image: a["image_url"].as_str().filter(|u| u.starts_with("http")).map(str::to_owned),
            };
            Some((a["address"].as_str()?.to_owned(), meta))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_aggregated_token_prices() {
        let body = serde_json::json!({
            "EPjF": {"usd": 0.999671, "usd_24h_change": -0.0066},
            "Bad": {}
        });
        let quotes = parse_simple_quotes(&body);
        assert_eq!(quotes.len(), 1);
        assert_eq!(quotes["EPjF"].price_usd, 0.999671);
        assert_eq!(quotes["EPjF"].change_24h, Some(-0.0066));
    }

    #[test]
    fn parses_batch_quotes_and_token_metadata() {
        let prices = serde_json::json!({"data": {"attributes": {
            "token_prices": {"MintA": "1.25", "MintB": null},
            "h24_price_change_percentage": {"MintA": "-3.5"}}}});
        let quotes = parse_quotes(&prices);
        assert_eq!(quotes.get("MintA"), Some(&TokenQuote { price_usd: 1.25, change_24h: Some(-3.5) }));
        assert!(!quotes.contains_key("MintB"), "unpriced tokens dropped");

        let multi = serde_json::json!({"data": [{"attributes": {
            "address": "MintA", "name": "Alpha", "symbol": "ALP", "image_url": "missing.png"}},
            {"attributes": {"address": "MintC", "name": "Gamma", "symbol": "GAM", "image_url": "https://x/c.png"}}]});
        let meta = parse_meta(&multi);
        assert_eq!(meta["MintA"], TokenMeta { symbol: "ALP".into(), name: "Alpha".into(), image: None });
        assert_eq!(meta["MintC"].image.as_deref(), Some("https://x/c.png"));
    }

    const SEARCH_FIXTURE: &str = r#"{
      "data": [
        {"id":"p1","attributes":{"address":"P1","reserve_in_usd":"180000","pool_created_at":"2026-05-01T00:00:04Z",
          "transactions":{"h24":{"buys":10,"sells":20}}},
         "relationships":{"base_token":{"data":{"id":"solana_BONK"}},"quote_token":{"data":{"id":"solana_SOL"}},"dex":{"data":{"id":"orca"}}}},
        {"id":"p2","attributes":{"address":"P2","reserve_in_usd":"900000","pool_created_at":"2026-12-13T00:00:00Z"},
         "relationships":{"base_token":{"data":{"id":"solana_FAKE"}},"quote_token":{"data":{"id":"solana_SOL"}},"dex":{"data":{"id":"raydium"}}}}
      ],
      "included": [
        {"id":"solana_BONK","attributes":{"symbol":"Bonk","coingecko_coin_id":"bonk"}},
        {"id":"solana_FAKE","attributes":{"symbol":"BONK","coingecko_coin_id":null}}
      ]
    }"#;

    #[test]
    fn prefers_listed_token_over_deeper_copycat() {
        let envelope = serde_json::from_str(SEARCH_FIXTURE).unwrap();
        let matches = rank_symbol_matches("bonk", envelope);
        assert_eq!(matches[0].mint, "BONK");
        assert_eq!(matches[0].reserve_usd, Decimal::from(180_000));
        assert_eq!(matches[1].mint, "FAKE");
    }

    #[test]
    fn dollar_prefixed_symbols_match() {
        let fixture = SEARCH_FIXTURE.replace(r#""symbol":"Bonk","coingecko_coin_id":"bonk""#, r#""symbol":"$BONK","coingecko_coin_id":"bonk""#);
        let matches = rank_symbol_matches("bonk", serde_json::from_str(&fixture).unwrap());
        assert_eq!(matches[0].mint, "BONK", "the listed $BONK beats a copycat named BONK");
        assert_eq!(rank_symbol_matches("$bonk", serde_json::from_str(&fixture).unwrap())[0].mint, "BONK");
    }
}
