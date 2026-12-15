use chrono::{DateTime, Utc};
use sqlx::{FromRow, PgExecutor};
use uuid::Uuid;

#[derive(Debug, Clone, FromRow, serde::Serialize)]
pub struct Follow {
    pub address: String,
    pub label: Option<String>,
    pub created_at: DateTime<Utc>,
}

pub async fn list(db: impl PgExecutor<'_>, user_id: Uuid) -> sqlx::Result<Vec<Follow>> {
    sqlx::query_as("SELECT address, label, created_at FROM followed_wallets WHERE user_id = $1 ORDER BY created_at DESC")
        .bind(user_id)
        .fetch_all(db)
        .await
}

pub async fn count(db: impl PgExecutor<'_>, user_id: Uuid) -> sqlx::Result<i64> {
    sqlx::query_scalar("SELECT count(*) FROM followed_wallets WHERE user_id = $1").bind(user_id).fetch_one(db).await
}

/// Adds or relabels a follow.
pub async fn upsert(db: impl PgExecutor<'_>, user_id: Uuid, address: &str, label: Option<&str>) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO followed_wallets (user_id, address, label) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, address) DO UPDATE SET label = EXCLUDED.label",
    )
    .bind(user_id)
    .bind(address)
    .bind(label)
    .execute(db)
    .await?;
    Ok(())
}

pub async fn remove(db: impl PgExecutor<'_>, user_id: Uuid, address: &str) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM followed_wallets WHERE user_id = $1 AND address = $2")
        .bind(user_id)
        .bind(address)
        .execute(db)
        .await?;
    Ok(())
}
