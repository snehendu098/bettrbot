pub mod routing;
pub mod safety;
pub mod tx;

use std::str::FromStr;

use anyhow::Context;
use rust_decimal::Decimal;
use rust_decimal::prelude::ToPrimitive;
use solana_address::Address;
use uuid::Uuid;

use crate::clients::coingecko::{Pool, TokenInfo};
use crate::clients::jupiter::BuildParams;
use crate::clients::solana_rpc::Confirmation;
use crate::repo::rules::TradingRules;
use crate::repo::trades::{self, NewTrade, TradeSide, TradeStatus};
use crate::repo::wallets::{self, Wallet};
use crate::services::intent::{Side, SpotAmount, SpotIntent, TokenRef};
use crate::services::rules::sol_to_lamports;
use crate::services::fees;
use crate::state::AppState;
use routing::{ProviderQuote, Route};
use safety::{Preset, Verdict};

pub const WSOL_MINT: &str = "So11111111111111111111111111111111111111112";
const SIMULATION_UNIT_LIMIT: u32 = 1_400_000;
/// Simulated compute units plus 20%.
const UNIT_HEADROOM_PERCENT: u64 = 120;

#[derive(Debug, thiserror::Error)]
pub enum SpotError {
    /// Every check passed; `DRY_RUN` stopped it before signing. Holds what would have happened.
    #[error("dry run: {0}")]
    DryRun(String),
    #[error("{0}")]
    NotSetUp(&'static str),
    #[error("this post already has a trade")]
    AlreadyTraded,
    #[error("couldn't find {0} on Solana")]
    TokenNotFound(String),
    /// `this` resolves only in a reply to a post naming exactly one token.
    #[error("{0}")]
    NoParentToken(String),
    #[error("blocked")]
    Blocked {
        symbol: String,
        reasons: Vec<String>,
    },
    #[error("amount is too large")]
    BadAmount,
    #[error("SOL is what you trade with. Pick another token, e.g. s b BONK 0.1")]
    TokenIsSol,
    #[error("no route found for this trade")]
    NoRoute,
    #[error("price is {0}% away from the Coingecko price")]
    PriceOff(Decimal),
    #[error("over your per-trade limit of {0} SOL")]
    OverTradeCap(Decimal),
    #[error("over your daily limit of {0} SOL")]
    OverDailyCap(Decimal),
    #[error("you don't hold that many tokens")]
    InsufficientTokens,
    #[error("trade is worth less than the $0.05 fee")]
    BelowFee,
    #[error("the transaction would fail, check your SOL balance")]
    WouldFail(String),
    #[error("the trade failed onchain")]
    FailedOnchain(String),
    #[error(transparent)]
    Internal(#[from] anyhow::Error),
}

impl From<sqlx::Error> for SpotError {
    fn from(error: sqlx::Error) -> Self {
        Self::Internal(error.into())
    }
}

/// Coingecko's view of the token at quote time.
pub struct Market {
    pub info: TokenInfo,
    pub pool: Option<Pool>,
    pub sol_usd: Decimal,
    pub token_usd: Decimal,
    pub signals: safety::Signals,
    pub verdict: Verdict,
}

pub struct Quote {
    pub side: Side,
    pub market: Market,
    pub quotes: Vec<ProviderQuote>,
    pub route: Route,
    /// The SOL leg: spent on a buy, received on a sell.
    pub sol_lamports: u64,
    /// The token leg in raw units: received on a buy, spent on a sell.
    pub token_raw: u64,
    pub deviation: Decimal,
    pub fee_lamports: u64,
}

pub struct Receipt {
    pub quote: Quote,
    pub signature: String,
    pub is_confirmed: bool,
}

pub struct SpotRequest {
    pub user_id: Uuid,
    pub post_id: Option<Uuid>,
    pub intent: SpotIntent,
    /// Run every check, then stop before signing (previews). `DRY_RUN` forces it too.
    pub dry_run: bool,
}

/// Prices a trade for `taker` without sending anything.
pub async fn quote(
    state: &AppState,
    intent: &SpotIntent,
    preset: Preset,
    taker: &str,
) -> Result<Quote, SpotError> {
    let mint = resolve_mint(state, &intent.token).await?;
    let market = load_market(state, &mint, preset, intent.side).await?;
    // Safety checks guard entries only: blocking a sell would trap the user in a risky token.
    // Sells still get the fair-price check below.
    if intent.side == Side::Buy && !market.verdict.is_allowed {
        return Err(SpotError::Blocked {
            symbol: market.info.symbol,
            reasons: market.verdict.reasons,
        });
    }

    let amount = match intent.amount {
        SpotAmount::Units(units) => input_amount(intent.side, units, market.info.decimals),
        SpotAmount::Usd(usd) if !market.sol_usd.is_zero() => {
            input_amount(Side::Buy, (usd / market.sol_usd).round_dp(9), market.info.decimals)
        }
        SpotAmount::Usd(_) => None,
        SpotAmount::Percent(percent) => match state.rpc.token_balance(taker, &mint).await? {
            0 => return Err(SpotError::InsufficientTokens),
            held => share_of(held, percent),
        },
    }
    .ok_or(SpotError::BadAmount)?;
    let (input_mint, output_mint) = match intent.side {
        Side::Buy => (WSOL_MINT, mint.as_str()),
        Side::Sell => (mint.as_str(), WSOL_MINT),
    };
    let params = BuildParams {
        input_mint,
        output_mint,
        amount,
        taker,
        // A requested slippage can tighten the preset's, never loosen it.
        slippage_bps: intent.options.slippage_bps.map_or(preset.slippage_bps(), |bps| bps.min(preset.slippage_bps())),
        dexes: &[],
    };
    let quotes = routing::quote_all(&state.jupiter, &params).await;
    let pool = market.pool.as_ref().map(|p| p.address.as_str());
    let route = routing::best_route(&quotes, pool).ok_or(SpotError::NoRoute)?;

    let (sol_lamports, token_raw) = match intent.side {
        Side::Buy => (amount, route.build.out_amount),
        Side::Sell => (route.build.out_amount, amount),
    };
    let deviation = routing::price_deviation(
        sol_lamports,
        token_raw,
        market.info.decimals,
        market.sol_usd,
        market.token_usd,
    )
    .ok_or(SpotError::NoRoute)?;
    if deviation > preset.max_price_deviation() {
        return Err(SpotError::PriceOff(
            (deviation * Decimal::ONE_HUNDRED).round_dp(1),
        ));
    }

    let fee_lamports = fees::fee_lamports(market.sol_usd);
    if sol_lamports <= fee_lamports {
        return Err(SpotError::BelowFee);
    }
    Ok(Quote {
        side: intent.side,
        market,
        quotes,
        route,
        sol_lamports,
        token_raw,
        deviation,
        fee_lamports,
    })
}

/// Trades from the user's wallet with the bot signer, within their rules.
pub async fn execute(state: &AppState, request: &SpotRequest) -> Result<Receipt, SpotError> {
    let (rules, wallet) = load_account(state, request.user_id).await?;
    if let Some(post_id) = request.post_id
        && trades::exists_for_post(&state.db, post_id).await?
    {
        return Err(SpotError::AlreadyTraded);
    }

    let quote = quote(state, &request.intent, rules.preset, &wallet.address).await?;
    check_limits(state, request.user_id, &rules, quote.sol_lamports).await?;
    if quote.side == Side::Sell {
        let held = state
            .rpc
            .token_balance(&wallet.address, &quote.market.info.address)
            .await?;
        if held < quote.token_raw {
            return Err(SpotError::InsufficientTokens);
        }
    }

    if request.dry_run || state.config.dry_run {
        return Err(SpotError::DryRun(crate::services::replies::spot_preview(&quote)));
    }
    let transaction = build_transaction(state, &quote, &wallet.address).await?;
    let trade_id = trades::insert(&state.db, &new_trade(request, &quote)).await?;
    let sent = state
        .privy
        .sign_and_send_solana(
            &wallet.privy_wallet_id,
            &transaction,
            &state.config.solana_caip2,
            state.config.sponsor_gas,
        )
        .await;
    let signature = match sent {
        Ok(signature) => signature,
        Err(error) => {
            trades::finish(
                &state.db,
                trade_id,
                TradeStatus::Failed,
                None,
                Some(&format!("{error:#}")),
            )
            .await?;
            return Err(error.into());
        }
    };
    settle(state, trade_id, quote, signature).await
}

async fn settle(
    state: &AppState,
    trade_id: Uuid,
    quote: Quote,
    signature: String,
) -> Result<Receipt, SpotError> {
    let confirmation = state
        .rpc
        .confirm(&signature)
        .await
        .unwrap_or(Confirmation::Unknown);
    let (status, error) = match &confirmation {
        Confirmation::Confirmed => (TradeStatus::Confirmed, None),
        Confirmation::Failed(error) => (TradeStatus::Failed, Some(error.as_str())),
        Confirmation::Unknown => (TradeStatus::Pending, None),
    };
    trades::finish(&state.db, trade_id, status, Some(&signature), error).await?;
    if let Confirmation::Failed(error) = confirmation {
        return Err(SpotError::FailedOnchain(error));
    }
    Ok(Receipt {
        quote,
        signature,
        is_confirmed: status == TradeStatus::Confirmed,
    })
}

fn is_sol(token: &TokenRef) -> bool {
    match token {
        TokenRef::Symbol(symbol) => symbol.eq_ignore_ascii_case("SOL") || symbol.eq_ignore_ascii_case("WSOL"),
        TokenRef::Mint(mint) => mint == WSOL_MINT,
        TokenRef::Parent => false,
    }
}

pub(crate) async fn resolve_mint(state: &AppState, token: &TokenRef) -> Result<String, SpotError> {
    if is_sol(token) {
        return Err(SpotError::TokenIsSol);
    }
    match token {
        TokenRef::Mint(mint) => Ok(mint.clone()),
        TokenRef::Parent => Err(SpotError::NoParentToken("`this` works only as a reply to a post that names one token".into())),
        TokenRef::Symbol(symbol) => state
            .coingecko
            .find_tokens_by_symbol(symbol)
            .await?
            .into_iter()
            .next()
            .map(|token| token.mint)
            .ok_or_else(|| SpotError::TokenNotFound(symbol.clone())),
    }
}

/// CoinGecko's safety picture of the token the user typed, under their preset (Balanced if unset).
/// Best-effort: `None` when the token can't be resolved or loaded.
pub async fn coingecko_checks(state: &AppState, user_id: Uuid, token: &TokenRef) -> Option<safety::Checks> {
    let preset = crate::repo::rules::get(&state.db, user_id)
        .await
        .ok()
        .flatten()
        .map_or(Preset::Balanced, |rules| rules.preset);
    let mint = resolve_mint(state, token).await.ok()?;
    let market = load_market(state, &mint, preset, Side::Buy).await.ok()?;
    let price = market.token_usd.to_f64();
    Some(safety::checks(&market.info, market.pool.as_ref(), &market.signals, price, &market.verdict, chrono::Utc::now()))
}

const SIGNALS_TTL: std::time::Duration = std::time::Duration::from_secs(5 * 60);

/// Holder concentration, holder trend and top-trader exits from CoinGecko, cached. Each
/// part is best-effort: missing data never blocks a trade.
async fn holder_signals(state: &AppState, mint: &str) -> safety::Signals {
    let (cg, mint_owned) = (state.coingecko.clone(), mint.to_owned());
    let fetched = state
        .cache
        .get_or_fetch(&state.redis, &format!("signals:{mint}"), SIGNALS_TTL, move || async move {
            let (holders, counts, traders) = tokio::join!(
                cg.top_holders(&mint_owned, 20),
                cg.holders_week(&mint_owned),
                cg.top_traders(&mint_owned, 10)
            );
            Ok(safety::Signals {
                largest_holder_pct: holders.ok().as_deref().and_then(safety::largest_holder_pct),
                holders_change_7d_pct: counts.ok().as_deref().and_then(safety::holders_change_pct),
                top_traders_exited: traders.ok().as_deref().and_then(safety::traders_exited),
            })
        })
        .await;
    fetched.unwrap_or_else(|error| {
        tracing::warn!(mint, "holder signals unavailable: {error:#}");
        safety::Signals::default()
    })
}

async fn load_market(state: &AppState, mint: &str, preset: Preset, side: Side) -> Result<Market, SpotError> {
    let cg = &state.coingecko;
    let mut info = cg
        .token_info(mint)
        .await
        .map_err(|error| match error.to_string().contains("404") {
            true => SpotError::TokenNotFound(mint.to_owned()),
            // Rate limits and outages are ours to retry, not a missing token.
            false => SpotError::Internal(error),
        })?;
    // Replies add their own `$`; some onchain symbols already carry one ($WIF).
    info.symbol = info.symbol.trim_start_matches('$').to_owned();
    let (market, signals) = tokio::join!(
        async { tokio::try_join!(cg.token_pools(mint), cg.sol_price_usd(), cg.token_price_usd(mint)) },
        // Holder checks only gate buys; sells skip the three extra calls.
        async {
            match side {
                Side::Buy => holder_signals(state, mint).await,
                Side::Sell => safety::Signals::default(),
            }
        }
    );
    let (pools, sol_usd, token_usd) = market?;
    let pool = pools.into_iter().max_by_key(|pool| pool.reserve_usd);
    let verdict = safety::evaluate(&info, pool.as_ref(), &signals, preset, chrono::Utc::now());
    Ok(Market {
        info,
        pool,
        sol_usd,
        token_usd,
        signals,
        verdict,
    })
}

pub(crate) async fn load_account(
    state: &AppState,
    user_id: Uuid,
) -> Result<(TradingRules, Wallet), SpotError> {
    let rules = crate::repo::rules::get(&state.db, user_id)
        .await?
        .filter(|rules| rules.enabled);
    let Some(rules) = rules else {
        return Err(SpotError::NotSetUp("trading is turned off in the app"));
    };
    let wallet = wallets::find_by_user(&state.db, user_id)
        .await?
        .filter(|wallet| wallet.bot_signer_enabled);
    let Some(wallet) = wallet else {
        return Err(SpotError::NotSetUp(
            "the bot can't trade for you yet, allow it in the app",
        ));
    };
    Ok((rules, wallet))
}

pub(crate) async fn check_limits(
    state: &AppState,
    user_id: Uuid,
    rules: &TradingRules,
    sol_lamports: u64,
) -> Result<(), SpotError> {
    let per_trade = sol_to_lamports(rules.max_sol_per_trade).unwrap_or(0);
    if sol_lamports > per_trade {
        return Err(SpotError::OverTradeCap(rules.max_sol_per_trade.normalize()));
    }
    // ponytail: two trades processed at once could both pass; add a per-user lock if the
    // trader runs more than one worker.
    let spent = trades::sol_lamports_last_day(&state.db, user_id).await?;
    let per_day = sol_to_lamports(rules.max_sol_per_day).unwrap_or(0);
    if spent.saturating_add(sol_lamports) > per_day {
        return Err(SpotError::OverDailyCap(rules.max_sol_per_day.normalize()));
    }
    Ok(())
}

/// Simulates once to size the compute budget, then compiles the final transaction.
pub async fn build_transaction(
    state: &AppState,
    quote: &Quote,
    taker: &str,
) -> Result<String, SpotError> {
    let taker = Address::from_str(taker).context("wallet address is invalid")?;
    let treasury =
        Address::from_str(&state.config.treasury_address).context("TREASURY_ADDRESS is invalid")?;
    let fee = tx::Fee {
        treasury,
        lamports: quote.fee_lamports,
    };
    compile_simulated(state, &quote.route.build, &taker, &fee).await
}

/// Simulates once to size the compute budget, then compiles the final unsigned transaction.
pub async fn compile_simulated(
    state: &AppState,
    build: &crate::clients::jupiter::Build,
    taker: &Address,
    fee: &tx::Fee,
) -> Result<String, SpotError> {
    let draft = tx::compile(build, taker, fee, Some(SIMULATION_UNIT_LIMIT))?;
    let units = state
        .rpc
        .simulate_units(&draft)
        .await
        .map_err(|e| SpotError::WouldFail(format!("{e:#}")))?;
    let limit = (units * UNIT_HEADROOM_PERCENT / 100).min(u64::from(SIMULATION_UNIT_LIMIT)) as u32;
    Ok(tx::compile(build, taker, fee, Some(limit))?)
}

/// Raw input units: lamports to spend on a buy, token base units to sell.
fn input_amount(side: Side, units: Decimal, decimals: u8) -> Option<u64> {
    match side {
        Side::Buy => sol_to_lamports(units),
        Side::Sell => units
            .checked_mul(Decimal::from(10u64.checked_pow(decimals.into())?))?
            .trunc()
            .to_u64(),
    }
    .filter(|amount| *amount > 0)
}

/// `percent` of `held` raw units, rounded down; `None` when that is nothing.
fn share_of(held: u64, percent: Decimal) -> Option<u64> {
    (Decimal::from(held) * percent / Decimal::ONE_HUNDRED)
        .trunc()
        .to_u64()
        .filter(|amount| *amount > 0)
}

fn new_trade<'a>(request: &SpotRequest, quote: &'a Quote) -> NewTrade<'a> {
    let side = match quote.side {
        Side::Buy => TradeSide::Buy,
        Side::Sell => TradeSide::Sell,
    };
    NewTrade {
        user_id: request.user_id,
        post_id: request.post_id,
        side,
        token_mint: &quote.market.info.address,
        token_symbol: &quote.market.info.symbol,
        provider: quote.route.provider.name(),
        pool_address: quote.market.pool.as_ref().map(|p| p.address.as_str()),
        pinned: quote.route.pinned,
        in_amount: quote.route.build.in_amount,
        out_amount: quote.route.build.out_amount,
        sol_lamports: quote.sol_lamports,
        sol_price_usd: quote.market.sol_usd,
        fee_lamports: quote.fee_lamports,
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn sol_itself_is_not_tradable() {
        use super::*;
        assert!(is_sol(&TokenRef::Symbol("sol".into())));
        assert!(is_sol(&TokenRef::Symbol("WSOL".into())));
        assert!(is_sol(&TokenRef::Mint(WSOL_MINT.into())));
        assert!(!is_sol(&TokenRef::Symbol("BONK".into())));
    }

    use super::*;

    #[test]
    fn converts_amounts_by_side() {
        let units = |v: &str| Decimal::from_str(v).unwrap();
        assert_eq!(input_amount(Side::Buy, units("0.01"), 5), Some(10_000_000));
        assert_eq!(input_amount(Side::Sell, units("1.5"), 6), Some(1_500_000));
        assert_eq!(input_amount(Side::Sell, units("0.0000001"), 6), None);
    }

    #[test]
    fn shares_round_down_and_never_sell_nothing() {
        assert_eq!(share_of(1_000_001, Decimal::from(50)), Some(500_000));
        assert_eq!(share_of(1_000_001, Decimal::ONE_HUNDRED), Some(1_000_001));
        assert_eq!(share_of(1, Decimal::from(50)), None);
        assert_eq!(share_of(0, Decimal::ONE_HUNDRED), None);
    }
}
