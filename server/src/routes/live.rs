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
use crate::services::swap;
use crate::services::token_details;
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

#[derive(Deserialize)]
pub struct SwapInput {
    from_mint: String,
    to_mint: String,
    amount: rust_decimal::Decimal,
}

/// Unsigned token ⇄ token swap for the user's own wallet; the web app signs and sends it.
pub async fn swap(
    State(state): State<AppState>,
    caller: Caller,
    Json(input): Json<SwapInput>,
) -> AppResult<Json<swap::SwapQuote>> {
    let (_, wallet) = account(&state, caller).await?;
    for mint in [&input.from_mint, &input.to_mint] {
        if !crate::services::rules::is_solana_address(mint) {
            return Err(AppError::BadRequest("mints must be Solana addresses".into()));
        }
    }
    Ok(Json(swap::build(&state, &wallet.address, &input.from_mint, &input.to_mint, input.amount).await?))
}

#[derive(Deserialize)]
pub struct DetailsQuery {
    range: Option<token_details::ChartRange>,
}

/// CoinGecko token page data. The mint lands in CoinGecko URLs, so it must be a real address.
pub async fn token_details(
    State(state): State<AppState>,
    caller: Caller,
    axum::extract::Path(mint): axum::extract::Path<String>,
    Query(query): Query<DetailsQuery>,
) -> AppResult<Json<token_details::TokenDetails>> {
    caller.registered()?;
    if !crate::services::rules::is_solana_address(&mint) {
        return Err(AppError::BadRequest("not a token address".into()));
    }
    let range = query.range.unwrap_or(token_details::ChartRange::Week);
    Ok(Json(token_details::load(&state, &mint, range).await?))
}

/// `GET /tokens/{mint}/safety`: CoinGecko's checks under the user's preset (same as /preview's).
pub async fn token_safety(
    State(state): State<AppState>,
    caller: Caller,
    axum::extract::Path(mint): axum::extract::Path<String>,
) -> AppResult<Json<crate::services::spot::safety::Checks>> {
    let user = caller.registered()?;
    if !crate::services::rules::is_solana_address(&mint) {
        return Err(AppError::BadRequest("not a token address".into()));
    }
    let token = crate::services::intent::TokenRef::Mint(mint);
    crate::services::spot::coingecko_checks(&state, user.id, &token)
        .await
        .map(Json)
        .ok_or(AppError::NotFound("token"))
}

fn solana_address(address: &str) -> AppResult<()> {
    crate::services::rules::is_solana_address(address)
        .then_some(())
        .ok_or_else(|| AppError::BadRequest("not a Solana address".into()))
}

/// `GET /wallets/{address}/trades`: any wallet's latest swaps, to follow and copy.
pub async fn wallet_trades(
    State(state): State<AppState>,
    caller: Caller,
    axum::extract::Path(address): axum::extract::Path<String>,
) -> AppResult<Json<Vec<crate::services::wallets::TradeView>>> {
    caller.registered()?;
    solana_address(&address)?;
    Ok(Json(crate::services::wallets::trades(&state, &address).await?))
}

/// `GET /wallets/{address}/pnl`: CoinGecko realized/unrealized PnL per token.
pub async fn wallet_pnl(
    State(state): State<AppState>,
    caller: Caller,
    axum::extract::Path(address): axum::extract::Path<String>,
) -> AppResult<Json<crate::clients::coingecko_onchain::WalletPnl>> {
    caller.registered()?;
    solana_address(&address)?;
    Ok(Json(crate::services::wallets::pnl(&state, &address).await?))
}

/// `GET /tokens/{mint}/top-traders`: the token's most profitable wallets (CoinGecko beta).
pub async fn top_traders(
    State(state): State<AppState>,
    caller: Caller,
    axum::extract::Path(mint): axum::extract::Path<String>,
) -> AppResult<Json<Vec<crate::clients::coingecko_onchain::TopTrader>>> {
    const TTL: std::time::Duration = std::time::Duration::from_secs(5 * 60);
    caller.registered()?;
    solana_address(&mint)?;
    let (cg, owned) = (state.coingecko.clone(), mint.clone());
    let traders = state
        .cache
        .get_or_fetch(&state.redis, &format!("top_traders:{mint}"), TTL, move || async move { cg.top_traders(&owned, 10).await })
        .await?;
    Ok(Json(traders))
}

async fn account(state: &AppState, caller: Caller) -> AppResult<(User, Wallet)> {
    let user = caller.registered()?;
    let wallet = wallets::find_by_user(&state.db, user.id)
        .await?
        .ok_or(AppError::NotFound("wallet"))?;
    Ok((user, wallet))
}

