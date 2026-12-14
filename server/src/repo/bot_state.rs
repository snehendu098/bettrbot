use sqlx::PgExecutor;

pub const BOT_ID: &str = "bot_id";
pub const BOT_USERNAME: &str = "bot_username";
pub const BOT_REFRESH_TOKEN: &str = "bot_refresh_token";
pub const BOT_ACCESS_TOKEN: &str = "bot_access_token";
pub const BOT_ACCESS_EXPIRES_AT: &str = "bot_access_expires_at";

pub async fn get(db: impl PgExecutor<'_>, key: &str) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar("SELECT value FROM bot_state WHERE key = $1")
        .bind(key)
        .fetch_optional(db)
        .await
}

pub async fn set(db: impl PgExecutor<'_>, key: &str, value: &str) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO bot_state (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()",
    )
    .bind(key)
    .bind(value)
    .execute(db)
    .await?;
    Ok(())
}
