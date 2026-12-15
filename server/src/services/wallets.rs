//! Any Solana wallet through CoinGecko: realized/unrealized PnL per token and its latest swaps
//! (for following and copying a wallet).

use std::collections::HashMap;
use std::time::Duration;

use anyhow::Result;
use serde::Serialize;

use crate::clients::coingecko::TokenMeta;
use crate::clients::coingecko_onchain::{WalletPnl, WalletTrade};
use crate::services::holdings::SOL_MINT;
use crate::state::AppState;

const PNL_TTL: Duration = Duration::from_secs(60);
const TRADES_TTL: Duration = Duration::from_secs(30);
const TRADES_SHOWN: u32 = 25;
/// CoinGecko serves 7 days by default and at most 30 days per call; a quiet wallet is searched
/// back this many 30-day windows (~6 months).
const LOOKBACK_WINDOWS: i64 = 6;
const WINDOW_DAYS: i64 = 30;
/// The "money" side of a swap; the other side is the token traded.
const QUOTE_MINTS: [&str; 3] = [
    SOL_MINT,
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
    "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
];

pub async fn pnl(state: &AppState, address: &str) -> Result<WalletPnl> {
    let (cg, address) = (state.coingecko.clone(), address.to_owned());
    let key = format!("wallet:pnl:{address}");
    state.cache.get_or_fetch(&state.redis, &key, PNL_TTL, move || async move { cg.wallet_pnl(&address).await }).await
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Buy,
    Sell,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TradeView {
    pub time: chrono::DateTime<chrono::Utc>,
    pub side: Side,
    pub mint: String,
    pub symbol: Option<String>,
    pub image: Option<String>,
    pub amount: Option<f64>,
    pub usd: Option<f64>,
    pub tx: String,
}

/// The wallet's latest swaps, newest first, each as a buy or sell of one token.
pub async fn trades(state: &AppState, address: &str) -> Result<Vec<TradeView>> {
    let (cg, owned) = (state.coingecko.clone(), address.to_owned());
    let key = format!("wallet:trades:{address}");
    let raw: Vec<WalletTrade> = state
        .cache
        .get_or_fetch(&state.redis, &key, TRADES_TTL, move || async move { latest_trades(&cg, &owned).await })
        .await?;
    let views: Vec<TradeView> = raw.iter().filter_map(view).collect();
    let mints: Vec<String> = views.iter().map(|v| v.mint.clone()).collect();
    let metas = state.coingecko.token_meta(&mints).await.unwrap_or_default();
    Ok(views.into_iter().map(|v| with_meta(v, &metas)).collect())
}

/// The last 7 days, or else the newest non-empty 30-day window going back ~6 months.
async fn latest_trades(cg: &crate::clients::coingecko::CoingeckoClient, wallet: &str) -> Result<Vec<WalletTrade>> {
    let recent = cg.wallet_trades(wallet, TRADES_SHOWN, None).await?;
    if !recent.is_empty() {
        return Ok(recent);
    }
    let mut to = chrono::Utc::now();
    for _ in 0..LOOKBACK_WINDOWS {
        let from = to - chrono::Duration::days(WINDOW_DAYS);
        let trades = cg.wallet_trades(wallet, TRADES_SHOWN, Some((from, to))).await?;
        if !trades.is_empty() {
            return Ok(trades);
        }
        to = from;
    }
    Ok(vec![])
}

/// Buying = receiving the non-quote token; selling = sending it. Token-for-token swaps fall back
/// to CoinGecko's `kind`.
fn view(t: &WalletTrade) -> Option<TradeView> {
    let is_quote = |mint: &str| QUOTE_MINTS.contains(&mint);
    let buy = match (is_quote(&t.from_token_address), is_quote(&t.to_token_address)) {
        (true, false) => true,
        (false, true) => false,
        (false, false) => t.kind == "buy",
        (true, true) => return None,
    };
    let (mint, amount) = if buy {
        (&t.to_token_address, t.to_token_amount)
    } else {
        (&t.from_token_address, t.from_token_amount)
    };
    Some(TradeView {
        time: t.block_timestamp,
        side: if buy { Side::Buy } else { Side::Sell },
        mint: mint.clone(),
        symbol: None,
        image: None,
        amount,
        usd: t.volume_in_usd,
        tx: t.tx_hash.clone(),
    })
}

fn with_meta(mut view: TradeView, metas: &HashMap<String, TokenMeta>) -> TradeView {
    if let Some(meta) = metas.get(&view.mint) {
        view.symbol = Some(meta.symbol.clone());
        view.image = meta.image.clone();
    }
    view
}

/// A followed wallet with its headline numbers; each number is `None` when CoinGecko can't say.
#[derive(Debug, Serialize)]
pub struct FollowView {
    pub address: String,
    pub label: Option<String>,
    pub followed_at: chrono::DateTime<chrono::Utc>,
    pub realized_pnl_usd: Option<f64>,
    pub unrealized_pnl_usd: Option<f64>,
    pub last_trade_at: Option<chrono::DateTime<chrono::Utc>>,
}

const SUMMARY_CONCURRENCY: usize = 8;

/// Headline numbers for each follow, in list order, from the cached PnL and trades reads.
pub async fn summaries(state: &AppState, follows: Vec<crate::repo::follows::Follow>) -> Vec<FollowView> {
    use futures_util::StreamExt;
    futures_util::stream::iter(follows)
        .map(|follow| async move {
            let (pnl, trades) = tokio::join!(pnl(state, &follow.address), trades(state, &follow.address));
            let pnl = pnl.ok();
            FollowView {
                realized_pnl_usd: pnl.as_ref().and_then(|p| p.total_realized_pnl_usd),
                unrealized_pnl_usd: pnl.as_ref().and_then(|p| p.total_unrealized_pnl_usd),
                last_trade_at: trades.ok().and_then(|t| t.first().map(|t| t.time)),
                address: follow.address,
                label: follow.label,
                followed_at: follow.created_at,
            }
        })
        .buffered(SUMMARY_CONCURRENCY)
        .collect()
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn trade(from: &str, to: &str, kind: &str) -> WalletTrade {
        WalletTrade {
            block_timestamp: chrono::Utc::now(),
            tx_hash: "tx".into(),
            kind: kind.into(),
            from_token_address: from.into(),
            to_token_address: to.into(),
            from_token_amount: Some(1.0),
            to_token_amount: Some(2.0),
            volume_in_usd: Some(10.0),
        }
    }

    #[test]
    fn side_follows_the_non_quote_token() {
        let buy = view(&trade(SOL_MINT, "WIF", "sell")).unwrap();
        assert_eq!((buy.side, buy.mint.as_str(), buy.amount), (Side::Buy, "WIF", Some(2.0)));
        let sell = view(&trade("WIF", QUOTE_MINTS[1], "buy")).unwrap();
        assert_eq!((sell.side, sell.mint.as_str(), sell.amount), (Side::Sell, "WIF", Some(1.0)));
        let swap = view(&trade("WIF", "BONK", "buy")).unwrap();
        assert_eq!((swap.side, swap.mint.as_str()), (Side::Buy, "BONK"));
        assert!(view(&trade(SOL_MINT, QUOTE_MINTS[1], "buy")).is_none());
    }
}
