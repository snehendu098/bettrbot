//! Perps from a post: Coingecko-gated risk checks, then a market order through the user's
//! trade-only venue delegate. The $0.05 fee is charged in SOL only after a fill.

pub mod risk;
pub mod setup;
pub mod venues;

use desk_model::{OrderKind, OrderRequest, OrderSide, OrderStatus, Pubkey, Size};
use rust_decimal::Decimal;
use rust_decimal::prelude::{FromPrimitive, ToPrimitive};
use uuid::Uuid;

use crate::clients::coingecko::PerpTicker;
use crate::repo::perps::{self as repo, NewPerpOrder, OrderOutcome, PerpOrderAction, VenueAccountStatus};
use crate::repo::trades::{self, TradeStatus};
use crate::repo::wallets::Wallet;
use crate::services::fees;
use crate::services::intent::{PerpAction, PerpIntent, PerpSide, PerpVenue};
use crate::services::rules::sol_to_lamports;
use crate::services::spot::safety::{Preset, Verdict};
use crate::services::spot::{self, SpotError};
use crate::state::AppState;
use venues::{VenueError, VenueMarket};

const VOLATILITY_DAYS: u32 = 30;
const SLIPPAGE_BPS: u32 = 100;

#[derive(Debug, thiserror::Error)]
pub enum PerpError {
    #[error(transparent)]
    Account(#[from] SpotError),
    #[error("set up perps in the app first")]
    NoVenue,
    #[error("Coingecko doesn't list {0} perps on Pacifica or Phoenix")]
    UnknownSymbol(String),
    #[error("blocked")]
    Blocked { symbol: String, reasons: Vec<String> },
    #[error("order is below the venue minimum")]
    TooSmall,
    #[error("only ${0} margin available on {1}, deposit USDC in the app")]
    NoMargin(Decimal, &'static str),
    #[error("no open {0} position")]
    NoPosition(String),
    #[error("the order didn't fill")]
    NotFilled(String),
    #[error(transparent)]
    Venue(#[from] VenueError),
    #[error(transparent)]
    Internal(#[from] anyhow::Error),
}

impl From<sqlx::Error> for PerpError {
    fn from(error: sqlx::Error) -> Self {
        Self::Internal(error.into())
    }
}

/// An open, priced and risk-checked, nothing sent.
pub struct Quote {
    pub venue: PerpVenue,
    pub symbol: String,
    pub side: PerpSide,
    pub leverage: u32,
    pub margin_usd: Decimal,
    pub size: Decimal,
    pub venue_price: Decimal,
    pub coingecko_price: Decimal,
    pub funding_rate: Option<f64>,
    pub daily_volatility: Option<f64>,
    pub verdict: Verdict,
}

pub struct Receipt {
    pub venue: PerpVenue,
    pub symbol: String,
    pub action: PerpAction,
    pub side: PerpSide,
    pub size: Decimal,
    pub fill_price: Option<Decimal>,
    pub quote: Option<Quote>,
    pub signature: Option<String>,
}

pub struct PerpRequest {
    pub user_id: Uuid,
    pub post_id: Option<Uuid>,
    pub intent: PerpIntent,
    /// Run every check, then stop before signing (previews). `DRY_RUN` forces it too.
    pub dry_run: bool,
}

/// Coingecko's view of a coin's perps: venue tickers, fair price and daily volatility.
struct CoinMarket {
    tickers: Vec<PerpTicker>,
    price: Decimal,
    daily_volatility: Option<f64>,
}

/// Prices an open on each candidate venue and keeps the best price for the side.
pub async fn quote(
    state: &AppState,
    intent: &PerpIntent,
    candidates: &[PerpVenue],
    preset: Preset,
) -> Result<Quote, PerpError> {
    let PerpAction::Open { side, margin_usd, leverage } = intent.action else {
        return Err(PerpError::Internal(anyhow::anyhow!("quote is for opens")));
    };
    let coin = load_coin(state, &intent.symbol).await?;
    let mut best: Option<(PerpVenue, VenueMarket)> = None;
    let mut last_error = None;
    for venue in candidates {
        match state.venues.market(*venue, &intent.symbol).await {
            Ok(market) if is_better(side, &market, best.as_ref()) => best = Some((*venue, market)),
            Ok(_) => {}
            Err(error) => last_error = Some(error),
        }
    }
    let Some((venue, market)) = best else {
        return Err(last_error.map_or(PerpError::NoVenue, PerpError::Venue));
    };

    let exposure = risk::Exposure {
        symbol: intent.symbol.clone(),
        leverage,
        venue_max_leverage: market.max_leverage,
        daily_volatility: coin.daily_volatility,
        venue_price: market.price,
        coingecko_price: coin.price,
    };
    let size = (margin_usd * Decimal::from(leverage) / market.price).round_dp(8);
    if market.min_size.is_some_and(|min| size < min) {
        return Err(PerpError::TooSmall);
    }
    let funding_rate = coin
        .tickers
        .iter()
        .find(|t| t.exchange_id == venue.coingecko_id())
        .and_then(|t| t.funding_rate);
    Ok(Quote {
        venue,
        symbol: intent.symbol.clone(),
        side,
        leverage,
        margin_usd,
        size,
        venue_price: market.price,
        coingecko_price: coin.price,
        funding_rate,
        daily_volatility: coin.daily_volatility,
        verdict: risk::evaluate(&exposure, preset),
    })
}

fn is_better(side: PerpSide, market: &VenueMarket, best: Option<&(PerpVenue, VenueMarket)>) -> bool {
    best.is_none_or(|(_, b)| match side {
        PerpSide::Long => market.price < b.price,
        PerpSide::Short => market.price > b.price,
    })
}

async fn load_coin(state: &AppState, symbol: &str) -> Result<CoinMarket, PerpError> {
    let exchanges = PerpVenue::ALL.map(PerpVenue::coingecko_id);
    let tickers: Vec<PerpTicker> = state
        .coingecko
        .perp_tickers(&exchanges)
        .await?
        .into_iter()
        .filter(|t| t.index_id.as_deref().is_some_and(|id| id.eq_ignore_ascii_case(symbol)))
        .collect();
    let coin_id = tickers
        .iter()
        .find_map(|t| t.coin_id.clone())
        .ok_or_else(|| PerpError::UnknownSymbol(symbol.to_owned()))?;
    let (price, closes) = tokio::try_join!(
        state.coingecko.coin_price_usd(&coin_id),
        state.coingecko.daily_closes(&coin_id, VOLATILITY_DAYS),
    )?;
    Ok(CoinMarket { tickers, price, daily_volatility: risk::daily_volatility(&closes) })
}

/// Runs a perp command for a user: checks, order, fee, record.
pub async fn execute(state: &AppState, request: &PerpRequest) -> Result<Receipt, PerpError> {
    let (rules, wallet) = spot::load_account(state, request.user_id).await?;
    if let Some(post_id) = request.post_id
        && trades::exists_for_post(&state.db, post_id).await?
    {
        return Err(SpotError::AlreadyTraded.into());
    }
    let venues = active_venues(state, request).await?;
    let owner = Pubkey::from_base58(&wallet.address).map_err(VenueError::from)?;
    let sol_usd = state.coingecko.sol_price_usd().await?;

    let (order, quote) = match request.intent.action {
        PerpAction::Open { margin_usd, .. } => {
            let quote = quote(state, &request.intent, &venues, rules.preset).await?;
            if !quote.verdict.is_allowed {
                return Err(PerpError::Blocked { symbol: quote.symbol, reasons: quote.verdict.reasons });
            }
            let sol_lamports = sol_to_lamports(margin_usd / sol_usd).ok_or(SpotError::BadAmount)?;
            spot::check_limits(state, request.user_id, &rules, sol_lamports).await?;
            ensure_margin(state, quote.venue, &owner, margin_usd).await?;
            (planned_open(&quote, sol_lamports), Some(quote))
        }
        PerpAction::Close => (planned_close(state, &request.intent.symbol, &venues, &owner).await?, None),
    };
    send(state, request, &wallet, &owner, order, quote, sol_usd).await
}

async fn active_venues(state: &AppState, request: &PerpRequest) -> Result<Vec<PerpVenue>, PerpError> {
    let venues: Vec<PerpVenue> = repo::accounts(&state.db, request.user_id)
        .await?
        .into_iter()
        .filter(|a| a.status == VenueAccountStatus::Active)
        .map(|a| a.venue)
        .filter(|v| request.intent.venue.is_none_or(|forced| forced == *v))
        .collect();
    if venues.is_empty() {
        return Err(PerpError::NoVenue);
    }
    Ok(venues)
}

async fn ensure_margin(
    state: &AppState,
    venue: PerpVenue,
    owner: &Pubkey,
    margin_usd: Decimal,
) -> Result<(), PerpError> {
    let account = state.venues.account(venue, owner).await?;
    let available = account.available_usd.and_then(Decimal::from_f64).unwrap_or_default();
    if available < margin_usd {
        return Err(PerpError::NoMargin(available.round_dp(2), venue.name()));
    }
    Ok(())
}

/// What will be sent, before it is sent.
struct PlannedOrder {
    venue: PerpVenue,
    symbol: String,
    action: PerpOrderAction,
    side: PerpSide,
    size: Decimal,
    leverage: u32,
    margin_usd: Decimal,
    mark_price: Decimal,
    sol_lamports: u64,
}

impl PlannedOrder {
    fn preview(&self) -> String {
        let side = match self.side {
            PerpSide::Long => "long",
            PerpSide::Short => "short",
        };
        let (size, venue) = (self.size.round_dp(4).normalize(), self.venue.name());
        match self.action {
            PerpOrderAction::Open => format!(
                "would open {size} ${} {side} on {venue}, {}x on ${} margin",
                self.symbol,
                self.leverage,
                self.margin_usd.normalize()
            ),
            PerpOrderAction::Close => format!("would close {size} ${} {side} on {venue}", self.symbol),
        }
    }
}

fn planned_open(quote: &Quote, sol_lamports: u64) -> PlannedOrder {
    PlannedOrder {
        venue: quote.venue,
        symbol: quote.symbol.clone(),
        action: PerpOrderAction::Open,
        side: quote.side,
        size: quote.size,
        leverage: quote.leverage,
        margin_usd: quote.margin_usd,
        mark_price: quote.venue_price,
        sol_lamports,
    }
}

/// Closes the first open position found on the user's venues. Closing never counts against
/// the SOL limits.
async fn planned_close(
    state: &AppState,
    symbol: &str,
    venues: &[PerpVenue],
    owner: &Pubkey,
) -> Result<PlannedOrder, PerpError> {
    for venue in venues {
        let Some(position) = state.venues.position(*venue, owner, symbol).await? else {
            continue;
        };
        let side = match position.side {
            desk_model::Side::Short => PerpSide::Short,
            _ => PerpSide::Long,
        };
        return Ok(PlannedOrder {
            venue: *venue,
            symbol: symbol.to_owned(),
            action: PerpOrderAction::Close,
            side,
            size: Decimal::from_f64(position.size).unwrap_or_default(),
            leverage: 1,
            margin_usd: Decimal::from_f64(position.margin).unwrap_or_default().round_dp(6),
            mark_price: Decimal::from_f64(position.mark).unwrap_or_default(),
            sol_lamports: 0,
        });
    }
    Err(PerpError::NoPosition(symbol.to_owned()))
}

fn order_request(order: &PlannedOrder, client_id: Uuid) -> OrderRequest {
    let is_close = order.action == PerpOrderAction::Close;
    let buys = (order.side == PerpSide::Long) != is_close;
    OrderRequest {
        client_id: client_id.to_string(),
        symbol: order.symbol.clone(),
        side: if buys { OrderSide::Buy } else { OrderSide::Sell },
        outcome: None,
        kind: OrderKind::Market { slippage_bps: Some(SLIPPAGE_BPS) },
        size: Size::Base(order.size),
        reduce_only: is_close,
        leverage: None,
        take_profit: None,
        stop_loss: None,
    }
}

async fn send(
    state: &AppState,
    request: &PerpRequest,
    wallet: &Wallet,
    owner: &Pubkey,
    order: PlannedOrder,
    quote: Option<Quote>,
    sol_usd: Decimal,
) -> Result<Receipt, PerpError> {
    if request.dry_run || state.config.dry_run {
        return Err(SpotError::DryRun(order.preview()).into());
    }
    let account = repo::account(&state.db, request.user_id, order.venue)
        .await?
        .ok_or(PerpError::NoVenue)?;
    let delegate = state.venues.vault.open(&account.delegate_secret)?;
    let fee_lamports = fees::fee_lamports(sol_usd);
    let order_id = repo::insert_order(
        &state.db,
        &NewPerpOrder {
            user_id: request.user_id,
            post_id: request.post_id,
            venue: order.venue,
            symbol: &order.symbol,
            action: order.action,
            side: order.side,
            size: order.size,
            leverage: order.leverage,
            margin_usd: order.margin_usd,
            mark_price: order.mark_price,
            sol_lamports: order.sol_lamports,
            fee_lamports,
        },
    )
    .await?;

    let placed = state
        .venues
        .place(order.venue, &order_request(&order, order_id), owner, &delegate)
        .await;
    let result = match placed {
        Ok(result) if matches!(result.status, OrderStatus::Filled | OrderStatus::PartiallyFilled) => result,
        Ok(result) => {
            let reason = result.message.unwrap_or_else(|| format!("{:?}", result.status));
            fail(state, order_id, result.tx_signature.as_deref(), &reason).await?;
            return Err(PerpError::NotFilled(reason));
        }
        Err(error) => {
            fail(state, order_id, None, &error.to_string()).await?;
            return Err(error.into());
        }
    };

    // A filled order whose fee couldn't be charged is recorded as failed (the fill is kept).
    let fee = fees::charge(state, wallet, fee_lamports).await;
    if let Err(error) = &fee {
        tracing::warn!(%order_id, "perp fee charge failed: {error:#}");
    }
    let fee_error = fee.as_ref().err().map(|e| format!("fee charge failed: {e:#}"));
    let fill_price = result.avg_price.and_then(Decimal::from_f64);
    repo::finish_order(
        &state.db,
        order_id,
        &OrderOutcome {
            status: if fee.is_ok() { TradeStatus::Confirmed } else { TradeStatus::Failed },
            fill_price,
            venue_ref: result.tx_signature.as_deref(),
            fee_signature: fee.as_ref().ok().map(String::as_str),
            error: fee_error.as_deref(),
        },
    )
    .await?;
    Ok(Receipt {
        venue: order.venue,
        symbol: order.symbol,
        action: request.intent.action,
        side: order.side,
        size: Decimal::from_f64(result.filled_size).unwrap_or(order.size),
        fill_price,
        quote,
        signature: result.tx_signature,
    })
}

async fn fail(state: &AppState, order_id: Uuid, venue_ref: Option<&str>, reason: &str) -> Result<(), PerpError> {
    let outcome = OrderOutcome {
        status: TradeStatus::Failed,
        fill_price: None,
        venue_ref,
        fee_signature: None,
        error: Some(reason),
    };
    Ok(repo::finish_order(&state.db, order_id, &outcome).await?)
}

/// Liquidation price ignoring maintenance margin and fees (see `risk::liquidation_distance`).
pub fn rough_liquidation_price(side: PerpSide, price: Decimal, leverage: u32) -> Option<Decimal> {
    let distance = Decimal::from_f64(risk::liquidation_distance(leverage))?;
    let factor = match side {
        PerpSide::Long => Decimal::ONE - distance,
        PerpSide::Short => Decimal::ONE + distance,
    };
    Some((price * factor).round_dp(4)).filter(|p| p.to_f64().is_some_and(|p| p > 0.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn planned(side: PerpSide, action: PerpOrderAction) -> PlannedOrder {
        PlannedOrder {
            venue: PerpVenue::Phoenix,
            symbol: "SOL".into(),
            action,
            side,
            size: Decimal::ONE,
            leverage: 2,
            margin_usd: Decimal::TEN,
            mark_price: Decimal::from(57),
            sol_lamports: 0,
        }
    }

    #[test]
    fn open_follows_side_and_close_reverses_it() {
        let id = Uuid::nil();
        let long_open = order_request(&planned(PerpSide::Long, PerpOrderAction::Open), id);
        assert_eq!((long_open.side, long_open.reduce_only), (OrderSide::Buy, false));
        let long_close = order_request(&planned(PerpSide::Long, PerpOrderAction::Close), id);
        assert_eq!((long_close.side, long_close.reduce_only), (OrderSide::Sell, true));
        let short_close = order_request(&planned(PerpSide::Short, PerpOrderAction::Close), id);
        assert_eq!(short_close.side, OrderSide::Buy);
    }

    #[test]
    fn rough_liquidation_moves_against_the_position() {
        let price = Decimal::from(100);
        assert_eq!(rough_liquidation_price(PerpSide::Long, price, 4), Some(Decimal::from(75)));
        assert_eq!(rough_liquidation_price(PerpSide::Short, price, 4), Some(Decimal::from(125)));
        assert_eq!(rough_liquidation_price(PerpSide::Long, price, 1), None);
    }
}
