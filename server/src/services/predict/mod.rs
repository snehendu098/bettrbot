//! Prediction markets through Jupiter Predict. Tweets name a market by code; the bot builds the
//! Jupiter-cosigned order, Privy signs it under the user's policy, Jupiter executes. The order
//! lands as pending and Jupiter's keeper fills it.

pub mod codes;
pub mod search;
pub mod sync;

use desk_jup_predict::Prepared;
use desk_model::{OrderKind, OrderRequest, OrderSide, Pubkey, Side, Size};
use rust_decimal::Decimal;
use rust_decimal::prelude::FromPrimitive;
use uuid::Uuid;

use crate::bus::ui;
use crate::repo::predict::{self as repo, CachedMarket, NewPredictOrder, PredictOrderAction, PredictOutcome};
use crate::repo::trades::{self, TradeStatus};
use crate::repo::wallets::{self, Wallet};
use crate::services::fees;
use crate::services::intent::{Outcome, PredictAction, PredictIntent};
use crate::services::rules::sol_to_lamports;
use crate::services::spot::{self, SpotError};
use crate::state::AppState;

const MIN_BUY_USD: i64 = 5;
/// Jupiter makes the wallet pay fees and account rent in SOL (sponsorship can't apply: Jupiter
/// sends the tx). Mirrors the jup-predict guard so previews say it before any order is built.
const MIN_SOL_BUY: (u64, &str) = (10_000_000, "0.01");
const MIN_SOL_CLOSE: (u64, &str) = (3_000_000, "0.003");

#[derive(Debug, thiserror::Error)]
pub enum PredictError {
    #[error(transparent)]
    Account(#[from] SpotError),
    #[error("no open market with code {0}, find it with the bettr extension")]
    UnknownMarket(String),
    #[error("prediction buys start at $5")]
    BelowMinimum,
    #[error("you hold no shares in {0}")]
    NoPosition(String),
    #[error("bets need ~{0} SOL in your wallet for network fees and deposits (mostly refunded). Add some SOL and try again")]
    NeedsSol(&'static str),
    #[error("not available in this region")]
    GeoBlocked,
    #[error("{0}")]
    Rejected(String),
    #[error(transparent)]
    Internal(#[from] anyhow::Error),
}

impl From<sqlx::Error> for PredictError {
    fn from(error: sqlx::Error) -> Self {
        Self::Internal(error.into())
    }
}

impl From<desk_model::Error> for PredictError {
    fn from(error: desk_model::Error) -> Self {
        match error {
            desk_model::Error::GeoBlocked => Self::GeoBlocked,
            desk_model::Error::Rejected { message, .. } => Self::Rejected(message),
            other => Self::Internal(other.into()),
        }
    }
}

pub struct PredictRequest {
    pub user_id: Uuid,
    pub post_id: Option<Uuid>,
    pub intent: PredictIntent,
    /// Run every check, then stop before signing (previews). `DRY_RUN` forces it too.
    pub dry_run: bool,
}

pub struct Receipt {
    pub market: CachedMarket,
    pub code: String,
    pub action: PredictAction,
    /// Orders sent (a close may sell both sides).
    pub orders: usize,
    pub signature: String,
}

/// Runs a prediction command: checks, Jupiter order(s) signed through Privy, fee, record.
pub async fn execute(state: &AppState, request: &PredictRequest) -> Result<Receipt, PredictError> {
    let (rules, wallet) = spot::load_account(state, request.user_id).await?;
    if let Some(post_id) = request.post_id
        && trades::exists_for_post(&state.db, post_id).await?
    {
        return Err(SpotError::AlreadyTraded.into());
    }
    let code = &request.intent.code;
    let market = open_market(state, code).await?;
    let owner = Pubkey::from_base58(&wallet.address)?;
    let is_buy = matches!(request.intent.action, PredictAction::Buy { .. });
    check_sol(state.rpc.balance(&wallet.address).await?, is_buy)?;
    let sol_usd = state.coingecko.sol_price_usd().await?;
    let client_id = Uuid::new_v4().to_string();

    let (orders, outcome, usd, sol_lamports) = match request.intent.action {
        PredictAction::Buy { outcome, usd } => {
            let usd = check_buy_usd(usd)?;
            let sol_lamports = sol_to_lamports(usd / sol_usd).ok_or(SpotError::BadAmount)?;
            spot::check_limits(state, request.user_id, &rules, sol_lamports).await?;
            (vec![buy_request(&market.market_id, outcome, usd, &client_id)], outcome, usd, sol_lamports)
        }
        PredictAction::Close => {
            let held = state.predict.positions(&owner).await?;
            let held: Vec<(&str, Side, f64)> =
                held.iter().map(|p| (p.position.symbol.as_str(), p.position.side, p.position.size)).collect();
            let orders = close_requests(&market.market_id, &held, &client_id);
            if orders.is_empty() {
                return Err(PredictError::NoPosition(code.clone()));
            }
            (orders, Outcome::Yes, Decimal::ZERO, 0)
        }
    };

    if request.dry_run || state.config.dry_run {
        let preview = crate::services::replies::predict_preview(&market, code, request.intent.action);
        return Err(SpotError::DryRun(preview).into());
    }
    let fee_lamports = fees::fee_lamports(sol_usd);
    let order_id = repo::insert_order(
        &state.db,
        &NewPredictOrder {
            user_id: request.user_id,
            post_id: request.post_id,
            market_ref: market.id,
            action: match request.intent.action {
                PredictAction::Buy { .. } => PredictOrderAction::Buy,
                PredictAction::Close => PredictOrderAction::Close,
            },
            outcome,
            usd,
            price: Some(match outcome {
                Outcome::Yes => market.yes_price,
                Outcome::No => market.no_price,
            }),
            sol_lamports,
            fee_lamports,
        },
    )
    .await?;

    let mut last = (None, String::new());
    for order in &orders {
        match place(state, &wallet, &owner, order).await {
            Ok(sent) => last = sent,
            Err(error) => {
                fail(state, order_id, last.0.as_deref(), &error.to_string()).await?;
                return Err(error);
            }
        }
    }
    let (order_pubkey, signature) = last;
    let fee = fees::charge(state, &wallet, fee_lamports).await;
    if let Err(error) = &fee {
        tracing::warn!(%order_id, "predict fee charge failed: {error:#}");
    }
    let fee_error = fee.as_ref().err().map(|e| format!("fee charge failed: {e:#}"));
    repo::finish_order(
        &state.db,
        order_id,
        &PredictOutcome {
            // Landed onchain = confirmed; an uncharged fee is only noted in `error`.
            status: TradeStatus::Confirmed,
            order_pubkey: order_pubkey.as_deref(),
            signature: Some(&signature),
            fee_signature: fee.as_ref().ok().map(String::as_str),
            error: fee_error.as_deref(),
        },
    )
    .await?;
    Ok(Receipt { market, code: code.clone(), action: request.intent.action, orders: orders.len(), signature })
}

#[derive(Debug, serde::Serialize)]
pub struct PositionView {
    /// `None` when the market isn't in the cache (e.g. bought outside bettr).
    pub code: Option<String>,
    pub title: Option<String>,
    pub market_id: String,
    pub outcome: Side,
    pub contracts: f64,
    pub avg_price: f64,
    pub mark_price: f64,
    pub value_usd: f64,
    pub pnl_usd: f64,
    pub claimable: bool,
    /// `open | closed | cancelled`.
    pub market_status: Option<String>,
}

pub async fn positions(state: &AppState, wallet: &Wallet) -> Result<Vec<PositionView>, PredictError> {
    let owner = Pubkey::from_base58(&wallet.address)?;
    let held = state.predict.positions(&owner).await?;
    let ids: Vec<String> = held.iter().map(|p| p.position.symbol.clone()).collect();
    let cached = repo::markets_by_market_ids(&state.db, &ids).await?;
    Ok(held
        .into_iter()
        .map(|p| {
            let market = cached.iter().find(|m| m.market_id == p.position.symbol);
            PositionView {
                code: market.and_then(|m| codes::encode(u32::try_from(m.id).ok()?)),
                title: market.map(|m| m.title.clone()),
                market_id: p.position.symbol,
                outcome: p.position.side,
                contracts: p.position.size,
                avg_price: p.position.entry,
                mark_price: p.position.mark,
                value_usd: p.position.equity_usd,
                pnl_usd: p.position.u_pnl,
                claimable: p.claimable && !p.claimed,
                market_status: p.market_status,
            }
        })
        .collect())
}

/// Claims every resolved winning position for users the bot may sign for. Free, no reply.
pub async fn claim_all(state: &AppState) -> anyhow::Result<usize> {
    if state.config.dry_run {
        return Ok(0);
    }
    let mut claimed = 0;
    for user_id in repo::claimable_user_ids(&state.db).await? {
        let Some(wallet) = wallets::find_by_user(&state.db, user_id).await? else {
            continue;
        };
        let owner = Pubkey::from_base58(&wallet.address)?;
        for position in state.predict.positions(&owner).await? {
            if !position.claimable || position.claimed {
                continue;
            }
            let Some(prepared) = state.predict.prepare_claim(&position.pubkey, &owner).await? else {
                continue;
            };
            match sign_and_execute(state, &wallet, &prepared).await {
                Ok(_) => {
                    claimed += 1;
                    let kinds = [ui::UiKind::Positions, ui::UiKind::Holdings, ui::UiKind::Activity];
                    ui::notify(&state.redis, user_id, &kinds).await;
                }
                Err(error) => tracing::warn!(%user_id, position = %position.pubkey, "claim failed: {error:#}"),
            }
        }
    }
    Ok(claimed)
}

/// Dry run of a buy for `owner`: builds, verifies and guard-simulates the order, sends nothing.
pub async fn dry_run_buy(state: &AppState, intent: &PredictIntent, owner: &Pubkey) -> Result<(CachedMarket, Prepared), PredictError> {
    let PredictAction::Buy { outcome, usd } = intent.action else {
        return Err(PredictError::Rejected("dry run covers buys only".into()));
    };
    let market = open_market(state, &intent.code).await?;
    let order = buy_request(&market.market_id, outcome, check_buy_usd(usd)?, "dry-run");
    let prepared = state.predict.prepare_order(&order, owner).await?;
    Ok((market, prepared))
}

async fn open_market(state: &AppState, code: &str) -> Result<CachedMarket, PredictError> {
    let unknown = || PredictError::UnknownMarket(code.to_owned());
    let id = codes::decode(code).ok_or_else(unknown)?;
    let market = repo::market(&state.db, id as i32).await?.ok_or_else(unknown)?;
    let is_tradable = market.is_open && market.closes_at > chrono::Utc::now();
    is_tradable.then_some(market).ok_or_else(unknown)
}

/// Returns (order pubkey, tx signature).
async fn place(
    state: &AppState,
    wallet: &Wallet,
    owner: &Pubkey,
    order: &OrderRequest,
) -> Result<(Option<String>, String), PredictError> {
    let prepared = state.predict.prepare_order(order, owner).await?;
    let signature = sign_and_execute(state, wallet, &prepared).await?;
    Ok((prepared.order_pubkey, signature))
}

async fn sign_and_execute(state: &AppState, wallet: &Wallet, prepared: &Prepared) -> Result<String, PredictError> {
    let signed = state.privy.sign_solana(&wallet.privy_wallet_id, &prepared.tx_b64).await?;
    Ok(state.predict.execute_signed(prepared, &signed).await?)
}

async fn fail(state: &AppState, order_id: Uuid, order_pubkey: Option<&str>, reason: &str) -> Result<(), PredictError> {
    let outcome = PredictOutcome {
        status: TradeStatus::Failed,
        order_pubkey,
        signature: None,
        fee_signature: None,
        error: Some(reason),
    };
    Ok(repo::finish_order(&state.db, order_id, &outcome).await?)
}

fn check_sol(lamports: u64, is_buy: bool) -> Result<(), PredictError> {
    let (min_lamports, shown) = if is_buy { MIN_SOL_BUY } else { MIN_SOL_CLOSE };
    if lamports < min_lamports {
        return Err(PredictError::NeedsSol(shown));
    }
    Ok(())
}

fn check_buy_usd(usd: Decimal) -> Result<Decimal, PredictError> {
    if usd < Decimal::from(MIN_BUY_USD) {
        return Err(PredictError::BelowMinimum);
    }
    Ok(usd)
}

fn buy_request(market_id: &str, outcome: Outcome, usd: Decimal, client_id: &str) -> OrderRequest {
    market_request(market_id, OrderSide::Buy, outcome_side(outcome), Size::Usd(usd), client_id)
}

/// One sell per side held in `market_id`; `held` is (market id, side, contracts).
fn close_requests(market_id: &str, held: &[(&str, Side, f64)], client_id: &str) -> Vec<OrderRequest> {
    held.iter()
        .filter(|(id, _, contracts)| *id == market_id && *contracts > 0.0)
        .filter_map(|(_, side, contracts)| {
            let size = Size::Base(Decimal::from_f64(*contracts)?.normalize());
            Some(market_request(market_id, OrderSide::Sell, *side, size, client_id))
        })
        .collect()
}

fn market_request(market_id: &str, side: OrderSide, outcome: Side, size: Size, client_id: &str) -> OrderRequest {
    OrderRequest {
        client_id: client_id.to_owned(),
        symbol: market_id.to_owned(),
        side,
        outcome: Some(outcome),
        kind: OrderKind::Market { slippage_bps: None },
        size,
        reduce_only: false,
        leverage: None,
        take_profit: None,
        stop_loss: None,
    }
}

fn outcome_side(outcome: Outcome) -> Side {
    match outcome {
        Outcome::Yes => Side::Yes,
        Outcome::No => Side::No,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use desk_model::{OrderSide, Side, Size};

    #[test]
    fn buy_request_is_usd_sized_market_order_for_outcome() {
        let r = buy_request("POLY-1", Outcome::No, Decimal::TEN, "c1");
        assert_eq!((r.symbol.as_str(), r.side, r.outcome), ("POLY-1", OrderSide::Buy, Some(Side::No)));
        assert_eq!(r.size, Size::Usd(Decimal::TEN));
        assert!(matches!(r.kind, OrderKind::Market { .. }));
    }

    #[test]
    fn close_sells_every_side_held_in_the_market() {
        let held = [("POLY-1", Side::Yes, 2.5), ("POLY-1", Side::No, 0.0), ("POLY-2", Side::Yes, 9.0)];
        let requests = close_requests("POLY-1", &held, "c1");
        assert_eq!(requests.len(), 1);
        assert_eq!((requests[0].side, requests[0].outcome), (OrderSide::Sell, Some(Side::Yes)));
        assert_eq!(requests[0].size, Size::Base(Decimal::new(25, 1)));
        assert!(close_requests("POLY-3", &held, "c1").is_empty());
    }

    #[test]
    fn bets_need_sol_for_fees_and_deposits() {
        assert!(matches!(check_sol(9_999_999, true), Err(PredictError::NeedsSol(s)) if s == "0.01"));
        assert!(check_sol(10_000_000, true).is_ok());
        assert!(matches!(check_sol(2_999_999, false), Err(PredictError::NeedsSol(s)) if s == "0.003"));
        assert!(check_sol(3_000_000, false).is_ok());
    }

    #[test]
    fn buys_need_at_least_five_dollars() {
        assert!(matches!(check_buy_usd(Decimal::new(499, 2)), Err(PredictError::BelowMinimum)));
        assert_eq!(check_buy_usd(Decimal::from(5)).unwrap(), Decimal::from(5));
    }
}
