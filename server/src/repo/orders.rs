//! Waiting orders (`pending_orders`) and DCA plans (`dca_plans`).

use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use sqlx::{FromRow, PgExecutor};
use uuid::Uuid;

use crate::services::intent::{PerpSide, PerpVenue};

pub const LIMIT_BUY: &str = "limit_buy";
pub const MCAP_BUY: &str = "mcap_buy";
pub const TAKE_PROFIT: &str = "take_profit";
pub const STOP_LOSS: &str = "stop_loss";
pub const TRAILING_STOP: &str = "trailing_stop";

#[derive(Debug, Clone, FromRow, serde::Serialize)]
pub struct PendingOrder {
    pub id: Uuid,
    pub user_id: Uuid,
    pub post_id: Option<Uuid>,
    pub kind: String,
    pub asset: String,
    pub symbol: String,
    pub venue: Option<PerpVenue>,
    pub side: Option<PerpSide>,
    pub amount: Option<Decimal>,
    pub trigger: Decimal,
    pub peak: Option<Decimal>,
    pub take_profit: Option<Decimal>,
    pub stop_loss: Option<Decimal>,
    pub slippage_bps: Option<i32>,
    pub group_id: Option<Uuid>,
    pub status: String,
    pub expires_at: DateTime<Utc>,
    pub created_at: DateTime<Utc>,
}

pub struct NewPending<'a> {
    pub user_id: Uuid,
    pub post_id: Option<Uuid>,
    pub kind: &'a str,
    pub asset: &'a str,
    pub symbol: &'a str,
    pub venue: Option<PerpVenue>,
    pub side: Option<PerpSide>,
    pub amount: Option<Decimal>,
    pub trigger: Decimal,
    pub peak: Option<Decimal>,
    pub take_profit: Option<Decimal>,
    pub stop_loss: Option<Decimal>,
    pub slippage_bps: Option<i32>,
    pub group_id: Option<Uuid>,
}

macro_rules! pending_columns {
    () => {
        "id, user_id, post_id, kind, asset, symbol, venue, side, amount, trigger, peak, take_profit, stop_loss, slippage_bps, group_id, status, expires_at, created_at"
    };
}

pub async fn insert_pending(db: impl PgExecutor<'_>, order: &NewPending<'_>) -> sqlx::Result<Uuid> {
    sqlx::query_scalar(
        "INSERT INTO pending_orders
             (user_id, post_id, kind, asset, symbol, venue, side, amount, trigger, peak, take_profit, stop_loss, slippage_bps, group_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id",
    )
    .bind(order.user_id)
    .bind(order.post_id)
    .bind(order.kind)
    .bind(order.asset)
    .bind(order.symbol)
    .bind(order.venue)
    .bind(order.side)
    .bind(order.amount)
    .bind(order.trigger)
    .bind(order.peak)
    .bind(order.take_profit)
    .bind(order.stop_loss)
    .bind(order.slippage_bps)
    .bind(order.group_id)
    .fetch_one(db)
    .await
}

pub async fn active(db: impl PgExecutor<'_>) -> sqlx::Result<Vec<PendingOrder>> {
    sqlx::query_as(concat!("SELECT ", pending_columns!(), " FROM pending_orders WHERE status = 'active' ORDER BY created_at"))
        .fetch_all(db)
        .await
}

pub async fn active_for_user(db: impl PgExecutor<'_>, user_id: Uuid) -> sqlx::Result<Vec<PendingOrder>> {
    sqlx::query_as(concat!("SELECT ", pending_columns!(), " FROM pending_orders WHERE user_id = $1 AND status = 'active' ORDER BY created_at DESC"))
    .bind(user_id)
    .fetch_all(db)
    .await
}

/// Claims an active order for firing; `false` if another worker (or a cancel) got there first.
pub async fn claim(db: impl PgExecutor<'_>, id: Uuid) -> sqlx::Result<bool> {
    let claimed = sqlx::query("UPDATE pending_orders SET status = 'firing', updated_at = now() WHERE id = $1 AND status = 'active'")
        .bind(id)
        .execute(db)
        .await?;
    Ok(claimed.rows_affected() == 1)
}

pub async fn finish(db: impl PgExecutor<'_>, id: Uuid, status: &str, error: Option<&str>) -> sqlx::Result<()> {
    sqlx::query("UPDATE pending_orders SET status = $2, error = $3, updated_at = now() WHERE id = $1")
        .bind(id)
        .bind(status)
        .bind(error)
        .execute(db)
        .await?;
    Ok(())
}

pub async fn set_peak(db: impl PgExecutor<'_>, id: Uuid, peak: Decimal) -> sqlx::Result<()> {
    sqlx::query("UPDATE pending_orders SET peak = $2, updated_at = now() WHERE id = $1 AND status = 'active'")
        .bind(id)
        .bind(peak)
        .execute(db)
        .await?;
    Ok(())
}

/// Cancels the other order of a TP/SL pair.
pub async fn cancel_group(db: impl PgExecutor<'_>, group_id: Uuid, except: Uuid) -> sqlx::Result<()> {
    sqlx::query("UPDATE pending_orders SET status = 'cancelled', updated_at = now() WHERE group_id = $1 AND id <> $2 AND status = 'active'")
        .bind(group_id)
        .bind(except)
        .execute(db)
        .await?;
    Ok(())
}

/// Cancels the user's active orders on `asset` (or one order by id); returns how many.
pub async fn cancel_for_user(db: impl PgExecutor<'_>, user_id: Uuid, asset: Option<&str>, id: Option<Uuid>) -> sqlx::Result<u64> {
    let done = sqlx::query(
        "UPDATE pending_orders SET status = 'cancelled', updated_at = now()
         WHERE user_id = $1 AND status = 'active' AND ($2::text IS NULL OR asset = $2) AND ($3::uuid IS NULL OR id = $3)",
    )
    .bind(user_id)
    .bind(asset)
    .bind(id)
    .execute(db)
    .await?;
    Ok(done.rows_affected())
}

pub async fn expire_old(db: impl PgExecutor<'_>) -> sqlx::Result<u64> {
    let done = sqlx::query("UPDATE pending_orders SET status = 'expired', updated_at = now() WHERE status = 'active' AND expires_at < now()")
        .execute(db)
        .await?;
    Ok(done.rows_affected())
}

pub async fn count_active(db: impl PgExecutor<'_>, user_id: Uuid) -> sqlx::Result<i64> {
    sqlx::query_scalar("SELECT count(*) FROM pending_orders WHERE user_id = $1 AND status = 'active'")
        .bind(user_id)
        .fetch_one(db)
        .await
}

#[derive(Debug, Clone, FromRow, serde::Serialize)]
pub struct DcaPlan {
    pub id: Uuid,
    pub user_id: Uuid,
    pub post_id: Option<Uuid>,
    pub mint: String,
    pub symbol: String,
    pub sol_per_buy: Decimal,
    pub buys_total: i32,
    pub buys_done: i32,
    pub interval_secs: i32,
    pub next_at: DateTime<Utc>,
    pub fails: i32,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

macro_rules! dca_columns {
    () => {
        "id, user_id, post_id, mint, symbol, sol_per_buy, buys_total, buys_done, interval_secs, next_at, fails, status, created_at"
    };
}

pub struct NewDca<'a> {
    pub user_id: Uuid,
    pub post_id: Option<Uuid>,
    pub mint: &'a str,
    pub symbol: &'a str,
    pub sol_per_buy: Decimal,
    pub buys_total: i32,
    pub buys_done: i32,
    pub interval_secs: i32,
    pub next_at: DateTime<Utc>,
}

pub async fn insert_dca(db: impl PgExecutor<'_>, plan: &NewDca<'_>) -> sqlx::Result<Uuid> {
    sqlx::query_scalar(
        "INSERT INTO dca_plans (user_id, post_id, mint, symbol, sol_per_buy, buys_total, buys_done, interval_secs, next_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id",
    )
    .bind(plan.user_id)
    .bind(plan.post_id)
    .bind(plan.mint)
    .bind(plan.symbol)
    .bind(plan.sol_per_buy)
    .bind(plan.buys_total)
    .bind(plan.buys_done)
    .bind(plan.interval_secs)
    .bind(plan.next_at)
    .fetch_one(db)
    .await
}

/// Claims every due plan (`active` → `running`) so a second worker can't double-buy.
pub async fn claim_due_dca(db: impl PgExecutor<'_>) -> sqlx::Result<Vec<DcaPlan>> {
    sqlx::query_as(concat!("UPDATE dca_plans SET status = 'running', updated_at = now()
         WHERE id IN (SELECT id FROM dca_plans WHERE status = 'active' AND next_at <= now() FOR UPDATE SKIP LOCKED)
         RETURNING ", dca_columns!()))
    .fetch_all(db)
    .await
}

/// Records one scheduled buy's result and returns the plan to `active` or a final status.
pub async fn record_dca_buy(db: impl PgExecutor<'_>, id: Uuid, bought: bool, status: &str, next_at: DateTime<Utc>) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE dca_plans SET buys_done = buys_done + $2::int, fails = CASE WHEN $3 THEN 0 ELSE fails + 1 END,
                status = $4, next_at = $5, updated_at = now() WHERE id = $1",
    )
    .bind(id)
    .bind(i32::from(bought))
    .bind(bought)
    .bind(status)
    .bind(next_at)
    .execute(db)
    .await?;
    Ok(())
}

pub async fn active_dca_for_user(db: impl PgExecutor<'_>, user_id: Uuid) -> sqlx::Result<Vec<DcaPlan>> {
    sqlx::query_as(concat!("SELECT ", dca_columns!(), " FROM dca_plans WHERE user_id = $1 AND status IN ('active', 'running') ORDER BY created_at DESC"))
    .bind(user_id)
    .fetch_all(db)
    .await
}

/// Stops the user's plans on `mint` (or one plan by id); returns how many.
pub async fn stop_dca(db: impl PgExecutor<'_>, user_id: Uuid, mint: Option<&str>, id: Option<Uuid>) -> sqlx::Result<u64> {
    let done = sqlx::query(
        "UPDATE dca_plans SET status = 'stopped', updated_at = now()
         WHERE user_id = $1 AND status = 'active' AND ($2::text IS NULL OR mint = $2) AND ($3::uuid IS NULL OR id = $3)",
    )
    .bind(user_id)
    .bind(mint)
    .bind(id)
    .execute(db)
    .await?;
    Ok(done.rows_affected())
}
