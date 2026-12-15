//! One token's CoinGecko picture for the web app's token page: market data, about, chart.

use anyhow::Result;
use desk_model::Candle;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::state::AppState;

#[derive(Debug, Clone, Copy, Deserialize)]
pub enum ChartRange {
    #[serde(rename = "1D")]
    Day,
    #[serde(rename = "1W")]
    Week,
    #[serde(rename = "1M")]
    Month,
}

impl ChartRange {
    fn coin_days(self) -> u32 {
        match self {
            Self::Day => 1,
            Self::Week => 7,
            Self::Month => 30,
        }
    }

    /// GeckoTerminal OHLCV timeframe and candle count for tokens without a CoinGecko coin page.
    fn pool_candles(self) -> (&'static str, u32) {
        match self {
            Self::Day => ("hour", 24),
            Self::Week => ("hour", 168),
            Self::Month => ("day", 30),
        }
    }
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Point {
    /// Unix seconds.
    pub t: i64,
    pub price: f64,
}

#[derive(Debug, Default, Serialize)]
pub struct Links {
    pub website: Option<String>,
    pub twitter: Option<String>,
    pub telegram: Option<String>,
    pub discord: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct TokenDetails {
    pub mint: String,
    pub name: String,
    pub symbol: String,
    pub image: Option<String>,
    pub description: Option<String>,
    pub price_usd: Option<f64>,
    /// Percent, from the token's top pool.
    pub change_24h: Option<f64>,
    pub market_cap_usd: Option<f64>,
    pub fdv_usd: Option<f64>,
    pub liquidity_usd: Option<f64>,
    pub volume_24h_usd: Option<f64>,
    pub holders: Option<u64>,
    pub top10_percent: Option<f64>,
    /// GeckoTerminal trust score, 0–100.
    pub gt_score: Option<f64>,
    pub links: Links,
    pub coingecko_url: Option<String>,
    pub geckoterminal_url: String,
    pub chart: Vec<Point>,
    /// Deepest pool: its address feeds `pool_candles`.
    #[serde(rename = "pool")]
    top_pool: Option<String>,
    #[serde(skip)]
    coin_id: Option<String>,
}

pub async fn load(state: &AppState, mint: &str, range: ChartRange) -> Result<TokenDetails> {
    let cg = &state.coingecko;
    let (token, info) = tokio::join!(cg.onchain_token(mint), cg.onchain_token_info(mint));
    let mut details = parse_details(mint, &token?, &info.unwrap_or_default());
    if let Some(id) = details.coin_id.clone() {
        match cg.coin_markets(&id).await {
            Ok(market) => apply_market(&mut details, &market),
            Err(e) => tracing::warn!(mint, "coin market data unavailable: {e:#}"),
        }
    }
    // The chart is best-effort: a token page without one is still useful.
    let chart = match (&details.coin_id, &details.top_pool) {
        (Some(id), _) => cg.coin_chart(id, range.coin_days()).await.map(|v| parse_coin_chart(&v)),
        (None, Some(pool)) => {
            let (timeframe, limit) = range.pool_candles();
            cg.pool_ohlcv(pool, timeframe, 1, limit).await.map(|v| parse_pool_chart(&v))
        }
        (None, None) => Ok(vec![]),
    };
    details.chart = chart.inspect_err(|e| tracing::warn!(mint, "token chart unavailable: {e:#}")).unwrap_or_default();
    Ok(details)
}

fn num(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str()?.parse().ok())
}

fn text(v: &Value) -> Option<String> {
    v.as_str().filter(|s| !s.is_empty()).map(str::to_owned)
}

fn parse_details(mint: &str, token: &Value, info: &Value) -> TokenDetails {
    let a = &token["data"]["attributes"];
    let i = &info["data"]["attributes"];
    let pool = token["included"].as_array().and_then(|p| p.first());
    // The onchain record for wSOL is "wrapped-solana"; users mean SOL.
    let coin_id = if mint == crate::services::spot::WSOL_MINT {
        Some("solana".to_owned())
    } else {
        text(&a["coingecko_coin_id"])
    };
    TokenDetails {
        mint: mint.to_owned(),
        name: text(&a["name"]).unwrap_or_else(|| mint.to_owned()),
        symbol: text(&a["symbol"]).unwrap_or_default(),
        image: text(&a["image_url"]).filter(|u| u != "missing.png"),
        description: text(&i["description"]),
        price_usd: num(&a["price_usd"]),
        change_24h: pool.and_then(|p| num(&p["attributes"]["price_change_percentage"]["h24"])),
        market_cap_usd: num(&a["market_cap_usd"]),
        fdv_usd: num(&a["fdv_usd"]),
        liquidity_usd: num(&a["total_reserve_in_usd"]),
        volume_24h_usd: num(&a["volume_usd"]["h24"]),
        holders: i["holders"]["count"].as_u64(),
        top10_percent: num(&i["holders"]["distribution_percentage"]["top_10"]),
        gt_score: num(&i["gt_score"]),
        links: Links {
            website: i["websites"].as_array().and_then(|w| w.first()).and_then(text),
            twitter: text(&i["twitter_handle"]).map(|h| format!("https://x.com/{h}")),
            telegram: text(&i["telegram_handle"]).map(|h| format!("https://t.me/{h}")),
            discord: text(&i["discord_url"]),
        },
        coingecko_url: coin_id.as_ref().map(|id| format!("https://www.coingecko.com/en/coins/{id}")),
        geckoterminal_url: format!("https://www.geckoterminal.com/solana/tokens/{mint}"),
        chart: vec![],
        top_pool: pool.and_then(|p| text(&p["attributes"]["address"])),
        coin_id,
    }
}

/// Listed coins: CoinGecko's aggregated market data beats one chain's pools.
fn apply_market(details: &mut TokenDetails, markets: &Value) {
    let m = &markets[0];
    if m.is_null() {
        return;
    }
    let keep = |new: Option<f64>, old: Option<f64>| new.or(old);
    if let Some(name) = text(&m["name"]) {
        details.name = name;
    }
    if let Some(symbol) = text(&m["symbol"]) {
        details.symbol = symbol.to_uppercase();
    }
    details.image = text(&m["image"]).or(details.image.take());
    details.price_usd = keep(num(&m["current_price"]), details.price_usd);
    details.market_cap_usd = keep(num(&m["market_cap"]).filter(|v| *v > 0.0), details.market_cap_usd);
    details.fdv_usd = keep(num(&m["fully_diluted_valuation"]), details.fdv_usd);
    details.volume_24h_usd = keep(num(&m["total_volume"]), details.volume_24h_usd);
    details.change_24h = keep(num(&m["price_change_percentage_24h"]), details.change_24h);
}

fn parse_coin_chart(body: &Value) -> Vec<Point> {
    body["prices"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|p| Some(Point { t: p[0].as_i64()? / 1000, price: num(&p[1])? }))
        .collect()
}

fn parse_pool_chart(body: &Value) -> Vec<Point> {
    let mut points: Vec<Point> = body["data"]["attributes"]["ohlcv_list"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|c| Some(Point { t: c[0].as_i64()?, price: num(&c[4])? }))
        .collect();
    points.sort_by_key(|p| p.t);
    points
}

/// Bars the token chart can show, as GeckoTerminal (timeframe, aggregate).
fn pool_timeframe(interval: &str) -> Option<(&'static str, u32)> {
    match interval {
        "1m" => Some(("minute", 1)),
        "5m" => Some(("minute", 5)),
        "1h" => Some(("hour", 1)),
        "1d" => Some(("day", 1)),
        _ => None,
    }
}

const POOL_CANDLES: u32 = 300;
const POOL_CANDLES_TTL: std::time::Duration = std::time::Duration::from_secs(60);

/// OHLCV bars of a pool from GeckoTerminal, oldest first, cached for a minute.
pub async fn pool_candles(state: &AppState, pool: &str, interval: &str) -> Result<Vec<Candle>> {
    let (timeframe, aggregate) =
        pool_timeframe(interval).ok_or_else(|| anyhow::anyhow!("unsupported interval {interval}"))?;
    let key = format!("pool:candles:{pool}:{interval}");
    let (cg, pool) = (state.coingecko.clone(), pool.to_owned());
    state
        .cache
        .get_or_fetch(&state.redis, &key, POOL_CANDLES_TTL, move || async move {
            Ok(parse_ohlcv(&cg.pool_ohlcv(&pool, timeframe, aggregate, POOL_CANDLES).await?))
        })
        .await
}

fn parse_ohlcv(body: &Value) -> Vec<Candle> {
    let bar = |c: &Value| {
        Some(Candle {
            time: c[0].as_i64()?,
            open: num(&c[1])?,
            high: num(&c[2])?,
            low: num(&c[3])?,
            close: num(&c[4])?,
            volume: num(&c[5]).unwrap_or_default(),
        })
    };
    let mut candles: Vec<Candle> =
        body["data"]["attributes"]["ohlcv_list"].as_array().into_iter().flatten().filter_map(bar).collect();
    candles.sort_by_key(|c| c.time);
    candles
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn pool_ohlcv_becomes_oldest_first_candles() {
        let body = json!({"data": {"attributes": {"ohlcv_list": [
            [120, 2.0, 3.0, 1.0, 2.5, 10.0],
            [60, 1.0, 2.0, 0.5, 2.0, 5.0],
            ["bad"]
        ]}}});
        let candles = parse_ohlcv(&body);
        assert_eq!(candles.iter().map(|c| c.time).collect::<Vec<_>>(), [60, 120]);
        assert_eq!((candles[1].open, candles[1].high, candles[1].low, candles[1].close), (2.0, 3.0, 1.0, 2.5));
        assert_eq!(pool_timeframe("5m"), Some(("minute", 5)));
        assert_eq!(pool_timeframe("4h"), None);
    }

    fn token() -> Value {
        json!({
            "data": {"attributes": {
                "name": "Bonk", "symbol": "Bonk", "image_url": "https://img/bonk.jpg", "coingecko_coin_id": "bonk",
                "price_usd": "0.0000017", "fdv_usd": "156124030.5", "market_cap_usd": null,
                "total_reserve_in_usd": "1251269.5", "volume_usd": {"h24": "262244.6"}
            }},
            "included": [{"id": "solana_Pool1", "type": "pool", "attributes": {
                "address": "Pool1", "price_change_percentage": {"h24": "-5.43"}
            }}]
        })
    }

    fn info() -> Value {
        json!({"data": {"attributes": {
            "description": "Dog coin", "websites": ["https://bonk.com"], "twitter_handle": "bonk_inu",
            "telegram_handle": null, "discord_url": "https://discord.gg/x", "gt_score": 50.3,
            "holders": {"count": 1015181, "distribution_percentage": {"top_10": "40.33"}}
        }}})
    }

    #[test]
    fn combines_market_and_info() {
        let d = parse_details("MintB", &token(), &info());
        assert_eq!((d.name.as_str(), d.symbol.as_str()), ("Bonk", "Bonk"));
        assert_eq!(d.price_usd, Some(0.0000017));
        assert_eq!(d.change_24h, Some(-5.43));
        assert_eq!(d.market_cap_usd, None);
        assert_eq!(d.fdv_usd, Some(156_124_030.5));
        assert_eq!(d.liquidity_usd, Some(1_251_269.5));
        assert_eq!(d.volume_24h_usd, Some(262_244.6));
        assert_eq!(d.holders, Some(1_015_181));
        assert_eq!(d.top10_percent, Some(40.33));
        assert_eq!(d.links.twitter.as_deref(), Some("https://x.com/bonk_inu"));
        assert_eq!(d.links.telegram, None);
        assert_eq!(d.coingecko_url.as_deref(), Some("https://www.coingecko.com/en/coins/bonk"));
        assert_eq!(d.top_pool.as_deref(), Some("Pool1"));
    }

    #[test]
    fn coingecko_market_data_wins_and_sol_maps_to_solana() {
        let mut d = parse_details(crate::services::spot::WSOL_MINT, &token(), &info());
        assert_eq!(d.coin_id.as_deref(), Some("solana"));
        apply_market(&mut d, &json!([{"name": "Solana", "symbol": "sol", "image": "https://img/sol.png",
            "current_price": 55.42, "market_cap": 33005675360.0, "fully_diluted_valuation": null,
            "total_volume": 2639527675.0, "price_change_percentage_24h": -3.358}]));
        assert_eq!((d.name.as_str(), d.symbol.as_str()), ("Solana", "SOL"));
        assert_eq!(d.market_cap_usd, Some(33_005_675_360.0));
        assert_eq!(d.fdv_usd, Some(156_124_030.5), "missing fields keep the onchain value");
        assert_eq!(d.change_24h, Some(-3.358));
        assert_eq!(d.coingecko_url.as_deref(), Some("https://www.coingecko.com/en/coins/solana"));
    }

    #[test]
    fn parses_coin_and_pool_charts_oldest_first() {
        let coin = json!({"prices": [[1000, 1.5], [2000, 1.6]]});
        assert_eq!(parse_coin_chart(&coin), vec![Point { t: 1, price: 1.5 }, Point { t: 2, price: 1.6 }]);
        let pool = json!({"data": {"attributes": {"ohlcv_list": [[20, 1, 1, 1, 2.0, 9], [10, 1, 1, 1, 1.0, 9]]}}});
        assert_eq!(parse_pool_chart(&pool), vec![Point { t: 10, price: 1.0 }, Point { t: 20, price: 2.0 }]);
    }

    #[test]
    fn ranges_map_to_coin_days_and_pool_candles() {
        assert_eq!(ChartRange::Day.coin_days(), 1);
        assert_eq!(ChartRange::Week.pool_candles(), ("hour", 168));
        assert_eq!(ChartRange::Month.pool_candles(), ("day", 30));
    }
}
