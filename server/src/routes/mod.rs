mod account;
mod auth;
mod extension;
mod health;
mod live;
mod market;
mod rpc;
mod trade;
mod follows;
mod orders;
mod perps;
mod posts;
mod webhook;

use axum::Router;
use axum::http::{HeaderValue, Method};
use axum::routing::{get, post};
use tower_http::cors::CorsLayer;
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer};
use tower_http::trace::TraceLayer;

use crate::state::AppState;

const MAX_BODY_BYTES: usize = 256 * 1024;

/// The web app, plus the browser extension when configured.
fn allowed_origins(config: &crate::config::Config) -> anyhow::Result<Vec<HeaderValue>> {
    std::iter::once(&config.client_url)
        .chain(config.extension_origin.as_ref())
        .map(|origin| Ok(origin.parse::<HeaderValue>()?))
        .collect()
}

pub fn router(state: AppState) -> anyhow::Result<Router> {
    let cors = CorsLayer::new()
        .allow_origin(allowed_origins(&state.config)?)
        .allow_methods([Method::GET, Method::POST, Method::PUT])
        // Origins stay locked down; any request header is fine (Solana RPC clients add their own).
        .allow_headers(tower_http::cors::AllowHeaders::mirror_request());

    Ok(Router::new()
        .route("/health", get(health::live))
        .route("/ready", get(health::ready))
        .route("/account", get(account::get))
        .route("/account/sync", post(account::sync))
        .route(
            "/account/trading-rules",
            get(account::get_rules).put(account::put_rules),
        )
        .route("/account/bot-signer", post(account::set_bot_signer))
        .route("/perps/accounts", get(perps::accounts))
        .route("/perps/phoenix/register", post(perps::register))
        .route("/perps/phoenix/confirm", post(perps::confirm))
        .route("/perps/{venue}/candles", get(market::candles))
        .route("/perps/{venue}/stream", get(market::stream))
        .route("/perps/{venue}/stats", get(market::stats))
        .route("/perps/{venue}/setup", post(perps::setup))
        .route("/perps/{venue}/{direction}", post(perps::move_funds))
        .route("/posts", get(posts::list))
        .route("/events", get(live::events))
        .route("/swap", post(live::swap))
        .route("/tokens/{mint}/details", get(live::token_details))
        .route("/tokens/{mint}/safety", get(live::token_safety))
        .route("/tokens/{mint}/top-traders", get(live::top_traders))
        .route("/wallets/{address}/trades", get(live::wallet_trades))
        .route("/wallets/{address}/pnl", get(live::wallet_pnl))
        .route("/follows", get(follows::list).post(follows::add))
        .route("/follows/{address}", axum::routing::delete(follows::remove))
        .route("/orders", get(orders::list))
        .route("/orders/{id}", axum::routing::delete(orders::cancel))
        .route("/dca/{id}", axum::routing::delete(orders::stop_dca))
        .route("/rpc", post(rpc::proxy))
        .route("/preview", post(extension::preview))
        .route("/trade", post(trade::trade))
        .route("/tokens/search", get(extension::search_tokens))
        .route("/perps/markets", get(extension::perp_markets))
        .route("/copy", get(extension::copyable))
        .route("/holdings", get(live::holdings))
        .route("/activity", get(live::activity))
        .route("/portfolio", get(live::portfolio))
        .route("/config/public", get(live::public_config))
        .route("/webhooks/x", get(webhook::crc).post(webhook::event))
        .layer(cors)
        .layer(RequestBodyLimitLayer::new(MAX_BODY_BYTES))
        .layer(PropagateRequestIdLayer::x_request_id())
        .layer(TraceLayer::new_for_http())
        .layer(SetRequestIdLayer::x_request_id(MakeRequestUuid))
        .with_state(state))
}
