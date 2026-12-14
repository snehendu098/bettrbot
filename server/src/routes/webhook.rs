use axum::Json;
use axum::body::Bytes;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::json;

use crate::clients::x::{Event, MENTION_EVENTS, SIGNATURE_HEADER};
use crate::error::AppResult;
use crate::services::posts;
use crate::state::AppState;

#[derive(Deserialize)]
pub struct CrcQuery {
    crc_token: String,
}

pub async fn crc(State(state): State<AppState>, Query(query): Query<CrcQuery>) -> Response {
    match state.x.crc_response(&query.crc_token) {
        Some(token) => Json(json!({ "response_token": token })).into_response(),
        None => StatusCode::BAD_REQUEST.into_response(),
    }
}

pub async fn event(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> AppResult<StatusCode> {
    let signature = headers
        .get(SIGNATURE_HEADER)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    if !state.x.verify_signature(&body, signature) {
        tracing::warn!("webhook rejected: invalid signature");
        return Ok(StatusCode::UNAUTHORIZED);
    }

    // Unparseable events still get 200, otherwise X keeps retrying them.
    let event: Event = match serde_json::from_slice(&body) {
        Ok(event) => event,
        Err(error) => {
            tracing::warn!(%error, "webhook: unrecognized event");
            return Ok(StatusCode::OK);
        }
    };
    if !MENTION_EVENTS.contains(&event.data.event_type.as_str()) {
        return Ok(StatusCode::OK);
    }
    if let Some(tweet) = event.data.payload {
        posts::record_mention(&state, tweet).await?;
    }
    Ok(StatusCode::OK)
}
