use axum::Json;
use axum::extract::{Query, State};
use serde::Deserialize;

use crate::error::{AppError, AppResult};
use crate::repo::wallets;
use crate::routes::auth::Caller;
use crate::services::predict::search::{self, MarketMatch};
use crate::services::predict::{self, PositionView, PredictError};
use crate::state::AppState;

#[derive(Deserialize)]
pub struct SearchInput {
    q: String,
}

/// Logged-in users only (the extension sends the web app's Privy token).
pub async fn search(
    State(state): State<AppState>,
    caller: Caller,
    Query(input): Query<SearchInput>,
) -> AppResult<Json<Vec<MarketMatch>>> {
    caller.registered()?;
    Ok(Json(search::search_markets(&state, &input.q).await?))
}

pub async fn positions(State(state): State<AppState>, caller: Caller) -> AppResult<Json<Vec<PositionView>>> {
    let user = caller.registered()?;
    let wallet = wallets::find_by_user(&state.db, user.id)
        .await?
        .ok_or(AppError::NotFound("wallet"))?;
    predict::positions(&state, &wallet).await.map(Json).map_err(|error| match error {
        PredictError::GeoBlocked => AppError::Conflict(error.to_string()),
        other => AppError::Internal(anyhow::anyhow!(other)),
    })
}

#[derive(Deserialize)]
pub struct CandlesInput {
    interval: String,
}

/// Bars per chart and how long a fetched chart is reused (prediction prices move slowly).
const PREDICT_BARS: i64 = 300;
const PREDICT_CANDLES_TTL: std::time::Duration = std::time::Duration::from_secs(60);

/// `GET /predict/{market_id}/candles?interval=5m|1h|1d`: Yes-price OHLC from Polymarket's
/// midpoint history (No = 1 − Yes), oldest first.
pub async fn candles(
    State(state): State<AppState>,
    caller: Caller,
    axum::extract::Path(market_id): axum::extract::Path<String>,
    Query(input): Query<CandlesInput>,
) -> AppResult<Json<Vec<desk_model::Candle>>> {
    use desk_model::Venue;
    caller.registered()?;
    let valid_id = !market_id.is_empty()
        && market_id.len() <= 128
        && market_id.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c));
    if !valid_id {
        return Err(AppError::BadRequest("bad market id".into()));
    }
    let step = crate::services::perps::candles::interval_secs(&input.interval)
        .ok_or_else(|| AppError::BadRequest("interval must be one of 1m, 5m, 1h, 1d".into()))?;
    let key = format!("predict:candles:{market_id}:{}", input.interval);
    let predict = state.predict.clone();
    let candles = state
        .cache
        .get_or_fetch(&state.redis, &key, PREDICT_CANDLES_TTL, move || async move {
            let to = chrono::Utc::now().timestamp();
            Ok(predict.candles(&market_id, &input.interval, to - PREDICT_BARS * step, to).await?)
        })
        .await?;
    Ok(Json(candles))
}
