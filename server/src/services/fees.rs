//! The flat per-trade fee, paid in SOL from the user's wallet to the treasury.

use std::str::FromStr;

use anyhow::{Context, Result};
use rust_decimal::Decimal;
use rust_decimal::prelude::ToPrimitive;
use solana_address::Address;
use solana_hash::Hash;

use crate::repo::wallets::Wallet;
use crate::services::rules::LAMPORTS_PER_SOL;
use crate::services::solana_tx;
use crate::state::AppState;

const FEE_USD: Decimal = Decimal::from_parts(5, 0, 0, false, 2);
pub const MAX_FEE_LAMPORTS: u64 = 2_000_000;

/// The flat USD fee in lamports at the current SOL price, capped.
pub fn fee_lamports(sol_usd: Decimal) -> u64 {
    if sol_usd <= Decimal::ZERO {
        return MAX_FEE_LAMPORTS;
    }
    let lamports = FEE_USD / sol_usd * Decimal::from(LAMPORTS_PER_SOL);
    lamports
        .ceil()
        .to_u64()
        .unwrap_or(MAX_FEE_LAMPORTS)
        .min(MAX_FEE_LAMPORTS)
}

/// Sends the fee as its own sponsored transfer (for trades that settle off the user's wallet,
/// e.g. perps). Returns the transaction signature.
pub async fn charge(state: &AppState, wallet: &Wallet, lamports: u64) -> Result<String> {
    let from = Address::from_str(&wallet.address).context("wallet address is invalid")?;
    let treasury =
        Address::from_str(&state.config.treasury_address).context("TREASURY_ADDRESS is invalid")?;
    let blockhash = Hash::from_str(&state.rpc.latest_blockhash().await?)
        .context("blockhash is invalid")?;
    let transfer = solana_tx::system_transfer(&from, &treasury, lamports);
    let transaction = solana_tx::compile_unsigned(&from, &[transfer], &[], blockhash)?;
    state
        .privy
        .sign_and_send_solana(
            &wallet.privy_wallet_id,
            &transaction,
            &state.config.solana_caip2,
            state.config.sponsor_gas,
        )
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fee_is_five_cents_in_sol_and_capped() {
        assert_eq!(fee_lamports(Decimal::from(50)), 1_000_000);
        assert_eq!(fee_lamports(Decimal::from(5)), MAX_FEE_LAMPORTS);
        assert_eq!(fee_lamports(Decimal::ZERO), MAX_FEE_LAMPORTS);
    }
}
