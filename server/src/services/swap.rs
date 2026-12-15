//! SOL ⇄ USDC swaps the user signs in the web app (no bot, no fee): Jupiter route, unsigned tx.

use std::str::FromStr;

use anyhow::Context;
use rust_decimal::Decimal;
use rust_decimal::prelude::ToPrimitive;
use serde::{Deserialize, Serialize};
use solana_address::Address;

use crate::clients::jupiter::BuildParams;
use crate::error::{AppError, AppResult};
use crate::services::spot::{self, SpotError, WSOL_MINT, tx};
use crate::state::AppState;

pub const USDC_MINT: &str = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SLIPPAGE_BPS: u16 = 50;
/// Left in the wallet on SOL → USDC: network fee, USDC account rent, bot fees later.
const SOL_RESERVE_LAMPORTS: u64 = 5_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Asset {
    Sol,
    Usdc,
}

impl Asset {
    fn mint(self) -> &'static str {
        match self {
            Self::Sol => WSOL_MINT,
            Self::Usdc => USDC_MINT,
        }
    }

    fn decimals(self) -> u32 {
        match self {
            Self::Sol => 9,
            Self::Usdc => 6,
        }
    }

    fn other(self) -> Self {
        match self {
            Self::Sol => Self::Usdc,
            Self::Usdc => Self::Sol,
        }
    }
}

#[derive(Debug, Serialize)]
pub struct SwapQuote {
    pub from: Asset,
    pub to: Asset,
    pub in_amount: f64,
    pub out_amount: f64,
    /// Least the user receives after slippage.
    pub min_out: f64,
    /// Unsigned base64 transaction for the user's wallet to sign and send.
    pub transaction: String,
}

pub async fn build(state: &AppState, taker: &str, from: Asset, amount: Decimal) -> AppResult<SwapQuote> {
    let raw = to_raw(from, amount).ok_or_else(|| AppError::BadRequest("enter an amount above 0".into()))?;
    let balance = match from {
        Asset::Sol => state.rpc.balance(taker).await?,
        Asset::Usdc => state
            .rpc
            .token_accounts(taker)
            .await?
            .iter()
            .find(|h| h.mint == USDC_MINT)
            .map_or(0, |h| h.raw),
    };
    check_balance(from, raw, balance).map_err(AppError::BadRequest)?;

    let to = from.other();
    let params = BuildParams {
        input_mint: from.mint(),
        output_mint: to.mint(),
        amount: raw,
        taker,
        slippage_bps: SLIPPAGE_BPS,
        dexes: &[],
    };
    let route = state.jupiter.build(&params).await.map_err(|_| AppError::BadRequest("no route right now, try again".into()))?;
    let taker = Address::from_str(taker).context("wallet address is invalid")?;
    let no_fee = tx::Fee { treasury: taker, lamports: 0 };
    let transaction = spot::compile_simulated(state, &route, &taker, &no_fee).await.map_err(|e| match e {
        SpotError::WouldFail(_) => AppError::BadRequest("swap would fail onchain, try a smaller amount".into()),
        other => AppError::Internal(other.into()),
    })?;
    Ok(SwapQuote {
        from,
        to,
        in_amount: to_ui(from, route.in_amount),
        out_amount: to_ui(to, route.out_amount),
        min_out: to_ui(to, route.other_amount_threshold),
        transaction,
    })
}

fn to_raw(asset: Asset, amount: Decimal) -> Option<u64> {
    let scaled = amount.checked_mul(Decimal::from(10u64.pow(asset.decimals())))?;
    (scaled.fract().is_zero() && scaled > Decimal::ZERO).then(|| scaled.to_u64()).flatten()
}

fn to_ui(asset: Asset, raw: u64) -> f64 {
    raw as f64 / 10f64.powi(asset.decimals() as i32)
}

fn check_balance(asset: Asset, raw: u64, balance: u64) -> Result<(), String> {
    match asset {
        Asset::Sol if raw.saturating_add(SOL_RESERVE_LAMPORTS) > balance => {
            Err("not enough SOL: keep ~0.005 SOL for fees".into())
        }
        Asset::Usdc if raw > balance => Err("not enough USDC".into()),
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
    fn amounts_convert_to_base_units_per_asset() {
        assert_eq!(to_raw(Asset::Sol, dec("0.05")), Some(50_000_000));
        assert_eq!(to_raw(Asset::Usdc, dec("14")), Some(14_000_000));
        assert_eq!(to_raw(Asset::Usdc, dec("0.0000001")), None);
        assert_eq!(to_raw(Asset::Sol, dec("-1")), None);
    }

    #[test]
    fn sol_swaps_keep_a_reserve_for_fees_and_rent() {
        assert!(check_balance(Asset::Sol, 50_000_000, 60_000_000).is_ok());
        assert!(check_balance(Asset::Sol, 58_000_000, 60_000_000).is_err());
        assert!(check_balance(Asset::Usdc, 14_000_000, 14_000_000).is_ok());
        assert!(check_balance(Asset::Usdc, 14_000_001, 14_000_000).is_err());
    }
}
