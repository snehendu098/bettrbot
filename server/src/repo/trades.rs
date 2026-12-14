use rust_decimal::Decimal;
use sqlx::PgExecutor;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, sqlx::Type)]
#[sqlx(type_name = "trade_side", rename_all = "lowercase")]
pub enum TradeSide {
    Buy,
    Sell,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, sqlx::Type)]
#[sqlx(type_name = "trade_status", rename_all = "lowercase")]
pub enum TradeStatus {
    Pending,
    Confirmed,
    Failed,
}

pub struct NewTrade<'a> {
    pub user_id: Uuid,
    pub post_id: Option<Uuid>,
    pub side: TradeSide,
    pub token_mint: &'a str,
    pub token_symbol: &'a str,
    pub provider: &'a str,
    pub pool_address: Option<&'a str>,
    pub pinned: bool,
    pub in_amount: u64,
    pub out_amount: u64,
    pub sol_lamports: u64,
    pub sol_price_usd: Decimal,
    pub fee_lamports: u64,
}

pub async fn insert(db: impl PgExecutor<'_>, trade: &NewTrade<'_>) -> sqlx::Result<Uuid> {
    sqlx::query_scalar(
        "INSERT INTO trades (user_id, post_id, side, token_mint, token_symbol, provider, pool_address,
                             pinned, in_amount, out_amount, sol_lamports, sol_price_usd, fee_lamports)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id",
    )
    .bind(trade.user_id)
    .bind(trade.post_id)
    .bind(trade.side)
    .bind(trade.token_mint)
    .bind(trade.token_symbol)
    .bind(trade.provider)
    .bind(trade.pool_address)
    .bind(trade.pinned)
    .bind(Decimal::from(trade.in_amount))
    .bind(Decimal::from(trade.out_amount))
    .bind(trade.sol_lamports as i64)
    .bind(trade.sol_price_usd)
    .bind(trade.fee_lamports as i64)
    .fetch_one(db)
    .await
}

pub async fn finish(
    db: impl PgExecutor<'_>,
    trade_id: Uuid,
    status: TradeStatus,
    signature: Option<&str>,
    error: Option<&str>,
) -> sqlx::Result<()> {
    sqlx::query("UPDATE trades SET status = $2, signature = $3, error = $4, updated_at = now() WHERE id = $1")
        .bind(trade_id)
        .bind(status)
        .bind(signature)
        .bind(error)
        .execute(db)
        .await?;
    Ok(())
}

/// SOL value of the user's spot trades and perp orders in the last 24 hours, failed ones
/// excluded. Spot and perps share one daily limit.
pub async fn sol_lamports_last_day(db: impl PgExecutor<'_>, user_id: Uuid) -> sqlx::Result<u64> {
    let total: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(sol_lamports), 0)::bigint FROM (
             SELECT sol_lamports, status, created_at FROM trades WHERE user_id = $1
             UNION ALL
             -- A filled order stays counted even if marked failed for its fee.
             SELECT sol_lamports, CASE WHEN venue_ref IS NULL THEN status ELSE 'confirmed' END, created_at
             FROM perp_orders WHERE user_id = $1
             UNION ALL
             SELECT sol_lamports, CASE WHEN signature IS NULL THEN status ELSE 'confirmed' END, created_at
             FROM predict_orders WHERE user_id = $1
         ) recent
         WHERE status <> 'failed' AND created_at > now() - interval '24 hours'",
    )
    .bind(user_id)
    .fetch_one(db)
    .await?;
    Ok(total.max(0) as u64)
}

pub async fn exists_for_post(db: impl PgExecutor<'_>, post_id: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM trades WHERE post_id = $1)
             OR EXISTS (SELECT 1 FROM perp_orders WHERE post_id = $1)
             OR EXISTS (SELECT 1 FROM predict_orders WHERE post_id = $1)",
    )
        .bind(post_id)
        .fetch_one(db)
        .await
}
