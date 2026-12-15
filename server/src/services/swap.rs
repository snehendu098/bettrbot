//! Token ⇄ token swaps the user signs in the web app (no bot, no fee): Jupiter route, unsigned tx.

use std::str::FromStr;

use anyhow::Context;
use rust_decimal::Decimal;
use rust_decimal::prelude::ToPrimitive;
use serde::Serialize;
use solana_address::Address;

use crate::clients::jupiter::BuildParams;
use crate::clients::solana_rpc::TokenHolding;
use crate::error::{AppError, AppResult};
use crate::services::spot::{self, SpotError, WSOL_MINT, tx};
use crate::state::AppState;

pub const USDC_MINT: &str = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SLIPPAGE_BPS: u16 = 50;
const SOL_DECIMALS: u8 = 9;
/// Left in the wallet when selling SOL: network fee, token account rent, bot fees later.
const SOL_RESERVE_LAMPORTS: u64 = 5_000_000;

#[derive(Debug, Serialize)]
pub struct SwapQuote {
    pub from_mint: String,
    pub to_mint: String,
    pub in_amount: f64,
    pub out_amount: f64,
    /// Least the user receives after slippage.
    pub min_out: f64,
    pub to_decimals: u8,
    /// Unsigned base64 transaction for the user's wallet to sign and send.
    pub transaction: String,
}

pub async fn build(state: &AppState, taker: &str, from: &str, to: &str, amount: Decimal) -> AppResult<SwapQuote> {
    if from == to {
        return Err(AppError::BadRequest("pick two different tokens".into()));
    }
    let holdings = state.rpc.token_accounts(taker).await?;
    let (balance, from_decimals) = match from {
        WSOL_MINT => (state.rpc.balance(taker).await?, SOL_DECIMALS),
        mint => held(&holdings, mint).map(|h| (h.raw, h.decimals)).ok_or_else(|| AppError::BadRequest("you don't hold that token".into()))?,
    };
    let raw = to_raw(amount, from_decimals).ok_or_else(|| AppError::BadRequest("enter an amount above 0".into()))?;
    check_balance(from, raw, balance).map_err(AppError::BadRequest)?;
    let to_decimals = decimals(state, &holdings, to).await?;

    let params = BuildParams { input_mint: from, output_mint: to, amount: raw, taker, slippage_bps: SLIPPAGE_BPS, dexes: &[] };
    let route = state.jupiter.build(&params).await.map_err(|_| AppError::BadRequest("no route right now, try again".into()))?;
    let taker = Address::from_str(taker).context("wallet address is invalid")?;
    let no_fee = tx::Fee { treasury: taker, lamports: 0 };
    let transaction = spot::compile_simulated(state, &route, &taker, &no_fee).await.map_err(|e| match e {
        SpotError::WouldFail(_) => AppError::BadRequest("swap would fail onchain, try a smaller amount".into()),
        other => AppError::Internal(other.into()),
    })?;
    Ok(SwapQuote {
        from_mint: from.to_owned(),
        to_mint: to.to_owned(),
        in_amount: to_ui(route.in_amount, from_decimals),
        out_amount: to_ui(route.out_amount, to_decimals),
        min_out: to_ui(route.other_amount_threshold, to_decimals),
        to_decimals,
        transaction,
    })
}

fn held<'a>(holdings: &'a [TokenHolding], mint: &str) -> Option<&'a TokenHolding> {
    holdings.iter().find(|h| h.mint == mint)
}

/// Decimals of the output mint: from the wallet if held, else CoinGecko's onchain data.
async fn decimals(state: &AppState, holdings: &[TokenHolding], mint: &str) -> AppResult<u8> {
    if mint == WSOL_MINT {
        return Ok(SOL_DECIMALS);
    }
    if let Some(h) = held(holdings, mint) {
        return Ok(h.decimals);
    }
    let info = state.coingecko.token_info(mint).await.map_err(|_| AppError::BadRequest("unknown token".into()))?;
    Ok(info.decimals)
}

fn to_raw(amount: Decimal, decimals: u8) -> Option<u64> {
    let scaled = amount.checked_mul(Decimal::from(10u64.checked_pow(decimals.into())?))?;
    (scaled.fract().is_zero() && scaled > Decimal::ZERO).then(|| scaled.to_u64()).flatten()
}

fn to_ui(raw: u64, decimals: u8) -> f64 {
    raw as f64 / 10f64.powi(decimals.into())
}

fn check_balance(from: &str, raw: u64, balance: u64) -> Result<(), String> {
    match from {
        WSOL_MINT if raw.saturating_add(SOL_RESERVE_LAMPORTS) > balance => {
            Err("not enough SOL: keep ~0.005 SOL for fees".into())
        }
        WSOL_MINT => Ok(()),
        _ if raw > balance => Err("not enough balance".into()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dec(v: &str) -> Decimal {
        v.parse().unwrap()
    }

    #[test]
    fn amounts_convert_to_base_units_per_decimals() {
        assert_eq!(to_raw(dec("0.05"), 9), Some(50_000_000));
        assert_eq!(to_raw(dec("14"), 6), Some(14_000_000));
        assert_eq!(to_raw(dec("0.0000001"), 6), None);
        assert_eq!(to_raw(dec("-1"), 9), None);
        assert_eq!(to_ui(1_500, 3), 1.5);
    }

    #[test]
    fn sol_swaps_keep_a_reserve_for_fees_and_rent() {
        assert!(check_balance(WSOL_MINT, 50_000_000, 60_000_000).is_ok());
        assert!(check_balance(WSOL_MINT, 58_000_000, 60_000_000).is_err());
        assert!(check_balance(USDC_MINT, 14_000_000, 14_000_000).is_ok());
        assert!(check_balance(USDC_MINT, 14_000_001, 14_000_000).is_err());
    }
}
