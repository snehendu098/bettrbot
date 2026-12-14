use axum::Json;
use axum::extract::{Path, State};
use rust_decimal::Decimal;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::error::{AppError, AppResult};
use crate::routes::auth::Caller;
use crate::services::intent::PerpVenue;
use crate::services::perps::setup::{self, FundsDirection, SetupStep, VenueAccountView};
use crate::state::AppState;

#[derive(Deserialize)]
pub struct SetupInput {
    /// Optional USDC to deposit in the same transaction as the delegation.
    deposit_usdc: Option<Decimal>,
}

pub async fn setup(
    State(state): State<AppState>,
    caller: Caller,
    Path(venue): Path<PerpVenue>,
    Json(input): Json<SetupInput>,
) -> AppResult<Json<SetupStep>> {
    refuse_in_dry_run(&state)?;
    let user = caller.registered()?;
    Ok(Json(setup::next_step(&state, &user, venue, input.deposit_usdc).await?))
}

#[derive(Deserialize)]
pub struct RegisterInput {
    transaction: String,
}

pub async fn register(
    State(state): State<AppState>,
    caller: Caller,
    Json(input): Json<RegisterInput>,
) -> AppResult<Json<SetupStep>> {
    refuse_in_dry_run(&state)?;
    let user = caller.registered()?;
    Ok(Json(setup::register(&state, &user, &input.transaction).await?))
}

#[derive(Deserialize)]
pub struct ConfirmInput {
    signature: String,
}

pub async fn confirm(
    State(state): State<AppState>,
    caller: Caller,
    Json(input): Json<ConfirmInput>,
) -> AppResult<Json<SetupStep>> {
    let user = caller.registered()?;
    Ok(Json(setup::confirm(&state, &user, &input.signature).await?))
}

#[derive(Deserialize)]
pub struct FundsInput {
    usdc: Decimal,
}

/// `POST /perps/{venue}/{deposit|withdraw}`: an unsigned tx for the user's wallet.
pub async fn move_funds(
    State(state): State<AppState>,
    caller: Caller,
    Path((venue, direction)): Path<(PerpVenue, FundsDirection)>,
    Json(input): Json<FundsInput>,
) -> AppResult<Json<Value>> {
    refuse_in_dry_run(&state)?;
    let user = caller.registered()?;
    let transaction = setup::move_usdc(&state, &user, venue, direction, input.usdc).await?;
    Ok(Json(json!({ "transaction": transaction })))
}

pub async fn accounts(
    State(state): State<AppState>,
    caller: Caller,
) -> AppResult<Json<Vec<VenueAccountView>>> {
    Ok(Json(setup::accounts(&state, &caller.registered()?).await?))
}

/// Venue setup and USDC moves cost real funds once signed, so dry run refuses them.
fn refuse_in_dry_run(state: &AppState) -> AppResult<()> {
    if state.config.dry_run {
        return Err(AppError::Conflict("dry run is on: venue setup and USDC moves are disabled".into()));
    }
    Ok(())
}
