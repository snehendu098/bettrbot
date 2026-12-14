//! Real-time hints and the read endpoints behind the web app.

use std::convert::Infallible;
use std::time::Duration;

use axum::Json;
use axum::extract::{Query, State};
use axum::response::sse::{Event, KeepAlive, Sse};
use chrono::{DateTime, Utc};
use futures_util::Stream;
use futures_util::stream;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::broadcast::error::RecvError;

use crate::error::{AppError, AppResult};
use crate::repo::users::User;
use crate::repo::wallets::{self, Wallet};
use crate::routes::auth::Caller;
use crate::services::activity::{self, ActivityItem};
use crate::services::holdings::{self, Holdings};
use crate::services::portfolio::{self, Point, Range};
use crate::state::AppState;

const KEEP_ALIVE: Duration = Duration::from_secs(15);
const DEFAULT_ACTIVITY: i64 = 50;
const MAX_ACTIVITY: i64 = 100;

/// `GET /events`: SSE of `{"type": "posts"|"activity"|"holdings"|"positions"}` for this user.
pub async fn events(
    State(state): State<AppState>,
    caller: Caller,
) -> AppResult<Sse<impl Stream<Item = Result<Event, Infallible>>>> {
    let user_id = caller.registered()?.id;
    let receiver = state.ui_events.subscribe();
    let stopping = state.stopping.clone();
    let events = stream::unfold((receiver, stopping), move |(mut receiver, mut stopping)| async move {
        loop {
            if *stopping.borrow() {
                return None;
            }
            let received = tokio::select! {
                _ = stopping.changed() => continue,
                received = receiver.recv() => received,
            };
            let data = match received {
                Ok(event) if event.user_id == user_id => event.payload,
                Ok(_) => continue,
                // Hints were dropped: the client refetches everything on any reconnect.
                Err(RecvError::Lagged(_)) | Err(RecvError::Closed) => return None,
            };
            return Some((Ok(Event::default().data(data)), (receiver, stopping)));
        }
    });
    Ok(Sse::new(events).keep_alive(KeepAlive::new().interval(KEEP_ALIVE)))
}

pub async fn holdings(State(state): State<AppState>, caller: Caller) -> AppResult<Json<Holdings>> {
    let (user, wallet) = account(&state, caller).await?;
    Ok(Json(holdings::load(&state, &user, &wallet).await?))
}

#[derive(Deserialize)]
pub struct ActivityQuery {
    limit: Option<i64>,
    before: Option<DateTime<Utc>>,
}

pub async fn activity(
    State(state): State<AppState>,
    caller: Caller,
    Query(query): Query<ActivityQuery>,
) -> AppResult<Json<Vec<ActivityItem>>> {
    let (_, wallet) = account(&state, caller).await?;
    let limit = query.limit.unwrap_or(DEFAULT_ACTIVITY).clamp(1, MAX_ACTIVITY);
    let before = query.before.unwrap_or_else(Utc::now);
    Ok(Json(activity::list(&state, &wallet, before, limit).await?))
}

#[derive(Deserialize)]
pub struct PortfolioQuery {
    range: Range,
}

pub async fn portfolio(
    State(state): State<AppState>,
    caller: Caller,
    Query(query): Query<PortfolioQuery>,
) -> AppResult<Json<Vec<Point>>> {
    let user = caller.registered()?;
    Ok(Json(portfolio::series(&state, user.id, query.range).await?))
}

/// `GET /config/public` (no auth): flags the UI needs before login.
pub async fn public_config(State(state): State<AppState>) -> Json<Value> {
    Json(json!({ "dry_run": state.config.dry_run }))
}

async fn account(state: &AppState, caller: Caller) -> AppResult<(User, Wallet)> {
    let user = caller.registered()?;
    let wallet = wallets::find_by_user(&state.db, user.id)
        .await?
        .ok_or(AppError::NotFound("wallet"))?;
    Ok((user, wallet))
}
