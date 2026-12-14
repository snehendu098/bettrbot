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
