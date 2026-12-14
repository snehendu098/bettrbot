use chrono::{DateTime, Utc};
use desk_jup_predict::ListedMarket;
use rust_decimal::Decimal;
use serde::Serialize;
use sqlx::PgExecutor;
use uuid::Uuid;

use crate::repo::trades::TradeStatus;
use crate::services::intent::Outcome;

#[derive(Debug, Clone, Copy, PartialEq, Eq, sqlx::Type)]
#[sqlx(type_name = "predict_action", rename_all = "lowercase")]
pub enum PredictOrderAction {
    Buy,
    Close,
}

#[derive(Debug, Clone, sqlx::FromRow, Serialize)]
pub struct CachedMarket {
    pub id: i32,
    pub market_id: String,
    pub title: String,
    pub event_title: String,
    pub yes_price: f64,
    pub no_price: f64,
    pub closes_at: DateTime<Utc>,
    pub is_open: bool,
}

/// Upserts one sync page. Existing rows keep their id, so their codes never change.
pub async fn upsert_markets(db: impl PgExecutor<'_>, markets: &[ListedMarket]) -> sqlx::Result<()> {
    let column = |f: fn(&ListedMarket) -> String| markets.iter().map(f).collect::<Vec<_>>();
    let prices = |f: fn(&ListedMarket) -> f64| markets.iter().map(f).collect::<Vec<_>>();
    let closes: Vec<DateTime<Utc>> = markets
        .iter()
        .map(|m| DateTime::from_timestamp(m.closes_at, 0).unwrap_or_default())
        .collect();
    sqlx::query(
        "INSERT INTO prediction_markets (market_id, title, event_title, yes_price, no_price, volume_usd, closes_at)
         SELECT * FROM UNNEST($1::text[], $2::text[], $3::text[], $4::float8[], $5::float8[], $6::float8[], $7::timestamptz[])
         ON CONFLICT (market_id) DO UPDATE SET
             title = EXCLUDED.title, event_title = EXCLUDED.event_title,
             yes_price = EXCLUDED.yes_price, no_price = EXCLUDED.no_price,
             volume_usd = EXCLUDED.volume_usd, closes_at = EXCLUDED.closes_at,
             is_open = true, synced_at = now()",
    )
    .bind(column(|m| m.market_id.clone()))
    .bind(column(|m| m.title.clone()))
    .bind(column(|m| m.event_title.clone()))
    .bind(prices(|m| m.yes_price))
    .bind(prices(|m| m.no_price))
    .bind(prices(|m| m.volume_usd))
    .bind(closes)
    .execute(db)
    .await?;
    Ok(())
}

/// After a complete sync: markets it didn't see are no longer open.
pub async fn close_unseen(db: impl PgExecutor<'_>, sync_started: DateTime<Utc>) -> sqlx::Result<u64> {
    let result = sqlx::query("UPDATE prediction_markets SET is_open = false WHERE is_open AND synced_at < $1")
        .bind(sync_started)
        .execute(db)
        .await?;
    Ok(result.rows_affected())
}

pub async fn search(db: impl PgExecutor<'_>, tsquery: &str, limit: i64) -> sqlx::Result<Vec<CachedMarket>> {
    sqlx::query_as(
        "SELECT id, market_id, title, event_title, yes_price, no_price, closes_at, is_open
         FROM prediction_markets, to_tsquery('simple', $1) query
         WHERE is_open AND closes_at > now() AND search @@ query
         ORDER BY ts_rank(search, query) DESC, volume_usd DESC
         LIMIT $2",
    )
    .bind(tsquery)
    .bind(limit)
    .fetch_all(db)
    .await
}

pub async fn market(db: impl PgExecutor<'_>, id: i32) -> sqlx::Result<Option<CachedMarket>> {
    sqlx::query_as(
        "SELECT id, market_id, title, event_title, yes_price, no_price, closes_at, is_open
         FROM prediction_markets WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(db)
    .await
}

pub async fn markets_by_market_ids(
    db: impl PgExecutor<'_>,
    market_ids: &[String],
) -> sqlx::Result<Vec<CachedMarket>> {
    sqlx::query_as(
        "SELECT id, market_id, title, event_title, yes_price, no_price, closes_at, is_open
         FROM prediction_markets WHERE market_id = ANY($1)",
    )
    .bind(market_ids)
    .fetch_all(db)
    .await
}

pub struct NewPredictOrder {
    pub user_id: Uuid,
    pub post_id: Option<Uuid>,
    pub market_ref: i32,
    pub action: PredictOrderAction,
    pub outcome: Outcome,
    pub usd: Decimal,
    pub price: Option<f64>,
    pub sol_lamports: u64,
    pub fee_lamports: u64,
}

pub async fn insert_order(db: impl PgExecutor<'_>, order: &NewPredictOrder) -> sqlx::Result<Uuid> {
    sqlx::query_scalar(
        "INSERT INTO predict_orders (user_id, post_id, market_ref, action, outcome, usd, price, sol_lamports, fee_lamports)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id",
    )
    .bind(order.user_id)
    .bind(order.post_id)
    .bind(order.market_ref)
    .bind(order.action)
    .bind(order.outcome)
    .bind(order.usd)
    .bind(order.price)
    .bind(order.sol_lamports as i64)
    .bind(order.fee_lamports as i64)
    .fetch_one(db)
    .await
}

pub struct PredictOutcome<'a> {
    pub status: TradeStatus,
    pub order_pubkey: Option<&'a str>,
    pub signature: Option<&'a str>,
    pub fee_signature: Option<&'a str>,
    pub error: Option<&'a str>,
}

pub async fn finish_order(db: impl PgExecutor<'_>, order_id: Uuid, outcome: &PredictOutcome<'_>) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE predict_orders SET status = $2, order_pubkey = $3, signature = $4, fee_signature = $5,
                                   error = $6, updated_at = now()
         WHERE id = $1",
    )
    .bind(order_id)
    .bind(outcome.status)
    .bind(outcome.order_pubkey)
    .bind(outcome.signature)
    .bind(outcome.fee_signature)
    .bind(outcome.error)
    .execute(db)
    .await?;
    Ok(())
}

/// Users the bot may sign for: rules on and bot signer granted.
pub async fn claimable_user_ids(db: impl PgExecutor<'_>) -> sqlx::Result<Vec<Uuid>> {
    sqlx::query_scalar(
        "SELECT w.user_id FROM wallets w JOIN trading_rules r ON r.user_id = w.user_id
         WHERE w.bot_signer_enabled AND r.enabled",
    )
    .fetch_all(db)
    .await
}
