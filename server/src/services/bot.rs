use anyhow::{Context, Result};
use chrono::{DateTime, Duration, Utc};
use sqlx::{PgConnection, PgPool};

use crate::clients::x::XClient;
use crate::config::required;
use crate::repo::bot_state;

/// Serialises refreshes across processes: X rotates the refresh token on every use, so two
/// concurrent refreshes would invalidate each other.
const REFRESH_LOCK_KEY: i64 = 0x6265_7474_725f_7831;
const EXPIRY_MARGIN: Duration = Duration::minutes(5);
const DEFAULT_TTL_SECS: i64 = 7_200;
const TOKEN_REFRESH_HELP: &str = "bot token refresh failed. Generate new tokens in the X console, \
    set REFRESH_TOKEN in main/.env, then delete the 'bot_refresh_token' row in bot_state";

/// The bot's user access token, refreshed when it is about to expire.
pub async fn access_token(db: &PgPool, x: &XClient) -> Result<String> {
    if let Some(token) = cached_token(&mut *db.acquire().await?).await? {
        return Ok(token);
    }
    let mut tx = db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock($1)")
        .bind(REFRESH_LOCK_KEY)
        .execute(&mut *tx)
        .await?;
    if let Some(token) = cached_token(&mut tx).await? {
        return Ok(token);
    }

    let refresh_token = match bot_state::get(&mut *tx, bot_state::BOT_REFRESH_TOKEN).await? {
        Some(token) => token,
        None => required("REFRESH_TOKEN")?,
    };
    let token = x
        .refresh(&refresh_token)
        .await
        .context(TOKEN_REFRESH_HELP)?;
    let expires_at = Utc::now() + Duration::seconds(token.expires_in.unwrap_or(DEFAULT_TTL_SECS));

    if let Some(rotated) = &token.refresh_token {
        bot_state::set(&mut *tx, bot_state::BOT_REFRESH_TOKEN, rotated).await?;
    }
    bot_state::set(&mut *tx, bot_state::BOT_ACCESS_TOKEN, &token.access_token).await?;
    bot_state::set(
        &mut *tx,
        bot_state::BOT_ACCESS_EXPIRES_AT,
        &expires_at.to_rfc3339(),
    )
    .await?;
    tx.commit().await?;
    Ok(token.access_token)
}

async fn cached_token(conn: &mut PgConnection) -> Result<Option<String>> {
    let expires_at = bot_state::get(&mut *conn, bot_state::BOT_ACCESS_EXPIRES_AT).await?;
    let is_fresh = expires_at
        .and_then(|v| DateTime::parse_from_rfc3339(&v).ok())
        .is_some_and(|t| t.with_timezone(&Utc) > Utc::now() + EXPIRY_MARGIN);
    if !is_fresh {
        return Ok(None);
    }
    Ok(bot_state::get(&mut *conn, bot_state::BOT_ACCESS_TOKEN).await?)
}
