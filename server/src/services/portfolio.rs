//! Portfolio value history from periodic snapshots (no reconstruction, no estimates).

use anyhow::Result;
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::repo::users::User;
use crate::repo::wallets::Wallet;
use crate::services::holdings;
use crate::state::AppState;

pub const MAX_POINTS: usize = 200;

/// `t` is unix ms, `v` USD.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Point {
    pub t: i64,
    pub v: f64,
}

#[derive(Debug, Clone, Copy, Deserialize)]
pub enum Range {
    #[serde(rename = "1D")]
    Day,
    #[serde(rename = "1W")]
    Week,
    #[serde(rename = "1M")]
    Month,
    #[serde(rename = "1Y")]
    Year,
}

impl Range {
    pub fn lookback(self) -> Duration {
        match self {
            Self::Day => Duration::days(1),
            Self::Week => Duration::days(7),
            Self::Month => Duration::days(30),
            Self::Year => Duration::days(365),
        }
    }
}

pub async fn series(state: &AppState, user_id: Uuid, range: Range) -> Result<Vec<Point>> {
    let since = Utc::now() - range.lookback();
    let rows: Vec<(DateTime<Utc>, f64)> = sqlx::query_as(
        "SELECT at, value_usd FROM portfolio_snapshots WHERE user_id = $1 AND at >= $2 ORDER BY at",
    )
    .bind(user_id)
    .bind(since)
    .fetch_all(&state.db)
    .await?;
    let points = rows.into_iter().map(|(at, v)| Point { t: at.timestamp_millis(), v }).collect();
    Ok(downsample(points, MAX_POINTS))
}

/// Records every wallet's current value. One failing wallet doesn't stop the rest.
pub async fn snapshot_all(state: &AppState) -> Result<usize> {
    let accounts: Vec<(User, Wallet)> = users_with_wallets(state).await?;
    let mut recorded = 0;
    for (user, wallet) in &accounts {
        match holdings::load(state, user, wallet).await {
            Ok(h) => {
                sqlx::query("INSERT INTO portfolio_snapshots (user_id, value_usd) VALUES ($1, $2)")
                    .bind(user.id)
                    .bind(h.total_usd)
                    .execute(&state.db)
                    .await?;
                recorded += 1;
                crate::bus::ui::notify(&state.redis, user.id, &[crate::bus::ui::UiKind::Holdings]).await;
            }
            Err(error) => tracing::warn!(user_id = %user.id, "snapshot skipped: {error:#}"),
        }
    }
    Ok(recorded)
}

async fn users_with_wallets(state: &AppState) -> Result<Vec<(User, Wallet)>> {
    let mut accounts = Vec::new();
    for user in crate::repo::users::all(&state.db).await? {
        if let Some(wallet) = crate::repo::wallets::find_by_user(&state.db, user.id).await? {
            accounts.push((user, wallet));
        }
    }
    Ok(accounts)
}

/// Evenly picks at most `max` points, always keeping the first and the latest.
pub fn downsample(points: Vec<Point>, max: usize) -> Vec<Point> {
    if points.len() <= max || max < 2 {
        return points;
    }
    let last = points.len() - 1;
    (0..max).map(|i| points[i * last / (max - 1)]).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn points(n: i64) -> Vec<Point> {
        (0..n).map(|i| Point { t: i, v: i as f64 }).collect()
    }

    #[test]
    fn short_series_pass_through() {
        assert_eq!(downsample(points(3), 200), points(3));
        assert!(downsample(vec![], 200).is_empty());
    }

    #[test]
    fn long_series_keep_first_last_and_cap() {
        let sampled = downsample(points(1000), 200);
        assert!(sampled.len() <= 200);
        assert_eq!(sampled.first().unwrap().t, 0);
        assert_eq!(sampled.last().unwrap().t, 999, "latest value always shown");
        assert!(sampled.windows(2).all(|w| w[0].t < w[1].t));
    }

    #[test]
    fn ranges_map_to_lookback() {
        assert_eq!(Range::Day.lookback(), chrono::Duration::days(1));
        assert_eq!(Range::Year.lookback(), chrono::Duration::days(365));
    }
}
