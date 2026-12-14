use sqlx::{FromRow, PgExecutor};
use uuid::Uuid;

#[derive(Debug, Clone, FromRow)]
pub struct Wallet {
    pub id: Uuid,
    pub user_id: Uuid,
    pub privy_wallet_id: String,
    pub address: String,
    pub bot_signer_enabled: bool,
}

pub async fn upsert(
    db: impl PgExecutor<'_>,
    user_id: Uuid,
    privy_wallet_id: &str,
    address: &str,
) -> sqlx::Result<Wallet> {
    sqlx::query_as(
        "INSERT INTO wallets (user_id, privy_wallet_id, address) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, chain) DO UPDATE
           SET privy_wallet_id = excluded.privy_wallet_id, address = excluded.address
         RETURNING id, user_id, privy_wallet_id, address, bot_signer_enabled",
    )
    .bind(user_id)
    .bind(privy_wallet_id)
    .bind(address)
    .fetch_one(db)
    .await
}

pub async fn find_by_user(db: impl PgExecutor<'_>, user_id: Uuid) -> sqlx::Result<Option<Wallet>> {
    sqlx::query_as("SELECT id, user_id, privy_wallet_id, address, bot_signer_enabled FROM wallets WHERE user_id = $1")
        .bind(user_id)
        .fetch_optional(db)
        .await
}

pub async fn set_bot_signer_enabled(
    db: impl PgExecutor<'_>,
    user_id: Uuid,
    enabled: bool,
) -> sqlx::Result<()> {
    sqlx::query("UPDATE wallets SET bot_signer_enabled = $2 WHERE user_id = $1")
        .bind(user_id)
        .bind(enabled)
        .execute(db)
        .await?;
    Ok(())
}
