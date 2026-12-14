use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use sqlx::{FromRow, PgExecutor};
use uuid::Uuid;

use crate::services::spot::safety::Preset;

#[derive(Debug, Clone, FromRow)]
pub struct TradingRules {
    pub enabled: bool,
    pub max_sol_per_trade: Decimal,
    pub max_sol_per_day: Decimal,
    pub allowed_mints: Vec<String>,
    pub preset: Preset,
    pub privy_policy_id: Option<String>,
    pub updated_at: DateTime<Utc>,
}

pub struct RulesUpdate<'a> {
    pub enabled: bool,
    pub max_sol_per_trade: Decimal,
    pub max_sol_per_day: Decimal,
    pub allowed_mints: &'a [String],
    pub preset: Preset,
    pub privy_policy_id: &'a str,
}

pub async fn ensure_defaults(db: impl PgExecutor<'_>, user_id: Uuid) -> sqlx::Result<()> {
    sqlx::query("INSERT INTO trading_rules (user_id) VALUES ($1) ON CONFLICT DO NOTHING")
        .bind(user_id)
        .execute(db)
        .await?;
    Ok(())
}

pub async fn get(db: impl PgExecutor<'_>, user_id: Uuid) -> sqlx::Result<Option<TradingRules>> {
    sqlx::query_as("SELECT enabled, max_sol_per_trade, max_sol_per_day, allowed_mints, preset, privy_policy_id, updated_at FROM trading_rules WHERE user_id = $1")
        .bind(user_id)
        .fetch_optional(db)
        .await
}

pub async fn update(
    db: impl PgExecutor<'_>,
    user_id: Uuid,
    rules: &RulesUpdate<'_>,
) -> sqlx::Result<TradingRules> {
    sqlx::query_as(
        "UPDATE trading_rules
         SET enabled = $2, max_sol_per_trade = $3, max_sol_per_day = $4, allowed_mints = $5,
             preset = $6, privy_policy_id = $7, updated_at = now()
         WHERE user_id = $1
         RETURNING enabled, max_sol_per_trade, max_sol_per_day, allowed_mints, preset, privy_policy_id, updated_at",
    )
    .bind(user_id)
    .bind(rules.enabled)
    .bind(rules.max_sol_per_trade)
    .bind(rules.max_sol_per_day)
    .bind(rules.allowed_mints)
    .bind(rules.preset)
    .bind(rules.privy_policy_id)
    .fetch_one(db)
    .await
}
