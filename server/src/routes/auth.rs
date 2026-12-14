use axum::extract::FromRequestParts;
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;

use crate::error::AppError;
use crate::repo::users::{self, User};
use crate::state::AppState;

/// Privy-authenticated caller. `privy_did` is always set; `user` is `None` until `/account/sync`.
pub struct Caller {
    pub privy_did: String,
    pub user: Option<User>,
}

impl Caller {
    pub fn registered(self) -> Result<User, AppError> {
        self.user
            .ok_or(AppError::NotFound("account (call /account/sync first)"))
    }
}

impl FromRequestParts<AppState> for Caller {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let token = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .ok_or(AppError::Unauthorized)?;
        let privy_did = state
            .privy
            .verify_access_token(token)
            .ok_or(AppError::Unauthorized)?;
        let user = users::find_by_privy_did(&state.db, &privy_did).await?;
        Ok(Self { privy_did, user })
    }
}
