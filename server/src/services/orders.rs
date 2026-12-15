//! Orders that fire later (limit / market-cap buys, spot TP/SL, perp trailing stops) and DCA
//! plans. Each fire runs the normal spot/perp pipeline, so rules, caps, CoinGecko safety and
//! the wallet policy are checked again at that moment.

use std::collections::HashMap;
use std::time::Duration;

use anyhow::Result;
use chrono::Utc;
use rust_decimal::prelude::{FromPrimitive, ToPrimitive};
use rust_decimal::Decimal;
use uuid::Uuid;

use crate::repo::orders::{self, DcaPlan, NewDca, NewPending, PendingOrder};
use crate::repo::posts::{self, ClaimedPost};
use crate::services::intent::{
    PerpAction, PerpIntent, PerpSide, Side, SpotAmount, SpotIntent, SpotOptions, TokenRef,
};
use crate::services::perps::{self, PerpRequest};
use crate::services::spot::{self, SpotError, SpotRequest};
use crate::services::{bot, replies};
use crate::state::AppState;

const MAX_ACTIVE_ORDERS: i64 = 20;
const MAX_ACTIVE_DCA: usize = 5;
const MAX_DCA_FAILS: i32 = 3;
const MCAP_TTL: Duration = Duration::from_secs(30);

/// Short id shown in replies and the app: first 4 hex digits.
pub fn short_id(id: Uuid) -> String {
    id.simple().to_string()[..4].to_ascii_uppercase()
}

// ---------- placing ----------

/// `s b X 0.1 lim…|mc…`: checks the buy would go through now, then waits for the trigger.
pub async fn place_wait(state: &AppState, post: &ClaimedPost, intent: &SpotIntent) -> Result<String, SpotError> {
    let now = SpotIntent { options: SpotOptions { limit: None, market_cap: None, ..intent.options }, ..intent.clone() };
    let sol = check_buy(state, post.user_id, &now).await?;
    let mint = spot::resolve_mint(state, &intent.token).await?;
    let symbol = symbol_of(state, &mint).await;
    let (kind, trigger) = match (intent.options.limit, intent.options.market_cap) {
        (Some(price), _) => (orders::LIMIT_BUY, price),
        (_, Some(cap)) => (orders::MCAP_BUY, cap),
        _ => return Err(SpotError::BadAmount),
    };
    let id = orders::insert_pending(
        &state.db,
        &NewPending {
            user_id: post.user_id,
            post_id: Some(post.id),
            kind,
            asset: &mint,
            symbol: &symbol,
            venue: None,
            side: None,
            amount: Some(sol),
            trigger,
            peak: None,
            take_profit: intent.options.take_profit,
            stop_loss: intent.options.stop_loss,
            slippage_bps: intent.options.slippage_bps.map(i32::from),
            group_id: None,
        },
    )
    .await?;
    let when = match kind {
        orders::LIMIT_BUY => format!("at ≤${}", trigger.normalize()),
        _ => format!("once market cap ≥${}", compact(trigger)),
    };
    Ok(replies::clip(format!(
        "Limit set: buy {} SOL of ${symbol} {when}. Expires in 7d. Id {}.",
        sol.normalize(),
        short_id(id)
    )))
}

/// Runs every check of a buy without signing; returns the SOL it spends.
async fn check_buy(state: &AppState, user_id: Uuid, intent: &SpotIntent) -> Result<Decimal, SpotError> {
    if orders::count_active(&state.db, user_id).await? >= MAX_ACTIVE_ORDERS {
        return Err(SpotError::NotSetUp("you have 20 waiting orders, cancel some first"));
    }
    let request = SpotRequest { user_id, post_id: None, intent: intent.clone(), dry_run: true };
    match spot::execute(state, &request).await {
        Err(SpotError::DryRun(_)) => {}
        Err(error) => return Err(error),
        Ok(_) => unreachable!("dry run never signs"),
    }
    sol_amount(state, intent.amount).await
}

async fn sol_amount(state: &AppState, amount: SpotAmount) -> Result<Decimal, SpotError> {
    match amount {
        SpotAmount::Units(sol) => Ok(sol),
        SpotAmount::Usd(usd) => Ok((usd / state.coingecko.sol_price_usd().await?).round_dp(9)),
        SpotAmount::Percent(_) => Err(SpotError::BadAmount),
    }
}

/// After a buy fills: a TP/SL pair selling what was bought. One firing cancels the other.
pub async fn place_exits(state: &AppState, user_id: Uuid, post_id: Option<Uuid>, receipt: &spot::Receipt, options: &SpotOptions) -> Result<Option<String>> {
    if options.take_profit.is_none() && options.stop_loss.is_none() {
        return Ok(None);
    }
    let info = &receipt.quote.market.info;
    let units = Decimal::from(receipt.quote.token_raw) / Decimal::from(10u64.pow(info.decimals.into()));
    let group_id = Uuid::new_v4();
    let mut words = Vec::new();
    for (kind, price, label) in [
        (orders::TAKE_PROFIT, options.take_profit, "TP"),
        (orders::STOP_LOSS, options.stop_loss, "SL"),
    ] {
        let Some(price) = price else { continue };
        orders::insert_pending(
            &state.db,
            &NewPending {
                user_id,
                post_id,
                kind,
                asset: &info.address,
                symbol: &info.symbol,
                venue: None,
                side: None,
                amount: Some(units),
                trigger: price,
                peak: None,
                take_profit: None,
                stop_loss: None,
                slippage_bps: options.slippage_bps.map(i32::from),
                group_id: Some(group_id),
            },
        )
        .await?;
        words.push(format!("{label} ${}", price.normalize()));
    }
    Ok(Some(format!("{} set.", words.join(", "))))
}

/// After a perp open fills: a trailing stop that closes it.
pub async fn place_trailing(state: &AppState, user_id: Uuid, post_id: Option<Uuid>, receipt: &perps::Receipt, trail_pct: Decimal) -> Result<String> {
    let peak = match receipt.fill_price {
        Some(price) => price,
        None => state.venues.market(receipt.venue, &receipt.symbol).await?.price,
    };
    orders::insert_pending(
        &state.db,
        &NewPending {
            user_id,
            post_id,
            kind: orders::TRAILING_STOP,
            asset: &receipt.symbol,
            symbol: &receipt.symbol,
            venue: Some(receipt.venue),
            side: Some(receipt.side),
            amount: None,
            trigger: trail_pct,
            peak: Some(peak),
            take_profit: None,
            stop_loss: None,
            slippage_bps: None,
            group_id: None,
        },
    )
    .await?;
    Ok(format!("Trailing stop {}% set.", trail_pct.normalize()))
}

/// `s x <token>`.
pub async fn cancel(state: &AppState, user_id: Uuid, token: &TokenRef) -> Result<String, SpotError> {
    let mint = spot::resolve_mint(state, token).await?;
    let n = orders::cancel_for_user(&state.db, user_id, Some(&mint), None).await?;
    let symbol = symbol_of(state, &mint).await;
    Ok(match n {
        0 => format!("No waiting ${symbol} orders."),
        n => format!("Cancelled {n} waiting ${symbol} order(s)."),
    })
}

// ---------- DCA ----------

/// `d b <token> <sol total> <buys> <every>`: the first buy now, the rest on schedule.
pub async fn start_dca(state: &AppState, post: &ClaimedPost, token: &TokenRef, sol_total: Decimal, buys: u32, interval_secs: u64) -> Result<String, SpotError> {
    if orders::active_dca_for_user(&state.db, post.user_id).await?.len() >= MAX_ACTIVE_DCA {
        return Err(SpotError::NotSetUp("you have 5 DCA plans running, stop one first"));
    }
    let sol_per_buy = (sol_total / Decimal::from(buys)).round_dp(9);
    let intent = buy(token.clone(), sol_per_buy, None);
    let request = SpotRequest { user_id: post.user_id, post_id: Some(post.id), intent, dry_run: false };
    let receipt = spot::execute(state, &request).await?;
    let info = &receipt.quote.market.info;
    let id = orders::insert_dca(
        &state.db,
        &NewDca {
            user_id: post.user_id,
            post_id: Some(post.id),
            mint: &info.address,
            symbol: &info.symbol,
            sol_per_buy,
            buys_total: buys as i32,
            buys_done: 1,
            interval_secs: interval_secs as i32,
            next_at: Utc::now() + chrono::Duration::seconds(interval_secs as i64),
        },
    )
    .await?;
    Ok(replies::with_note(
        &replies::receipt(&receipt),
        &format!("DCA 1/{buys}, next in {}. Id {}.", every(interval_secs), short_id(id)),
    ))
}

pub async fn stop_dca(state: &AppState, user_id: Uuid, token: &TokenRef) -> Result<String, SpotError> {
    let mint = spot::resolve_mint(state, token).await?;
    let n = orders::stop_dca(&state.db, user_id, Some(&mint), None).await?;
    let symbol = symbol_of(state, &mint).await;
    Ok(match n {
        0 => format!("No ${symbol} DCA running."),
        _ => format!("Stopped your ${symbol} DCA."),
    })
}

// ---------- firing ----------

/// One pass: expire, price everything once, fire what triggered, run due DCA buys.
pub async fn tick(state: &AppState) -> Result<()> {
    let expired = orders::expire_old(&state.db).await?;
    if expired > 0 {
        tracing::info!(expired, "pending orders expired");
    }
    let active = orders::active(&state.db).await?;
    let prices = spot_prices(state, &active).await;
    for order in active {
        let Some(price) = observe(state, &order, &prices).await else { continue };
        if order.kind == orders::TRAILING_STOP {
            let (Some(side), Some(peak)) = (order.side, order.peak) else { continue };
            let best = next_peak(side, peak, price);
            if best != peak {
                orders::set_peak(&state.db, order.id, best).await?;
            }
        }
        if is_triggered(&order, price) {
            fire(state, &order).await;
        }
    }
    run_due_dca(state).await
}

async fn spot_prices(state: &AppState, active: &[PendingOrder]) -> HashMap<String, Decimal> {
    let mut mints: Vec<String> = active
        .iter()
        .filter(|o| [orders::LIMIT_BUY, orders::TAKE_PROFIT, orders::STOP_LOSS].contains(&o.kind.as_str()))
        .map(|o| o.asset.clone())
        .collect();
    mints.sort();
    mints.dedup();
    if mints.is_empty() {
        return HashMap::new();
    }
    match state.coingecko.token_quotes(&mints).await {
        Ok(quotes) => quotes.into_iter().filter_map(|(m, q)| Some((m, Decimal::from_f64(q.price_usd)?))).collect(),
        Err(error) => {
            tracing::warn!("order prices unavailable: {error:#}");
            HashMap::new()
        }
    }
}

/// The number the order's trigger compares against: price, market cap, or perp mark.
async fn observe(state: &AppState, order: &PendingOrder, prices: &HashMap<String, Decimal>) -> Option<Decimal> {
    match order.kind.as_str() {
        orders::MCAP_BUY => market_cap(state, &order.asset).await,
        orders::TRAILING_STOP => state.venues.market(order.venue?, &order.symbol).await.ok().map(|m| m.price),
        _ => prices.get(&order.asset).copied(),
    }
}

async fn market_cap(state: &AppState, mint: &str) -> Option<Decimal> {
    let cg = state.coingecko.clone();
    let owned = mint.to_owned();
    let cap: Option<f64> = state
        .cache
        .get_or_fetch(&state.redis, &format!("mcap:{mint}"), MCAP_TTL, move || async move {
            let token = cg.onchain_token(&owned).await?;
            let attrs = &token["data"]["attributes"];
            let pick = |key: &str| attrs[key].as_str().and_then(|v| v.parse::<f64>().ok());
            Ok(pick("market_cap_usd").or_else(|| pick("fdv_usd")))
        })
        .await
        .inspect_err(|error| tracing::warn!(mint, "market cap unavailable: {error:#}"))
        .ok()?;
    Decimal::from_f64(cap?)
}

pub fn is_triggered(order: &PendingOrder, observed: Decimal) -> bool {
    match order.kind.as_str() {
        orders::LIMIT_BUY | orders::STOP_LOSS => observed <= order.trigger,
        orders::MCAP_BUY | orders::TAKE_PROFIT => observed >= order.trigger,
        orders::TRAILING_STOP => match (order.side, order.peak) {
            (Some(side), Some(peak)) => trail_hit(side, next_peak(side, peak, observed), observed, order.trigger),
            _ => false,
        },
        _ => false,
    }
}

fn next_peak(side: PerpSide, peak: Decimal, mark: Decimal) -> Decimal {
    match side {
        PerpSide::Long => peak.max(mark),
        PerpSide::Short => peak.min(mark),
    }
}

/// Long: mark fell `pct` below its peak. Short: rose `pct` above its low.
fn trail_hit(side: PerpSide, peak: Decimal, mark: Decimal, pct: Decimal) -> bool {
    let move_ = pct / Decimal::ONE_HUNDRED;
    match side {
        PerpSide::Long => mark <= peak * (Decimal::ONE - move_),
        PerpSide::Short => mark >= peak * (Decimal::ONE + move_),
    }
}

/// Claims, trades, records, replies in the original thread. Never retried: a failed fire is
/// marked failed and told to the user.
async fn fire(state: &AppState, order: &PendingOrder) {
    match orders::claim(&state.db, order.id).await {
        Ok(true) => {}
        Ok(false) => return,
        Err(error) => return tracing::warn!(order = %order.id, "claim failed: {error:#}"),
    }
    let (filled, reply) = trade(state, order).await;
    let status = if filled { "filled" } else { "failed" };
    let error = (!filled).then_some(reply.as_str());
    if let Err(error) = orders::finish(&state.db, order.id, status, error).await {
        tracing::error!(order = %order.id, "order finish failed: {error:#}");
    }
    if filled && let Some(group) = order.group_id {
        let _ = orders::cancel_group(&state.db, group, order.id).await;
    }
    tracing::info!(order = %order.id, kind = order.kind, status, "order fired");
    reply_in_thread(state, order.post_id, &reply).await;
}

async fn trade(state: &AppState, order: &PendingOrder) -> (bool, String) {
    let label = match order.kind.as_str() {
        orders::LIMIT_BUY => "Limit hit",
        orders::MCAP_BUY => "Market cap hit",
        orders::TAKE_PROFIT => "Take profit hit",
        orders::STOP_LOSS => "Stop loss hit",
        _ => "Trailing stop hit",
    };
    if order.kind == orders::TRAILING_STOP {
        let intent = PerpIntent {
            action: PerpAction::Close { percent: Decimal::ONE_HUNDRED },
            symbol: order.symbol.clone(),
            venue: order.venue,
        };
        let request = PerpRequest { user_id: order.user_id, post_id: None, intent, dry_run: false };
        return match perps::execute(state, &request).await {
            Ok(receipt) => (true, format!("{label}: {}", replies::perp_receipt(&receipt))),
            Err(error) => (false, format!("{label}: {}", replies::perp_error(&error))),
        };
    }
    let token = TokenRef::Mint(order.asset.clone());
    let amount = order.amount.unwrap_or_default();
    let slippage = order.slippage_bps.and_then(|b| u16::try_from(b).ok());
    let is_buy = [orders::LIMIT_BUY, orders::MCAP_BUY].contains(&order.kind.as_str());
    let intent = if is_buy {
        buy(token, amount, slippage)
    } else {
        SpotIntent {
            side: Side::Sell,
            token,
            amount: SpotAmount::Units(amount),
            options: SpotOptions { slippage_bps: slippage, ..Default::default() },
        }
    };
    // The waiting buy's post never traded, so the fill links to it; exits are later trades.
    let post_id = if is_buy { order.post_id } else { None };
    let request = SpotRequest { user_id: order.user_id, post_id, intent, dry_run: false };
    match spot::execute(state, &request).await {
        Ok(receipt) => {
            let exits = SpotOptions { take_profit: order.take_profit, stop_loss: order.stop_loss, slippage_bps: slippage, ..Default::default() };
            let note = place_exits(state, order.user_id, order.post_id, &receipt, &exits).await.unwrap_or_else(|error| {
                tracing::error!(order = %order.id, "exits not set: {error:#}");
                Some("TP/SL could not be set.".into())
            });
            let reply = replies::receipt(&receipt);
            let reply = note.map_or(reply.clone(), |n| replies::with_note(&reply, &n));
            (true, replies::clip(format!("{label}: {reply}")))
        }
        Err(error) => (false, replies::clip(format!("{label}: {}", replies::spot_error(&error)))),
    }
}

fn buy(token: TokenRef, sol: Decimal, slippage_bps: Option<u16>) -> SpotIntent {
    SpotIntent {
        side: Side::Buy,
        token,
        amount: SpotAmount::Units(sol),
        options: SpotOptions { slippage_bps, ..Default::default() },
    }
}

async fn run_due_dca(state: &AppState) -> Result<()> {
    for plan in orders::claim_due_dca(&state.db).await? {
        let request = SpotRequest {
            user_id: plan.user_id,
            post_id: None,
            intent: buy(TokenRef::Mint(plan.mint.clone()), plan.sol_per_buy, None),
            dry_run: false,
        };
        let result = spot::execute(state, &request).await;
        let bought = result.is_ok();
        let (status, done, fails) = dca_next(&plan, bought);
        let next_at = Utc::now() + chrono::Duration::seconds(plan.interval_secs.into());
        orders::record_dca_buy(&state.db, plan.id, bought, status, next_at).await?;
        let progress = format!("DCA {done}/{}", plan.buys_total);
        let reply = match result {
            Ok(receipt) => replies::with_note(&replies::receipt(&receipt), &format!("{progress}.")),
            Err(error) if status == "failed" => {
                replies::clip(format!("{progress} stopped after {fails} failed buys: {}", replies::spot_error(&error)))
            }
            Err(error) => replies::clip(format!("{progress}, buy skipped: {}", replies::spot_error(&error))),
        };
        tracing::info!(plan = %plan.id, bought, status, "dca buy");
        reply_in_thread(state, plan.post_id, &reply).await;
    }
    Ok(())
}

/// Status after this buy, buys done, consecutive failures.
fn dca_next(plan: &DcaPlan, bought: bool) -> (&'static str, i32, i32) {
    let done = plan.buys_done + i32::from(bought);
    let fails = if bought { 0 } else { plan.fails + 1 };
    let status = if done >= plan.buys_total {
        "done"
    } else if fails >= MAX_DCA_FAILS {
        "failed"
    } else {
        "active"
    };
    (status, done, fails)
}

async fn reply_in_thread(state: &AppState, post_id: Option<Uuid>, text: &str) {
    let Some(post_id) = post_id else { return };
    let result = async {
        let Some(tweet_id) = posts::tweet_id(&state.db, post_id).await? else { return Ok(()) };
        let token = bot::access_token(&state.db, &state.x).await?;
        state.x.reply(&token, &tweet_id, text).await.map(drop)
    }
    .await;
    if let Err(error) = result {
        tracing::warn!(%post_id, "order reply failed: {error:#}");
    }
}

// ---------- text ----------

async fn symbol_of(state: &AppState, mint: &str) -> String {
    state
        .coingecko
        .token_meta(&[mint.to_owned()])
        .await
        .ok()
        .and_then(|mut meta| meta.remove(mint))
        .map_or_else(|| mint.chars().take(4).collect(), |m| m.symbol)
}

/// "limit buy 0.1 SOL $BONK ≤$0.00002 (3F2A)" for `orders` replies.
pub fn describe(order: &PendingOrder) -> String {
    let id = short_id(order.id);
    let amount = order.amount.unwrap_or_default().round_dp(4).normalize();
    let (symbol, trigger) = (&order.symbol, order.trigger.normalize());
    match order.kind.as_str() {
        orders::LIMIT_BUY => format!("buy {amount} SOL ${symbol} ≤${trigger} ({id})"),
        orders::MCAP_BUY => format!("buy {amount} SOL ${symbol} at mc ${} ({id})", compact(order.trigger)),
        orders::TAKE_PROFIT => format!("TP {amount} ${symbol} ≥${trigger} ({id})"),
        orders::STOP_LOSS => format!("SL {amount} ${symbol} ≤${trigger} ({id})"),
        _ => format!("trail {trigger}% ${symbol} ({id})"),
    }
}

pub fn describe_dca(plan: &DcaPlan) -> String {
    format!(
        "DCA ${} {}/{} every {} ({})",
        plan.symbol,
        plan.buys_done,
        plan.buys_total,
        every(plan.interval_secs as u64),
        short_id(plan.id)
    )
}

fn every(secs: u64) -> String {
    match secs {
        s if s % 86_400 == 0 => format!("{}d", s / 86_400),
        s if s % 3600 == 0 => format!("{}h", s / 3600),
        s => format!("{}m", s / 60),
    }
}

/// 1500000 -> "1.5M".
fn compact(value: Decimal) -> String {
    let v = value.to_f64().unwrap_or_default();
    match v {
        v if v >= 1e9 => format!("{}B", (v / 1e9 * 100.0).round() / 100.0),
        v if v >= 1e6 => format!("{}M", (v / 1e6 * 100.0).round() / 100.0),
        v if v >= 1e3 => format!("{}K", (v / 1e3 * 100.0).round() / 100.0),
        v => v.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn order(kind: &str, trigger: i64, side: Option<PerpSide>, peak: Option<i64>) -> PendingOrder {
        PendingOrder {
            id: Uuid::nil(),
            user_id: Uuid::nil(),
            post_id: None,
            kind: kind.into(),
            asset: "m".into(),
            symbol: "X".into(),
            venue: None,
            side,
            amount: None,
            trigger: Decimal::from(trigger),
            peak: peak.map(Decimal::from),
            take_profit: None,
            stop_loss: None,
            slippage_bps: None,
            group_id: None,
            status: "active".into(),
            expires_at: Utc::now(),
            created_at: Utc::now(),
        }
    }

    #[test]
    fn triggers_compare_in_the_right_direction() {
        let d = Decimal::from;
        assert!(is_triggered(&order(orders::LIMIT_BUY, 10, None, None), d(10)));
        assert!(!is_triggered(&order(orders::LIMIT_BUY, 10, None, None), d(11)));
        assert!(is_triggered(&order(orders::MCAP_BUY, 1000, None, None), d(1000)));
        assert!(!is_triggered(&order(orders::MCAP_BUY, 1000, None, None), d(999)));
        assert!(is_triggered(&order(orders::TAKE_PROFIT, 20, None, None), d(21)));
        assert!(!is_triggered(&order(orders::TAKE_PROFIT, 20, None, None), d(19)));
        assert!(is_triggered(&order(orders::STOP_LOSS, 5, None, None), d(4)));
        assert!(!is_triggered(&order(orders::STOP_LOSS, 5, None, None), d(6)));
    }

    #[test]
    fn trailing_stops_follow_the_peak_both_ways() {
        let d = Decimal::from;
        // Long, 10% trail, peak 100: 91 holds, 90 fires; a new high moves the line up.
        let long = order(orders::TRAILING_STOP, 10, Some(PerpSide::Long), Some(100));
        assert!(!is_triggered(&long, d(91)));
        assert!(is_triggered(&long, d(90)));
        assert_eq!(next_peak(PerpSide::Long, d(100), d(120)), d(120));
        assert!(!is_triggered(&long, d(120)));
        // Short, 10% trail, low 100: 109 holds, 110 fires.
        let short = order(orders::TRAILING_STOP, 10, Some(PerpSide::Short), Some(100));
        assert!(!is_triggered(&short, d(109)));
        assert!(is_triggered(&short, d(110)));
        assert_eq!(next_peak(PerpSide::Short, d(100), d(80)), d(80));
    }

    fn plan(done: i32, total: i32, fails: i32) -> DcaPlan {
        DcaPlan {
            id: Uuid::nil(),
            user_id: Uuid::nil(),
            post_id: None,
            mint: "m".into(),
            symbol: "X".into(),
            sol_per_buy: Decimal::ONE,
            buys_total: total,
            buys_done: done,
            interval_secs: 3600,
            next_at: Utc::now(),
            fails,
            status: "running".into(),
            created_at: Utc::now(),
        }
    }

    #[test]
    fn dca_finishes_and_stops_after_three_fails_in_a_row() {
        assert_eq!(dca_next(&plan(1, 4, 0), true), ("active", 2, 0));
        assert_eq!(dca_next(&plan(3, 4, 0), true), ("done", 4, 0));
        assert_eq!(dca_next(&plan(1, 4, 1), false), ("active", 1, 2));
        assert_eq!(dca_next(&plan(1, 4, 2), false), ("failed", 1, 3));
        assert_eq!(dca_next(&plan(1, 4, 2), true), ("active", 2, 0));
    }

    #[test]
    fn ids_and_numbers_read_short() {
        assert_eq!(short_id(Uuid::parse_str("3f2a0000-0000-0000-0000-000000000000").unwrap()), "3F2A");
        assert_eq!(compact(Decimal::from(1_500_000)), "1.5M");
        assert_eq!(compact(Decimal::from(2_000_000_000u64)), "2B");
        assert_eq!(every(3600), "1h");
        assert_eq!(every(300), "5m");
    }
}
