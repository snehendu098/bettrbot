//! Perps from a post or the app: Coingecko-gated risk checks, then an order through the user's
//! trade-only venue delegate. Opens and closes cost the $0.05 SOL fee once the order is placed
//! (filled, or resting for a limit); cancels and TP/SL changes are free.

pub mod candles;
pub mod feed;
pub mod risk;
pub mod setup;
pub mod venues;

use desk_model::{
    OrderKind, OrderRequest, OrderResult, OrderSide, OrderStatus, Position, Pubkey, Signer, Size, TimeInForce, TpSl,
};
use crate::services::keys::KeySigner;
use rust_decimal::Decimal;
use rust_decimal::prelude::{FromPrimitive, ToPrimitive};
use uuid::Uuid;

use crate::clients::coingecko::PerpTicker;
use crate::repo::perps::{self as repo, NewPerpOrder, OrderOutcome, PerpOrderAction, VenueAccountStatus};
use crate::repo::trades::{self, TradeStatus};
use crate::repo::wallets::Wallet;
use crate::services::fees;
use crate::services::intent::{ExitPrice, Exits, PerpAction, PerpIntent, PerpSide, PerpVenue};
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
    #[error("no open {0} orders")]
    NoOrders(String),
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
    /// A limit order that rests on the book instead of filling.
    pub resting: bool,
    pub quote: Option<Quote>,
    pub signature: Option<String>,
}

#[derive(Clone)]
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
    let PerpAction::Open { side, margin_usd, leverage, limit, .. } = intent.action else {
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
    let entry_price = limit.unwrap_or(market.price);
    let size = (margin_usd * Decimal::from(leverage) / entry_price).round_dp(8);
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
    let tickers = coin_tickers(state, symbol).await?;
    let coin_id = coin_id(&tickers).ok_or_else(|| PerpError::UnknownSymbol(symbol.to_owned()))?;
    let (price, closes) = tokio::try_join!(
        state.coingecko.coin_price_usd(&coin_id),
        state.coingecko.daily_closes(&coin_id, VOLATILITY_DAYS),
    )?;
    Ok(CoinMarket { tickers, price, daily_volatility: risk::daily_volatility(&closes) })
}

/// Runs a perp command for a user: checks, order, fee, record.
pub async fn execute(state: &AppState, request: &PerpRequest) -> Result<Receipt, PerpError> {
    // Percent exits become prices once the entry is known, so the order and reply carry prices.
    let mut request = request.clone();
    let request = &mut request;
    let (rules, wallet) = spot::load_account(state, request.user_id).await?;
    if let Some(post_id) = request.post_id
        && trades::exists_for_post(&state.db, post_id).await?
    {
        return Err(SpotError::AlreadyTraded.into());
    }
    let venues = active_venues(state, request).await?;
    let owner = Pubkey::from_base58(&wallet.address).map_err(VenueError::from)?;
    let symbol = &request.intent.symbol;

    let (order, quote) = match request.intent.action {
        PerpAction::Open { side, margin_usd, leverage, limit, exits, trail_pct } => {
            let quote = quote(state, &request.intent, &venues, rules.preset).await?;
            let exits = exits.resolve(limit.unwrap_or(quote.venue_price), side);
            request.intent.action = PerpAction::Open { side, margin_usd, leverage, limit, exits, trail_pct };
            if !quote.verdict.is_allowed {
                return Err(PerpError::Blocked { symbol: quote.symbol, reasons: quote.verdict.reasons });
            }
            let sol_usd = state.coingecko.sol_price_usd().await?;
            let sol_lamports = sol_to_lamports(margin_usd / sol_usd).ok_or(SpotError::BadAmount)?;
            spot::check_limits(state, request.user_id, &rules, sol_lamports).await?;
            ensure_margin(state, quote.venue, &owner, margin_usd).await?;
            (planned_open(&quote, sol_lamports, limit, exits), Some(quote))
        }
        PerpAction::Close { percent } => (planned_close(state, symbol, &venues, &owner, percent).await?, None),
        PerpAction::Cancel => return cancel(state, request, &venues, owner).await,
        PerpAction::SetExits(exits) => return set_exits(state, request, &venues, owner, exits).await,
    };
    send(state, request, &wallet, &owner, order, quote).await
}

/// Cancels the resting orders on the first venue that has any. Free.
async fn cancel(
    state: &AppState,
    request: &PerpRequest,
    venues: &[PerpVenue],
    owner: Pubkey,
) -> Result<Receipt, PerpError> {
    let symbol = &request.intent.symbol;
    for venue in venues {
        let account = state.venues.account(*venue, &owner).await?;
        let resting: Vec<_> = account
            .open_orders
            .iter()
            .filter(|o| o.symbol == *symbol && !o.order_type.is_trigger())
            .collect();
        let Some(first) = resting.first() else { continue };
        let side = if first.side == OrderSide::Buy { PerpSide::Long } else { PerpSide::Short };
        let size: f64 = resting.iter().map(|o| o.size).sum();
        if request.dry_run || state.config.dry_run {
            let preview = format!("would cancel {} ${symbol} order(s) on {}", resting.len(), venue.name());
            return Err(SpotError::DryRun(preview).into());
        }
        let delegate = open_delegate(state, request.user_id, *venue).await?;
        let phoenix = state.venues.live(*venue)?;
        phoenix
            .cancel_all_delegated(Some(symbol), &state.venues.delegation(owner, &delegate))
            .await
            .map_err(VenueError::from)?;
        return Ok(management_receipt(*venue, request, side, Decimal::from_f64(size).unwrap_or_default()));
    }
    Err(PerpError::NoOrders(symbol.clone()))
}

/// Sets TP/SL on the open position. Free.
async fn set_exits(
    state: &AppState,
    request: &mut PerpRequest,
    venues: &[PerpVenue],
    owner: Pubkey,
    exits: Exits,
) -> Result<Receipt, PerpError> {
    let symbol = &request.intent.symbol;
    let (venue, position) = open_position(state, symbol, venues, &owner).await?;
    let side = perp_side(position.side);
    let exits = exits.resolve(Decimal::from_f64(position.entry).unwrap_or_default(), side);
    request.intent.action = PerpAction::SetExits(exits);
    if request.dry_run || state.config.dry_run {
        let preview = format!("would set{} on the ${symbol} position on {}", exits_text(exits), venue.name());
        return Err(SpotError::DryRun(preview).into());
    }
    let delegate = open_delegate(state, request.user_id, venue).await?;
    let (tp, sl) = (trigger(exits.take_profit), trigger(exits.stop_loss));
    state
        .venues
        .live(venue)?
        .set_tpsl_delegated(symbol, position.side, tp.as_ref(), sl.as_ref(), &state.venues.delegation(owner, &delegate))
        .await
        .map_err(VenueError::from)?;
    Ok(management_receipt(venue, request, side, Decimal::from_f64(position.size).unwrap_or_default()))
}

fn management_receipt(venue: PerpVenue, request: &PerpRequest, side: PerpSide, size: Decimal) -> Receipt {
    Receipt {
        venue,
        symbol: request.intent.symbol.clone(),
        action: request.intent.action,
        side,
        size,
        fill_price: None,
        resting: false,
        quote: None,
        signature: None,
    }
}

/// " TP $60, SL $52" for the reply.
pub fn exits_text(exits: Exits) -> String {
    let text = |label: &str, sign: &str, exit: ExitPrice| match exit {
        ExitPrice::At(price) => format!(" {label} ${}", price.normalize()),
        ExitPrice::Pct(pct) => format!(" {label} {sign}{}%", pct.normalize()),
    };
    let tp = exits.take_profit.map(|e| text("TP", "+", e));
    let sl = exits.stop_loss.map(|e| text("SL", "-", e));
    [tp, sl].into_iter().flatten().collect::<Vec<_>>().join(",")
}

fn trigger(price: Option<ExitPrice>) -> Option<TpSl> {
    price.and_then(ExitPrice::at).map(|trigger_price| TpSl { trigger_price, limit_price: None })
}

async fn open_delegate(state: &AppState, user_id: Uuid, venue: PerpVenue) -> Result<KeySigner, PerpError> {
    let account = repo::account(&state.db, user_id, venue).await?.ok_or(PerpError::NoVenue)?;
    Ok(state.venues.vault.open(&account.delegate_secret)?)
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
    /// Resting limit price; `None` is a market order.
    limit: Option<Decimal>,
    exits: Exits,
}

impl PlannedOrder {
    fn preview(&self) -> String {
        let side = side_name(self.side);
        let (size, venue, symbol) = (self.size.round_dp(4).normalize(), self.venue.name(), &self.symbol);
        let exits = exits_text(self.exits);
        let exits = if exits.is_empty() { exits } else { format!(" with{exits}") };
        match (self.action, self.limit) {
            (PerpOrderAction::Open, Some(price)) => format!(
                "would place a limit {side} for {size} ${symbol} at ${} on {venue}, {}x on ${} margin{exits}",
                price.normalize(),
                self.leverage,
                self.margin_usd.normalize()
            ),
            (PerpOrderAction::Open, None) => format!(
                "would open {size} ${symbol} {side} on {venue}, {}x on ${} margin{exits}",
                self.leverage,
                self.margin_usd.normalize()
            ),
            (PerpOrderAction::Close, _) => format!("would close {size} ${symbol} {side} on {venue}"),
        }
    }

    fn request(&self, client_id: Uuid) -> OrderRequest {
        let is_close = self.action == PerpOrderAction::Close;
        let buys = (self.side == PerpSide::Long) != is_close;
        let kind = match self.limit {
            Some(price) => OrderKind::Limit { price, tif: TimeInForce::Gtc },
            None => OrderKind::Market { slippage_bps: Some(SLIPPAGE_BPS) },
        };
        OrderRequest {
            client_id: client_id.to_string(),
            symbol: self.symbol.clone(),
            side: if buys { OrderSide::Buy } else { OrderSide::Sell },
            outcome: None,
            kind,
            size: Size::Base(self.size),
            reduce_only: is_close,
            leverage: None,
            take_profit: trigger(self.exits.take_profit),
            stop_loss: trigger(self.exits.stop_loss),
        }
    }
}

fn side_name(side: PerpSide) -> &'static str {
    match side {
        PerpSide::Long => "long",
        PerpSide::Short => "short",
    }
}

fn perp_side(side: desk_model::Side) -> PerpSide {
    match side {
        desk_model::Side::Short => PerpSide::Short,
        _ => PerpSide::Long,
    }
}

fn planned_open(quote: &Quote, sol_lamports: u64, limit: Option<Decimal>, exits: Exits) -> PlannedOrder {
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
        limit,
        exits,
    }
}

/// The first open position on the user's venues.
async fn open_position(
    state: &AppState,
    symbol: &str,
    venues: &[PerpVenue],
    owner: &Pubkey,
) -> Result<(PerpVenue, Position), PerpError> {
    for venue in venues {
        if let Some(position) = state.venues.position(*venue, owner, symbol).await? {
            return Ok((*venue, position));
        }
    }
    Err(PerpError::NoPosition(symbol.to_owned()))
}

/// Reduce-only market close of `percent` of the first open position found. Closing never
/// counts against the SOL limits.
async fn planned_close(
    state: &AppState,
    symbol: &str,
    venues: &[PerpVenue],
    owner: &Pubkey,
    percent: Decimal,
) -> Result<PlannedOrder, PerpError> {
    let (venue, position) = open_position(state, symbol, venues, owner).await?;
    let held = Decimal::from_f64(position.size).unwrap_or_default();
    Ok(PlannedOrder {
        venue,
        symbol: symbol.to_owned(),
        action: PerpOrderAction::Close,
        side: perp_side(position.side),
        size: close_size(held, percent),
        leverage: 1,
        margin_usd: (Decimal::from_f64(position.margin).unwrap_or_default() * percent / Decimal::ONE_HUNDRED)
            .round_dp(6),
        mark_price: Decimal::from_f64(position.mark).unwrap_or_default(),
        sol_lamports: 0,
        limit: None,
        exits: Exits::default(),
    })
}

/// `percent` of `held`; 100% is exactly `held` so a full close leaves no dust.
fn close_size(held: Decimal, percent: Decimal) -> Decimal {
    if percent >= Decimal::ONE_HUNDRED {
        return held;
    }
    (held * percent / Decimal::ONE_HUNDRED).round_dp(8)
}

async fn send(
    state: &AppState,
    request: &PerpRequest,
    wallet: &Wallet,
    owner: &Pubkey,
    order: PlannedOrder,
    quote: Option<Quote>,
) -> Result<Receipt, PerpError> {
    let delegate = open_delegate(state, request.user_id, order.venue).await?;
    if request.dry_run || state.config.dry_run {
        simulate(state, &order, *owner, &delegate).await?;
        return Err(SpotError::DryRun(order.preview()).into());
    }
    let sol_usd = state.coingecko.sol_price_usd().await?;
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

    let placed = place(state, &order, order_id, *owner, &delegate).await;
    let result = match placed {
        Ok(result) if is_placed(&result, order.limit.is_some()) => result,
        Ok(result) => {
            let reason = result.message.unwrap_or_else(|| format!("{:?}", result.status));
            fail(state, order_id, result.tx_signature.as_deref(), &reason).await?;
            return Err(PerpError::NotFilled(reason));
        }
        Err(error) => {
            fail(state, order_id, None, &error.to_string()).await?;
            return Err(error);
        }
    };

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
            // Landed onchain = confirmed; an uncharged fee is only noted in `error`.
            status: TradeStatus::Confirmed,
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
        size: Decimal::from_f64(result.filled_size).filter(|s| !s.is_zero()).unwrap_or(order.size),
        fill_price,
        resting: result.status == OrderStatus::Open,
        quote,
        signature: result.tx_signature,
    })
}

/// Market orders must fill; a limit order may also rest on the book.
fn is_placed(result: &OrderResult, is_limit: bool) -> bool {
    match result.status {
        OrderStatus::Filled | OrderStatus::PartiallyFilled => true,
        OrderStatus::Open => is_limit,
        _ => false,
    }
}

/// Dry runs simulate the exact tx the delegate would send, so a preview that says OK lands.
async fn simulate(state: &AppState, order: &PlannedOrder, owner: Pubkey, delegate: &KeySigner) -> Result<(), PerpError> {
    let payer = Pubkey::from_base58(&state.venues.relayer.address()).map_err(VenueError::from)?;
    state
        .venues
        .live(order.venue)?
        .simulate_delegated(&order.request(Uuid::new_v4()), &owner, &delegate.pubkey(), &payer)
        .await
        .map_err(VenueError::from)?;
    Ok(())
}

async fn place(
    state: &AppState,
    order: &PlannedOrder,
    order_id: Uuid,
    owner: Pubkey,
    delegate: &KeySigner,
) -> Result<OrderResult, PerpError> {
    let delegation = state.venues.delegation(owner, delegate);
    let phoenix = state.venues.live(order.venue)?;
    Ok(phoenix
        .place_delegated(&order.request(order_id), &delegation)
        .await
        .map_err(VenueError::from)?)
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

/// CoinGecko's perp tickers for `symbol` on our venues.
async fn coin_tickers(state: &AppState, symbol: &str) -> anyhow::Result<Vec<PerpTicker>> {
    let exchanges = PerpVenue::ALL.map(PerpVenue::coingecko_id);
    Ok(state
        .coingecko
        .perp_tickers(&exchanges)
        .await?
        .into_iter()
        .filter(|t| t.index_id.as_deref().is_some_and(|id| id.eq_ignore_ascii_case(symbol)))
        .collect())
}

fn coin_id(tickers: &[PerpTicker]) -> Option<String> {
    tickers.iter().find_map(|t| t.coin_id.clone())
}

/// A venue's market stats as CoinGecko reports them.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PerpStats {
    pub price: Option<Decimal>,
    pub index: Option<f64>,
    /// Percent per the venue's funding period (CoinGecko doesn't state the period).
    pub funding_rate_pct: Option<f64>,
    pub open_interest_usd: Option<f64>,
    pub volume_24h_usd: Option<f64>,
}

/// Funding, open interest and volume for `symbol` on `venue`, cached a minute.
pub async fn stats(state: &AppState, venue: PerpVenue, symbol: &str) -> anyhow::Result<Option<PerpStats>> {
    const TTL: std::time::Duration = std::time::Duration::from_secs(60);
    let (key, state_c, symbol_c) = (format!("perp:stats:{}:{symbol}", venue.coingecko_id()), state.clone(), symbol.to_owned());
    state
        .cache
        .get_or_fetch(&state.redis, &key, TTL, move || async move {
            let tickers = coin_tickers(&state_c, &symbol_c).await?;
            Ok(tickers.into_iter().find(|t| t.exchange_id == venue.coingecko_id()).map(|t| PerpStats {
                price: t.price,
                index: t.index,
                funding_rate_pct: t.funding_rate,
                open_interest_usd: t.open_interest,
                volume_24h_usd: t.volume_24h,
            }))
        })
        .await
}

/// The coin's CoinGecko logo; logos barely change, so cached for a week.
pub async fn coin_image(state: &AppState, symbol: &str) -> Option<String> {
    const TTL: std::time::Duration = std::time::Duration::from_secs(7 * 24 * 60 * 60);
    let (key, state_c, symbol_c) = (format!("perp:image:{symbol}"), state.clone(), symbol.to_owned());
    let image = state
        .cache
        .get_or_fetch(&state.redis, &key, TTL, move || async move {
            let Some(id) = coin_id(&coin_tickers(&state_c, &symbol_c).await?) else {
                return Ok(None);
            };
            let markets = state_c.coingecko.coin_markets(&id).await?;
            Ok(markets[0]["image"].as_str().map(str::to_owned))
        })
        .await;
    image.unwrap_or_else(|error| {
        tracing::warn!(symbol, "perp logo lookup failed: {error:#}");
        None
    })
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
            limit: None,
            exits: Exits::default(),
        }
    }

    #[test]
    fn open_follows_side_and_close_reverses_it() {
        let id = Uuid::nil();
        let long_open = planned(PerpSide::Long, PerpOrderAction::Open).request(id);
        assert_eq!((long_open.side, long_open.reduce_only), (OrderSide::Buy, false));
        let long_close = planned(PerpSide::Long, PerpOrderAction::Close).request(id);
        assert_eq!((long_close.side, long_close.reduce_only), (OrderSide::Sell, true));
        let short_close = planned(PerpSide::Short, PerpOrderAction::Close).request(id);
        assert_eq!(short_close.side, OrderSide::Buy);
    }

    #[test]
    fn limit_orders_rest_with_exits_attached() {
        let exits = Exits { take_profit: Some(crate::services::intent::ExitPrice::At(Decimal::from(70))), stop_loss: Some(crate::services::intent::ExitPrice::At(Decimal::from(50))) };
        let order = PlannedOrder { limit: Some(Decimal::from(55)), exits, ..planned(PerpSide::Long, PerpOrderAction::Open) };
        let request = order.request(Uuid::nil());
        assert_eq!(request.kind, OrderKind::Limit { price: Decimal::from(55), tif: TimeInForce::Gtc });
        assert_eq!(request.take_profit.map(|t| t.trigger_price), Some(Decimal::from(70)));
        assert_eq!(request.stop_loss.map(|t| t.trigger_price), Some(Decimal::from(50)));
    }

    #[test]
    fn partial_closes_take_a_share_and_full_closes_take_everything() {
        let held = Decimal::new(2681923, 7);
        assert_eq!(close_size(held, Decimal::ONE_HUNDRED), held);
        assert_eq!(close_size(held, Decimal::from(50)), Decimal::new(13409615, 8));
        assert_eq!(close_size(held, Decimal::from(25)), Decimal::new(67048075, 9).round_dp(8));
    }

    #[test]
    fn resting_counts_as_placed_only_for_limits() {
        let result = |status| OrderResult {
            client_id: String::new(),
            venue_order_id: None,
            status,
            filled_size: 0.0,
            avg_price: None,
            tx_signature: None,
            message: None,
        };
        assert!(is_placed(&result(OrderStatus::Open), true));
        assert!(!is_placed(&result(OrderStatus::Open), false));
        assert!(is_placed(&result(OrderStatus::Filled), false));
        assert!(!is_placed(&result(OrderStatus::Rejected), true));
    }

    #[test]
    fn rough_liquidation_moves_against_the_position() {
        let price = Decimal::from(100);
        assert_eq!(rough_liquidation_price(PerpSide::Long, price, 4), Some(Decimal::from(75)));
        assert_eq!(rough_liquidation_price(PerpSide::Short, price, 4), Some(Decimal::from(125)));
        assert_eq!(rough_liquidation_price(PerpSide::Long, price, 1), None);
    }
}
