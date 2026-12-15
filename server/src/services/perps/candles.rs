//! Candle history for the app's perp charts, from Phoenix, cached per fixed window of
//! `WINDOW_CANDLES` bars. A window that has closed never changes, so it is kept for a day; the
//! open window lives one bar. Live bars come from `feed`, not from here.

use std::time::Duration;

use anyhow::Result;
use desk_model::{Candle, Venue};

use crate::services::intent::PerpVenue;
use crate::state::AppState;

/// Bars per cached window; also Phoenix's page size, so a window is one upstream call.
const WINDOW_CANDLES: i64 = 300;
const CLOSED_TTL: Duration = Duration::from_secs(24 * 60 * 60);
const MIN_OPEN_TTL: u64 = 5;
const MAX_OPEN_TTL: u64 = 60;

/// Intervals the chart offers, with their bar length in seconds.
pub const INTERVALS: [(&str, i64); 4] = [("1m", 60), ("5m", 300), ("1h", 3_600), ("1d", 86_400)];

pub fn interval_secs(interval: &str) -> Option<i64> {
    INTERVALS.iter().find(|(name, _)| *name == interval).map(|(_, secs)| *secs)
}

/// The two windows ending at `before` (unix seconds): enough for a full chart even when the
/// newest window has only just opened. Older pages: pass the oldest bar time as `before`.
pub async fn history(
    state: &AppState,
    venue: PerpVenue,
    symbol: &str,
    interval: &str,
    before: i64,
) -> Result<Vec<Candle>> {
    let step = interval_secs(interval).ok_or_else(|| anyhow::anyhow!("unsupported interval {interval}"))?;
    let now = chrono::Utc::now().timestamp();
    let (older, newer) = windows(before.min(now), step);
    let (mut candles, newest) = tokio::try_join!(
        window(state, venue, symbol, interval, older, now),
        window(state, venue, symbol, interval, newer, now),
    )?;
    candles.extend(newest);
    candles.retain(|c| c.time < before);
    Ok(candles)
}

async fn window(
    state: &AppState,
    venue: PerpVenue,
    symbol: &str,
    interval: &str,
    (start, end): (i64, i64),
    now: i64,
) -> Result<Vec<Candle>> {
    let key = format!("candles:{}:{symbol}:{interval}:{start}", venue.coingecko_id());
    let ttl = window_ttl(end, now, end - start);
    let (venues, symbol, interval) = (state.venues.clone(), symbol.to_owned(), interval.to_owned());
    state
        .cache
        .get_or_fetch(&state.redis, &key, ttl, move || async move {
            Ok(venues.live(venue)?.candles(&symbol, &interval, start, end - 1).await?)
        })
        .await
}

/// (previous window, window containing `at`), each `[start, end)` aligned to its size.
fn windows(at: i64, step: i64) -> ((i64, i64), (i64, i64)) {
    let span = step * WINDOW_CANDLES;
    let start = at.div_euclid(span) * span;
    ((start - span, start), (start, start + span))
}

/// Closed windows are final; the open one is refetched every bar (within sane bounds).
fn window_ttl(end: i64, now: i64, span: i64) -> Duration {
    if end <= now {
        return CLOSED_TTL;
    }
    let bar = (span / WINDOW_CANDLES) as u64;
    Duration::from_secs(bar.clamp(MIN_OPEN_TTL, MAX_OPEN_TTL))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_align_and_cover_the_newest_bar() {
        let step = 60;
        let span = step * WINDOW_CANDLES;
        let at = 10 * span + 123;
        assert_eq!(windows(at, step), ((9 * span, 10 * span), (10 * span, 11 * span)));
        assert_eq!(windows(10 * span, step).1.0, 10 * span, "a boundary opens a new window");
    }

    #[test]
    fn closed_windows_live_a_day_open_ones_one_bar() {
        let span_1m = 60 * WINDOW_CANDLES;
        assert_eq!(window_ttl(1_000, 1_000, span_1m), CLOSED_TTL);
        assert_eq!(window_ttl(2_000, 1_000, span_1m), Duration::from_secs(60));
        assert_eq!(window_ttl(2_000, 1_000, 86_400 * WINDOW_CANDLES), Duration::from_secs(MAX_OPEN_TTL));
        assert_eq!(window_ttl(2_000, 1_000, WINDOW_CANDLES), Duration::from_secs(MIN_OPEN_TTL));
    }

    #[test]
    fn only_offered_intervals_are_accepted() {
        assert_eq!(interval_secs("5m"), Some(300));
        assert_eq!(interval_secs("1s"), None);
        assert_eq!(interval_secs("4h"), None);
    }
}
