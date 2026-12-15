//! Perp chart data for the web app: cached candle history and a live SSE stream of bars and
//! mark prices, both from Phoenix.

use std::convert::Infallible;
use std::time::Duration;

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::response::sse::{Event, KeepAlive, Sse};
use desk_model::Candle;
use futures_util::{Stream, stream};
use serde::Deserialize;
use tokio::sync::broadcast::error::RecvError;

use crate::error::{AppError, AppResult};
use crate::routes::auth::Caller;
use crate::services::intent::PerpVenue;
use crate::services::perps::candles;
use crate::services::perps::feed::{Key, Tick};
use crate::state::AppState;

const KEEP_ALIVE: Duration = Duration::from_secs(15);
const MAX_SYMBOL_LEN: usize = 12;

#[derive(Deserialize)]
pub struct ChartQuery {
    symbol: String,
    interval: String,
    /// Unix seconds; bars strictly before it. Defaults to now.
    before: Option<i64>,
}

/// `GET /perps/{venue}/candles?symbol=SOL&interval=1m[&before=]`.
pub async fn candles(
    State(state): State<AppState>,
    caller: Caller,
    Path(venue): Path<PerpVenue>,
    Query(query): Query<ChartQuery>,
) -> AppResult<Json<Vec<Candle>>> {
    caller.registered()?;
    let key = chart_key(&query.symbol, &query.interval)?;
    let before = query.before.unwrap_or_else(|| chrono::Utc::now().timestamp() + 1);
    Ok(Json(candles::history(&state, venue, &key.symbol, &key.interval, before).await?))
}

#[derive(Deserialize)]
pub struct StatsQuery {
    symbol: String,
}

/// `GET /perps/{venue}/stats?symbol=SOL`: CoinGecko funding, open interest and 24h volume.
pub async fn stats(
    State(state): State<AppState>,
    caller: Caller,
    Path(venue): Path<PerpVenue>,
    Query(query): Query<StatsQuery>,
) -> AppResult<Json<crate::services::perps::PerpStats>> {
    caller.registered()?;
    let key = chart_key(&query.symbol, "1m")?;
    crate::services::perps::stats(&state, venue, &key.symbol)
        .await?
        .map(Json)
        .ok_or(AppError::NotFound("no CoinGecko data for that market"))
}

/// `GET /perps/{venue}/stream?symbol=SOL&interval=1m`: SSE of `Tick`s (bar updates and mark
/// prices), starting with the newest known ones. A client that falls behind is disconnected and
/// should refetch history on reconnect.
pub async fn stream(
    State(state): State<AppState>,
    caller: Caller,
    Path(venue): Path<PerpVenue>,
    Query(query): Query<ChartQuery>,
) -> AppResult<Sse<impl Stream<Item = Result<Event, Infallible>>>> {
    caller.registered()?;
    state.venues.live(venue).map_err(|e| AppError::BadRequest(e.to_string()))?;
    let key = chart_key(&query.symbol, &query.interval)?;
    let (viewer, snapshot) = state.feed.watch(key.clone());
    let stopping = state.stopping.clone();
    let first = stream::iter(snapshot.into_iter().map(|tick| Ok(event(&tick))));
    let live = stream::unfold((viewer, stopping), move |(mut viewer, mut stopping)| {
        let key = key.clone();
        async move {
            loop {
                if *stopping.borrow() {
                    return None;
                }
                let received = tokio::select! {
                    _ = stopping.changed() => continue,
                    received = viewer.ticks.recv() => received,
                };
                match received {
                    Ok(tick) if tick.is_for(&key) => return Some((Ok(event(&tick)), (viewer, stopping))),
                    Ok(_) => continue,
                    Err(RecvError::Lagged(_)) | Err(RecvError::Closed) => return None,
                }
            }
        }
    });
    Ok(Sse::new(stream::StreamExt::chain(first, live)).keep_alive(KeepAlive::new().interval(KEEP_ALIVE)))
}

fn event(tick: &Tick) -> Event {
    Event::default().data(serde_json::to_string(tick).unwrap_or_default())
}

fn chart_key(symbol: &str, interval: &str) -> AppResult<Key> {
    let symbol_ok = (1..=MAX_SYMBOL_LEN).contains(&symbol.len()) && symbol.chars().all(|c| c.is_ascii_alphanumeric());
    if !symbol_ok {
        return Err(AppError::BadRequest("symbol must be like SOL".into()));
    }
    if candles::interval_secs(interval).is_none() {
        let offered: Vec<&str> = candles::INTERVALS.iter().map(|(name, _)| *name).collect();
        return Err(AppError::BadRequest(format!("interval must be one of {}", offered.join(", "))));
    }
    Ok(Key { symbol: symbol.to_ascii_uppercase(), interval: interval.to_owned() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chart_keys_are_validated_and_normalized() {
        assert_eq!(chart_key("sol", "5m").unwrap(), Key { symbol: "SOL".into(), interval: "5m".into() });
        assert!(chart_key("SO-L", "5m").is_err());
        assert!(chart_key("SOL", "2m").is_err());
    }
}
