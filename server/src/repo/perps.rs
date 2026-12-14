use rust_decimal::Decimal;
use sqlx::PgExecutor;
use uuid::Uuid;

use crate::repo::trades::TradeStatus;
use crate::services::intent::{PerpSide, PerpVenue};

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, sqlx::Type)]
#[sqlx(type_name = "venue_account_status", rename_all = "lowercase")]
#[serde(rename_all = "lowercase")]
pub enum VenueAccountStatus {
    Pending,
    Active,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, sqlx::Type)]
#[sqlx(type_name = "perp_action", rename_all = "lowercase")]
pub enum PerpOrderAction {
    Open,
    Close,
}

#[derive(sqlx::FromRow)]
pub struct VenueAccount {
    pub venue: PerpVenue,
    pub delegate_pubkey: String,
    pub delegate_secret: Vec<u8>,
    pub status: VenueAccountStatus,
    pub pending_message: Option<Vec<u8>>,
}

pub async fn accounts(db: impl PgExecutor<'_>, user_id: Uuid) -> sqlx::Result<Vec<VenueAccount>> {
    sqlx::query_as(
        "SELECT venue, delegate_pubkey, delegate_secret, status, pending_message
         FROM venue_accounts WHERE user_id = $1 ORDER BY venue",
    )
    .bind(user_id)
    .fetch_all(db)
    .await
}

pub async fn account(
    db: impl PgExecutor<'_>,
    user_id: Uuid,
    venue: PerpVenue,
) -> sqlx::Result<Option<VenueAccount>> {
    sqlx::query_as(
        "SELECT venue, delegate_pubkey, delegate_secret, status, pending_message
         FROM venue_accounts WHERE user_id = $1 AND venue = $2",
    )
    .bind(user_id)
    .bind(venue)
    .fetch_optional(db)
    .await
}

/// Creates the user's delegate for `venue` once; later calls keep the first key.
pub async fn create_account(
    db: impl PgExecutor<'_>,
    user_id: Uuid,
    venue: PerpVenue,
    delegate_pubkey: &str,
    delegate_secret: &[u8],
) -> sqlx::Result<VenueAccount> {
    sqlx::query_as(
        "INSERT INTO venue_accounts (user_id, venue, delegate_pubkey, delegate_secret)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, venue) DO UPDATE SET updated_at = now()
         RETURNING venue, delegate_pubkey, delegate_secret, status, pending_message",
    )
    .bind(user_id)
    .bind(venue)
    .bind(delegate_pubkey)
    .bind(delegate_secret)
    .fetch_one(db)
    .await
}

pub async fn set_pending_message(
    db: impl PgExecutor<'_>,
    user_id: Uuid,
    venue: PerpVenue,
    message: Option<&[u8]>,
) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE venue_accounts SET pending_message = $3, updated_at = now()
         WHERE user_id = $1 AND venue = $2",
    )
    .bind(user_id)
    .bind(venue)
    .bind(message)
    .execute(db)
    .await?;
    Ok(())
}

pub async fn activate(db: impl PgExecutor<'_>, user_id: Uuid, venue: PerpVenue) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE venue_accounts SET status = 'active', pending_message = NULL, updated_at = now()
         WHERE user_id = $1 AND venue = $2",
    )
    .bind(user_id)
    .bind(venue)
    .execute(db)
    .await?;
    Ok(())
}

pub struct NewPerpOrder<'a> {
    pub user_id: Uuid,
    pub post_id: Option<Uuid>,
    pub venue: PerpVenue,
    pub symbol: &'a str,
    pub action: PerpOrderAction,
    pub side: PerpSide,
    pub size: Decimal,
    pub leverage: u32,
    pub margin_usd: Decimal,
    pub mark_price: Decimal,
    pub sol_lamports: u64,
    pub fee_lamports: u64,
}

pub async fn insert_order(db: impl PgExecutor<'_>, order: &NewPerpOrder<'_>) -> sqlx::Result<Uuid> {
    sqlx::query_scalar(
        "INSERT INTO perp_orders (user_id, post_id, venue, symbol, action, side, size, leverage,
                                  margin_usd, mark_price, sol_lamports, fee_lamports)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id",
    )
    .bind(order.user_id)
    .bind(order.post_id)
    .bind(order.venue)
    .bind(order.symbol)
    .bind(order.action)
    .bind(order.side)
    .bind(order.size)
    .bind(order.leverage as i32)
    .bind(order.margin_usd)
    .bind(order.mark_price)
    .bind(order.sol_lamports as i64)
    .bind(order.fee_lamports as i64)
    .fetch_one(db)
    .await
}

pub struct OrderOutcome<'a> {
    pub status: TradeStatus,
    pub fill_price: Option<Decimal>,
    pub venue_ref: Option<&'a str>,
    pub fee_signature: Option<&'a str>,
    pub error: Option<&'a str>,
}

pub async fn finish_order(
    db: impl PgExecutor<'_>,
    order_id: Uuid,
    outcome: &OrderOutcome<'_>,
) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE perp_orders SET status = $2, fill_price = $3, venue_ref = $4, fee_signature = $5,
                                error = $6, updated_at = now()
         WHERE id = $1",
    )
    .bind(order_id)
    .bind(outcome.status)
    .bind(outcome.fill_price)
    .bind(outcome.venue_ref)
    .bind(outcome.fee_signature)
    .bind(outcome.error)
    .execute(db)
    .await?;
    Ok(())
}
