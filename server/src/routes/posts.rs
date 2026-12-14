use axum::Json;
use axum::extract::{Query, State};
use chrono::{DateTime, Utc};
use serde::Deserialize;

use crate::error::AppResult;
use crate::routes::auth::Caller;
use crate::services::posts::{self, PostView};
use crate::state::AppState;

const DEFAULT_PAGE_SIZE: i64 = 20;

#[derive(Deserialize)]
pub struct PageQuery {
    limit: Option<i64>,
    before: Option<DateTime<Utc>>,
}

pub async fn list(
    State(state): State<AppState>,
    caller: Caller,
    Query(page): Query<PageQuery>,
) -> AppResult<Json<Vec<PostView>>> {
    let user = caller.registered()?;
    let limit = page.limit.unwrap_or(DEFAULT_PAGE_SIZE);
    Ok(Json(posts::list(&state, &user, limit, page.before).await?))
}
