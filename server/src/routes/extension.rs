//! Endpoints for the browser extension's composer co-pilot. None of them trade.

use axum::Json;
use futures_util::StreamExt;
use axum::extract::{Query, State};
use desk_model::Venue as _;
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::repo::posts;
use crate::routes::auth::Caller;
use crate::services::intent::{self, Intent};
use crate::services::preview::{self, Preview, Product};
use crate::state::AppState;

const MAX_TOKEN_RESULTS: usize = 8;
const MAX_COPY_IDS: usize = 20;
const MAX_PREVIEW_CHARS: usize = 280;

#[derive(Deserialize)]
pub struct PreviewInput {
    text: String,
}

pub async fn preview(
    State(state): State<AppState>,
    caller: Caller,
    Json(input): Json<PreviewInput>,
) -> AppResult<Json<Preview>> {
    let user = caller.registered()?;
    if input.text.chars().count() > MAX_PREVIEW_CHARS {
        return Err(AppError::BadRequest("command too long".into()));
    }
    Ok(Json(preview::preview(&state, user.id, &input.text).await))
}

#[derive(Deserialize)]
pub struct SearchInput {
    q: String,
}

#[derive(Serialize)]
pub struct TokenSuggestion {
    symbol: String,
    name: Option<String>,
    mint: String,
    image: Option<String>,
    liquidity_usd: f64,
    price_usd: Option<f64>,
    /// Price in SOL, for "0.1 SOL ≈ N tokens" estimates.
    price_sol: Option<f64>,
}

/// Spot autocomplete: CoinGecko symbol matches, deepest liquidity first.
pub async fn search_tokens(
    State(state): State<AppState>,
    caller: Caller,
    Query(input): Query<SearchInput>,
) -> AppResult<Json<Vec<TokenSuggestion>>> {
    caller.registered()?;
    let query: String = input.q.chars().filter(char::is_ascii_alphanumeric).take(20).collect();
    if query.is_empty() {
        return Ok(Json(vec![]));
    }
    let mut matches = state.coingecko.find_tokens_by_symbol(&query).await?;
    matches.truncate(MAX_TOKEN_RESULTS);
    let mints: Vec<String> = matches.iter().map(|m| m.mint.clone()).collect();
    let cg = &state.coingecko;
    let (metas, quotes, sol_usd) = tokio::join!(cg.token_meta(&mints), cg.token_quotes(&mints), cg.sol_price_usd());
    let metas = metas.unwrap_or_default();
    let quotes = quotes.unwrap_or_default();
    let sol_usd = sol_usd.ok().and_then(|p| rust_decimal::prelude::ToPrimitive::to_f64(&p)).filter(|p| *p > 0.0);
    Ok(Json(
        matches
            .into_iter()
            .map(|m| {
                let meta = metas.get(&m.mint);
                let price_usd = quotes.get(&m.mint).map(|q| q.price_usd);
                TokenSuggestion {
                    price_sol: price_usd.zip(sol_usd).map(|(usd, sol)| usd / sol),
                    price_usd,
                    name: meta.map(|x| x.name.clone()),
                    image: meta.and_then(|x| x.image.clone()),
                    liquidity_usd: rust_decimal::prelude::ToPrimitive::to_f64(&m.reserve_usd).unwrap_or_default(),
                    symbol: m.symbol,
                    mint: m.mint,
                }
            })
            .collect(),
    ))
}

#[derive(Serialize)]
pub struct PerpMarket {
    symbol: String,
    max_leverage: Option<u32>,
    price: Option<f64>,
    /// Smallest order in coins; margin × leverage / price must reach it.
    min_size: Option<f64>,
    /// CoinGecko logo; `None` when CoinGecko doesn't list the coin.
    image: Option<String>,
}

/// Perp autocomplete: Phoenix markets as users type them ("SOL", not "SOL-PERP").
/// ponytail: uncached; the extension fetches once per session.
pub async fn perp_markets(State(state): State<AppState>, caller: Caller) -> AppResult<Json<Vec<PerpMarket>>> {
    caller.registered()?;
    let phoenix = &state.venues.phoenix;
    let (markets, tickers) = tokio::join!(phoenix.markets(), phoenix.tickers());
    let markets = markets.map_err(anyhow::Error::from)?;
    let tickers = tickers.unwrap_or_default();
    // Logos are cached 7 days per coin, so only a cold cache costs CoinGecko calls (bounded).
    let rows = futures_util::stream::iter(markets)
        .map(|m| {
            let (state, price) = (&state, tickers.iter().find(|t| t.market_id == m.id).map(|t| t.last));
            async move {
                let symbol = coin_symbol(&m.symbol);
                let image = crate::services::perps::coin_image(state, &symbol).await;
                PerpMarket { price, symbol, max_leverage: m.max_leverage, min_size: m.min_size, image }
            }
        })
        .buffered(8)
        .collect()
        .await;
    Ok(Json(rows))
}

#[derive(Deserialize)]
pub struct CopyInput {
    /// Comma-separated reply tweet ids.
    ids: String,
}

#[derive(Serialize)]
pub struct Copyable {
    reply_tweet_id: String,
    /// Canonical command (re-rendered from the parsed intent, never raw tweet text).
    command: String,
    product: Product,
}

pub async fn copyable(
    State(state): State<AppState>,
    caller: Caller,
    Query(input): Query<CopyInput>,
) -> AppResult<Json<Vec<Copyable>>> {
    caller.registered()?;
    let ids: Vec<String> = input
        .ids
        .split(',')
        .filter(|id| !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()))
        .take(MAX_COPY_IDS)
        .map(str::to_owned)
        .collect();
    let rows = posts::copyable(&state.db, &ids).await?;
    Ok(Json(
        rows.into_iter()
            .filter_map(|(reply_tweet_id, text)| {
                let intent = intent::parse(&text).ok()?;
                let product = match intent {
                    Intent::Spot(_) => Product::Spot,
                    Intent::Perp(_) => Product::Perp,
                    _ => return None,
                };
                Some(Copyable { reply_tweet_id, command: intent::to_command(&intent), product })
            })
            .collect(),
    ))
}

fn coin_symbol(market_symbol: &str) -> String {
    market_symbol.split(['-', '/']).next().unwrap_or(market_symbol).to_ascii_uppercase()
}
