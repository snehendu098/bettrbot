use axum::Json;
use axum::extract::State;
use serde::Deserialize;

use crate::error::AppResult;
use crate::routes::auth::Caller;
use crate::services::account::{self, Account};
use crate::services::rules::{self, RulesInput, RulesView};
use crate::state::AppState;

pub async fn sync(State(state): State<AppState>, caller: Caller) -> AppResult<Json<Account>> {
    Ok(Json(account::sync(&state, &caller.privy_did).await?))
}

pub async fn get(State(state): State<AppState>, caller: Caller) -> AppResult<Json<Account>> {
    Ok(Json(account::get(&state, &caller.registered()?).await?))
}

pub async fn get_rules(
    State(state): State<AppState>,
    caller: Caller,
) -> AppResult<Json<RulesView>> {
    Ok(Json(rules::get(&state, &caller.registered()?).await?))
}

pub async fn put_rules(
    State(state): State<AppState>,
    caller: Caller,
    Json(input): Json<RulesInput>,
) -> AppResult<Json<RulesView>> {
    Ok(Json(
        rules::update(&state, &caller.registered()?, input).await?,
    ))
}

#[derive(Deserialize)]
pub struct BotSignerInput {
    enabled: bool,
}

pub async fn set_bot_signer(
    State(state): State<AppState>,
    caller: Caller,
    Json(input): Json<BotSignerInput>,
) -> AppResult<Json<Account>> {
    let user = caller.registered()?;
    let account = if input.enabled {
        account::enable_bot_signer(&state, &user).await?
    } else {
        account::disable_bot_signer(&state, &user).await?
    };
    Ok(Json(account))
}
