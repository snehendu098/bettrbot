//! The user's followed wallets (a watch list; following never trades anything).

use axum::Json;
use axum::extract::{Path, State};
use serde::Deserialize;

use crate::error::{AppError, AppResult};
use crate::repo::follows;
use crate::routes::auth::Caller;
use crate::services::wallets::{self, FollowView};
use crate::state::AppState;

const MAX_FOLLOWS: i64 = 50;
const MAX_LABEL_CHARS: usize = 32;

/// `GET /follows`: followed wallets, newest first, with PnL and last trade time.
pub async fn list(State(state): State<AppState>, caller: Caller) -> AppResult<Json<Vec<FollowView>>> {
    let user = caller.registered()?;
    let follows = follows::list(&state.db, user.id).await?;
    Ok(Json(wallets::summaries(&state, follows).await))
}

#[derive(Deserialize)]
pub struct FollowInput {
    address: String,
    label: Option<String>,
}

/// `POST /follows {address, label?}`: follows (or relabels) a wallet.
pub async fn add(State(state): State<AppState>, caller: Caller, Json(input): Json<FollowInput>) -> AppResult<Json<()>> {
    let user = caller.registered()?;
    let address = input.address.trim();
    if !crate::services::rules::is_solana_address(address) {
        return Err(AppError::BadRequest("not a Solana address".into()));
    }
    let label = clean_label(input.label.as_deref())?;
    let already = follows::list(&state.db, user.id).await?.iter().any(|f| f.address == address);
    if !already && follows::count(&state.db, user.id).await? >= MAX_FOLLOWS {
        return Err(AppError::BadRequest(format!("you can follow up to {MAX_FOLLOWS} wallets")));
    }
    follows::upsert(&state.db, user.id, address, label.as_deref()).await?;
    Ok(Json(()))
}

/// `DELETE /follows/{address}`.
pub async fn remove(State(state): State<AppState>, caller: Caller, Path(address): Path<String>) -> AppResult<Json<()>> {
    let user = caller.registered()?;
    follows::remove(&state.db, user.id, &address).await?;
    Ok(Json(()))
}

/// Trimmed, empty → none, at most 32 printable characters.
fn clean_label(label: Option<&str>) -> AppResult<Option<String>> {
    let Some(label) = label.map(str::trim).filter(|l| !l.is_empty()) else {
        return Ok(None);
    };
    if label.chars().count() > MAX_LABEL_CHARS || label.chars().any(char::is_control) {
        return Err(AppError::BadRequest(format!("label must be at most {MAX_LABEL_CHARS} plain characters")));
    }
    Ok(Some(label.to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_are_trimmed_and_bounded() {
        assert_eq!(clean_label(Some("  whale  ")).unwrap().as_deref(), Some("whale"));
        assert_eq!(clean_label(Some("   ")).unwrap(), None);
        assert!(clean_label(Some(&"x".repeat(33))).is_err());
        assert!(clean_label(Some("a\nb")).is_err());
    }
}
