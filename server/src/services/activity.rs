//! One feed for the app: bot orders (spot, perps, predictions) and wallet transfers.

use std::collections::HashMap;

use anyhow::Result;
use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use rust_decimal::prelude::ToPrimitive;
use serde::Serialize;
use sqlx::FromRow;
use uuid::Uuid;

use crate::clients::helius::{self, Context, Direction, Transfer};
use crate::repo::wallets::Wallet;
use crate::state::AppState;

const LAMPORTS_PER_SOL: f64 = 1e9;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Swap,
    Perp,
    Prediction,
    Send,
    Receive,
}

#[derive(Debug, Serialize)]
pub struct ActivityItem {
    pub id: String,
    pub kind: Kind,
    pub summary: String,
    /// `pending | confirmed | failed` for bot orders; `None` for transfers (already final).
    pub status: Option<String>,
    pub date: DateTime<Utc>,
    pub signature: Option<String>,
    pub tweet_id: Option<String>,
    pub venue: Option<String>,
    pub tokens: Vec<String>,
    pub value_usd: Option<f64>,
}

pub async fn list(state: &AppState, wallet: &Wallet, before: DateTime<Utc>, limit: i64) -> Result<Vec<ActivityItem>> {
    let http = reqwest::Client::new();
    let (orders, transfers) = tokio::join!(
        bot_orders(state, wallet.user_id, before, limit),
        helius::recent_transfers(&http, &state.config.solana_rpc_url, &wallet.address),
    );
    // Transfers are best-effort; bot orders are ours and must load.
    let transfers: Vec<Transfer> = transfers
        .inspect_err(|e| tracing::warn!("wallet transfers unavailable: {e:#}"))
        .unwrap_or_default()
        .into_iter()
        .filter(|t| t.at < before.timestamp())
        .collect();
    let mints: Vec<String> = transfers
        .iter()
        .flat_map(|t| {
            let received = match &t.context {
                Context::Swap { received_mint, .. } => received_mint.clone(),
                _ => None,
            };
            t.mint.clone().into_iter().chain(received)
        })
        .collect();
    let symbols = state
        .coingecko
        .token_meta(&mints)
        .await
        .map(|m| m.into_iter().map(|(mint, meta)| (mint, meta.symbol)).collect())
        .unwrap_or_default();
    Ok(merge(orders?, &transfers, &symbols, limit as usize))
}

async fn bot_orders(state: &AppState, user_id: Uuid, before: DateTime<Utc>, limit: i64) -> Result<Vec<ActivityItem>> {
    let swaps: Vec<SwapRow> = sqlx::query_as(
        "SELECT t.id, t.side::text AS side, t.token_symbol, t.provider, t.sol_lamports, t.sol_price_usd,
                t.signature, t.status::text AS status, t.created_at, p.tweet_id
         FROM trades t LEFT JOIN posts p ON p.id = t.post_id
         WHERE t.user_id = $1 AND t.created_at < $2 ORDER BY t.created_at DESC LIMIT $3",
    )
    .bind(user_id).bind(before).bind(limit)
    .fetch_all(&state.db).await?;
    let perps: Vec<PerpRow> = sqlx::query_as(
        "SELECT o.id, o.venue::text AS venue, o.symbol, o.action::text AS action, o.side::text AS side,
                o.leverage, o.margin_usd, o.venue_ref AS signature, o.status::text AS status, o.created_at, p.tweet_id
         FROM perp_orders o LEFT JOIN posts p ON p.id = o.post_id
         WHERE o.user_id = $1 AND o.created_at < $2 ORDER BY o.created_at DESC LIMIT $3",
    )
    .bind(user_id).bind(before).bind(limit)
    .fetch_all(&state.db).await?;
    let bets: Vec<PredictRow> = sqlx::query_as(
        "SELECT o.id, o.action::text AS action, o.outcome::text AS outcome, o.usd, m.title,
                o.signature, o.status::text AS status, o.created_at, p.tweet_id
         FROM predict_orders o JOIN prediction_markets m ON m.id = o.market_ref
         LEFT JOIN posts p ON p.id = o.post_id
         WHERE o.user_id = $1 AND o.created_at < $2 ORDER BY o.created_at DESC LIMIT $3",
    )
    .bind(user_id).bind(before).bind(limit)
    .fetch_all(&state.db).await?;
    Ok(swaps
        .into_iter()
        .map(ActivityItem::from)
        .chain(perps.into_iter().map(ActivityItem::from))
        .chain(bets.into_iter().map(ActivityItem::from))
        .collect())
}

/// Newest first, at most `limit`. A transfer that is really a bot order's tx is dropped.
fn merge(
    orders: Vec<ActivityItem>,
    transfers: &[Transfer],
    symbols: &HashMap<String, String>,
    limit: usize,
) -> Vec<ActivityItem> {
    let bot_signatures: Vec<&str> = orders.iter().filter_map(|o| o.signature.as_deref()).collect();
    let transfers: Vec<ActivityItem> = transfers
        .iter()
        .filter(|t| !bot_signatures.contains(&t.signature.as_str()))
        .filter_map(|t| transfer_item(t, symbols))
        .collect();
    let mut feed: Vec<ActivityItem> = orders.into_iter().chain(transfers).collect();
    feed.sort_by_key(|item| std::cmp::Reverse(item.date));
    feed.truncate(limit);
    feed
}

fn transfer_item(transfer: &Transfer, symbols: &HashMap<String, String>) -> Option<ActivityItem> {
    let symbol = match &transfer.mint {
        None => Some("SOL"),
        Some(mint) => symbols.get(mint).map(String::as_str),
    };
    let symbol_of = |mint: &Option<String>| match mint {
        None => "SOL",
        Some(mint) => symbols.get(mint).map_or("token", String::as_str),
    };
    let amount = Decimal::from_f64_retain(transfer.amount)?.round_dp(6).normalize();
    let shown = symbol.unwrap_or("token");
    let (kind, summary, venue) = match (&transfer.context, transfer.direction) {
        (Context::Plain, Direction::Send) => (Kind::Send, format!("Sent {amount} {shown}"), None),
        (Context::Plain, Direction::Receive) => (Kind::Receive, format!("Received {amount} {shown}"), None),
        (Context::Phoenix, _) if transfer.mint.is_none() => {
            (Kind::Perp, format!("Set up Phoenix account ({amount} SOL rent)"), Some("phoenix"))
        }
        (Context::Phoenix, Direction::Send) => (Kind::Perp, format!("Deposited {amount} {shown} to Phoenix"), Some("phoenix")),
        (Context::Phoenix, Direction::Receive) => {
            (Kind::Perp, format!("Withdrew {amount} {shown} from Phoenix"), Some("phoenix"))
        }
        (Context::Swap { received_mint, received }, _) => {
            let received_amount = Decimal::from_f64_retain(*received)?.round_dp(6).normalize();
            let summary = format!("Swapped {amount} {shown} for {received_amount} {}", symbol_of(received_mint));
            (Kind::Swap, summary, None)
        }
    };
    Some(ActivityItem {
        id: transfer.signature.clone(),
        kind,
        summary,
        status: None,
        date: DateTime::from_timestamp(transfer.at, 0)?,
        signature: Some(transfer.signature.clone()),
        tweet_id: None,
        venue: venue.map(str::to_owned),
        tokens: match &transfer.context {
            Context::Swap { received_mint, .. } => vec![shown.to_owned(), symbol_of(received_mint).to_owned()],
            _ => symbol.map(|s| vec![s.to_owned()]).unwrap_or_default(),
        },
        value_usd: None,
    })
}

#[derive(FromRow)]
struct SwapRow {
    id: Uuid,
    side: String,
    token_symbol: String,
    provider: String,
    sol_lamports: i64,
    sol_price_usd: Decimal,
    signature: Option<String>,
    status: String,
    created_at: DateTime<Utc>,
    tweet_id: Option<String>,
}

impl From<SwapRow> for ActivityItem {
    fn from(row: SwapRow) -> Self {
        let sol = Decimal::from(row.sol_lamports) / Decimal::from(LAMPORTS_PER_SOL as i64);
        let verb = if row.side == "sell" { "Sold" } else { "Bought" };
        Self {
            id: row.id.to_string(),
            kind: Kind::Swap,
            summary: format!("{verb} ${} for {} SOL", row.token_symbol, sol.normalize()),
            status: Some(row.status),
            date: row.created_at,
            signature: row.signature,
            tweet_id: row.tweet_id,
            venue: Some(row.provider.to_lowercase()),
            tokens: vec!["SOL".into(), row.token_symbol],
            value_usd: (sol * row.sol_price_usd).round_dp(2).to_f64(),
        }
    }
}

#[derive(FromRow)]
struct PerpRow {
    id: Uuid,
    venue: String,
    symbol: String,
    action: String,
    side: String,
    leverage: i32,
    margin_usd: Decimal,
    signature: Option<String>,
    status: String,
    created_at: DateTime<Utc>,
    tweet_id: Option<String>,
}

impl From<PerpRow> for ActivityItem {
    fn from(row: PerpRow) -> Self {
        let venue = capitalize(&row.venue);
        let is_open = row.action == "open";
        let summary = if is_open {
            format!("Opened {} {} {}x on {venue} (${} margin)", row.symbol, row.side, row.leverage, row.margin_usd.normalize())
        } else {
            format!("Closed {} {} on {venue}", row.symbol, row.side)
        };
        Self {
            id: row.id.to_string(),
            kind: Kind::Perp,
            summary,
            status: Some(row.status),
            date: row.created_at,
            signature: row.signature,
            tweet_id: row.tweet_id,
            venue: Some(row.venue),
            tokens: vec![row.symbol],
            value_usd: is_open.then(|| row.margin_usd.to_f64()).flatten(),
        }
    }
}

#[derive(FromRow)]
struct PredictRow {
    id: Uuid,
    action: String,
    outcome: String,
    usd: Decimal,
    title: String,
    signature: Option<String>,
    status: String,
    created_at: DateTime<Utc>,
    tweet_id: Option<String>,
}

impl From<PredictRow> for ActivityItem {
    fn from(row: PredictRow) -> Self {
        let is_buy = row.action == "buy";
        let summary = if is_buy {
            format!("Bought {} for ${} on \"{}\"", capitalize(&row.outcome), row.usd.normalize(), row.title)
        } else {
            format!("Sold position on \"{}\"", row.title)
        };
        Self {
            id: row.id.to_string(),
            kind: Kind::Prediction,
            summary,
            status: Some(row.status),
            date: row.created_at,
            signature: row.signature,
            tweet_id: row.tweet_id,
            venue: Some("jupiter_predict".into()),
            tokens: vec![],
            value_usd: is_buy.then(|| row.usd.to_f64()).flatten(),
        }
    }
}

fn capitalize(word: &str) -> String {
    let mut chars = word.chars();
    chars.next().map(|c| c.to_uppercase().chain(chars).collect()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn at(secs: i64) -> DateTime<Utc> {
        Utc.timestamp_opt(secs, 0).unwrap()
    }

    fn swap(side: &str) -> SwapRow {
        SwapRow {
            id: Uuid::nil(),
            side: side.into(),
            token_symbol: "BONK".into(),
            provider: "Raydium".into(),
            sol_lamports: 10_000_000,
            sol_price_usd: Decimal::from(150),
            signature: Some("sig".into()),
            status: "confirmed".into(),
            created_at: at(10),
            tweet_id: Some("t1".into()),
        }
    }

    #[test]
    fn swap_summary_and_value() {
        let item = ActivityItem::from(swap("buy"));
        assert_eq!(item.summary, "Bought $BONK for 0.01 SOL");
        assert_eq!((item.kind, item.venue.as_deref()), (Kind::Swap, Some("raydium")));
        assert_eq!(item.value_usd, Some(1.5));
        assert_eq!(item.tokens, ["SOL", "BONK"]);
        assert_eq!(ActivityItem::from(swap("sell")).summary, "Sold $BONK for 0.01 SOL");
    }

    #[test]
    fn perp_and_prediction_summaries() {
        let perp = PerpRow {
            id: Uuid::nil(),
            venue: "phoenix".into(),
            symbol: "SOL".into(),
            action: "open".into(),
            side: "long".into(),
            leverage: 3,
            margin_usd: Decimal::from(20),
            signature: None,
            status: "failed".into(),
            created_at: at(5),
            tweet_id: None,
        };
        let item = ActivityItem::from(perp);
        assert_eq!(item.summary, "Opened SOL long 3x on Phoenix ($20 margin)");
        assert_eq!(item.value_usd, Some(20.0));

        let bet = PredictRow {
            id: Uuid::nil(),
            action: "buy".into(),
            outcome: "no".into(),
            usd: Decimal::from(5),
            title: "Fed cut?".into(),
            signature: Some("s".into()),
            status: "pending".into(),
            created_at: at(6),
            tweet_id: Some("t".into()),
        };
        let item = ActivityItem::from(bet);
        assert_eq!(item.summary, "Bought No for $5 on \"Fed cut?\"");
        assert_eq!((item.kind, item.status), (Kind::Prediction, Some("pending".into())));
    }

    #[test]
    fn transfers_summarised_and_merge_skips_bot_signatures() {
        let transfers = vec![
            Transfer { signature: "sig".into(), at: 50, direction: Direction::Send, mint: None, amount: 0.01, context: Context::Plain },
            Transfer { signature: "t2".into(), at: 40, direction: Direction::Receive, mint: Some("MintU".into()), amount: 12.5, context: Context::Plain },
            Transfer { signature: "t3".into(), at: 30, direction: Direction::Send, mint: Some("Unknown".into()), amount: 1.0, context: Context::Plain },
        ];
        let symbols = HashMap::from([("MintU".to_string(), "USDC".to_string())]);
        let feed = merge(vec![ActivityItem::from(swap("buy"))], &transfers, &symbols, 10);

        let summaries: Vec<&str> = feed.iter().map(|i| i.summary.as_str()).collect();
        assert_eq!(summaries, ["Received 12.5 USDC", "Sent 1 token", "Bought $BONK for 0.01 SOL"]);
        assert_eq!(feed[0].kind, Kind::Receive);
        assert_eq!(merge(vec![ActivityItem::from(swap("buy"))], &transfers, &symbols, 1).len(), 1);
    }

    #[test]
    fn phoenix_and_swap_txs_read_as_what_they_did() {
        let symbols = HashMap::from([("MintU".to_string(), "USDC".to_string())]);
        let t = |direction, mint: Option<&str>, amount, context| Transfer {
            signature: "x".into(), at: 1, direction, mint: mint.map(Into::into), amount, context,
        };
        let summary = |t: Transfer| transfer_item(&t, &symbols).unwrap().summary;
        assert_eq!(summary(t(Direction::Send, Some("MintU"), 12.0, Context::Phoenix)), "Deposited 12 USDC to Phoenix");
        assert_eq!(summary(t(Direction::Receive, Some("MintU"), 4.5, Context::Phoenix)), "Withdrew 4.5 USDC from Phoenix");
        assert_eq!(summary(t(Direction::Send, None, 0.014132, Context::Phoenix)), "Set up Phoenix account (0.014132 SOL rent)");
        let swap = Context::Swap { received_mint: Some("MintU".into()), received: 0.55 };
        assert_eq!(summary(t(Direction::Send, None, 0.01, swap.clone())), "Swapped 0.01 SOL for 0.55 USDC");
        assert_eq!(transfer_item(&t(Direction::Send, None, 0.01, swap), &symbols).unwrap().tokens, ["SOL", "USDC"]);
        let item = transfer_item(&t(Direction::Send, Some("MintU"), 12.0, Context::Phoenix), &symbols).unwrap();
        assert_eq!((item.kind, item.venue.as_deref()), (Kind::Perp, Some("phoenix")));
    }
}
