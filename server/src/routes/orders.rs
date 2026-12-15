//! The user's waiting orders and DCA plans (placed from X), with cancel.

use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use serde::Serialize;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::repo::orders::{self, DcaPlan, PendingOrder};
use crate::routes::auth::Caller;
use crate::state::AppState;

#[derive(Serialize)]
pub struct OrdersView {
    orders: Vec<PendingOrder>,
    dca: Vec<DcaPlan>,
}

/// `GET /orders`.
pub async fn list(State(state): State<AppState>, caller: Caller) -> AppResult<Json<OrdersView>> {
    let user = caller.registered()?;
    let (orders, dca) =
        tokio::try_join!(orders::active_for_user(&state.db, user.id), orders::active_dca_for_user(&state.db, user.id))?;
    Ok(Json(OrdersView { orders, dca }))
}

/// `DELETE /orders/{id}`.
pub async fn cancel(State(state): State<AppState>, caller: Caller, Path(id): Path<Uuid>) -> AppResult<StatusCode> {
    let user = caller.registered()?;
    match orders::cancel_for_user(&state.db, user.id, None, Some(id)).await? {
        0 => Err(AppError::NotFound("waiting order")),
        _ => Ok(StatusCode::NO_CONTENT),
    }
}

/// `DELETE /dca/{id}`.
pub async fn stop_dca(State(state): State<AppState>, caller: Caller, Path(id): Path<Uuid>) -> AppResult<StatusCode> {
    let user = caller.registered()?;
    match orders::stop_dca(&state.db, user.id, None, Some(id)).await? {
        0 => Err(AppError::NotFound("DCA plan")),
        _ => Ok(StatusCode::NO_CONTENT),
    }
}
