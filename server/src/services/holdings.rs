//! The wallet's live value: SOL + tokens (CoinGecko prices), perps collateral.

use std::collections::HashMap;

use anyhow::Result;
use serde::Serialize;

use crate::clients::coingecko::{TokenMeta, TokenQuote};
use crate::clients::solana_rpc::TokenHolding;
use crate::repo::users::User;
use crate::repo::wallets::Wallet;
use crate::clients::coingecko_onchain::WalletPnl;
use crate::services::{perps, wallets};
use crate::state::AppState;

pub const SOL_MINT: &str = "So11111111111111111111111111111111111111112";
const SYSTEM_PROGRAM: &str = "11111111111111111111111111111111";
#[cfg(test)]
const TOKEN_PROGRAM: &str = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const SOL_DECIMALS: u8 = 9;

#[derive(Debug, Serialize)]
pub struct Holdings {
    pub total_usd: f64,
    /// `None` when the venue couldn't be read right now (never a guess).
    pub perps_collateral_usd: Option<f64>,
    /// CoinGecko cost-basis PnL; `None` when unavailable.
    pub pnl: Option<PnlTotals>,
    pub tokens: Vec<TokenRow>,
}

#[derive(Debug, Serialize)]
pub struct PnlTotals {
    pub realized_usd: Option<f64>,
    pub unrealized_usd: Option<f64>,
}

#[derive(Debug, Serialize)]
pub struct TokenRow {
    pub mint: String,
    pub symbol: String,
    pub name: String,
    pub image: Option<String>,
    pub balance: f64,
    pub decimals: u8,
    pub token_program: String,
    pub price_usd: f64,
    pub change_24h: Option<f64>,
    pub value_usd: f64,
    pub avg_buy_usd: Option<f64>,
    pub realized_pnl_usd: Option<f64>,
    pub unrealized_pnl_usd: Option<f64>,
}

pub async fn load(state: &AppState, user: &User, wallet: &Wallet) -> Result<Holdings> {
    let (tokens, perps, pnl) = tokio::join!(
        wallet_tokens(state, &wallet.address),
        perps::setup::accounts(state, user),
        wallets::pnl(state, &wallet.address),
    );
    let mut tokens = tokens?;
    let pnl = pnl.inspect_err(|error| tracing::warn!("wallet pnl unavailable: {error:#}")).ok();
    if let Some(pnl) = &pnl {
        attach_pnl(&mut tokens, pnl);
    }
    let perps_collateral_usd = perps.ok().map(|accounts| accounts.iter().filter_map(|a| a.equity_usd).fold(0.0, |a, b| a + b));
    // fold from +0.0: an empty f64 `sum` is -0.0.
    let total_usd = tokens.iter().map(|t| t.value_usd).fold(0.0, |a, b| a + b)
        + perps_collateral_usd.unwrap_or_default();
    let pnl = pnl.map(|p| PnlTotals { realized_usd: p.total_realized_pnl_usd, unrealized_usd: p.total_unrealized_pnl_usd });
    Ok(Holdings { total_usd, perps_collateral_usd, pnl, tokens })
}

fn attach_pnl(rows: &mut [TokenRow], pnl: &WalletPnl) {
    for row in rows {
        if let Some(stats) = pnl.token_stats.iter().find(|s| s.address == row.mint) {
            row.avg_buy_usd = stats.average_buy_price_usd;
            row.realized_pnl_usd = stats.realized_pnl_usd;
            row.unrealized_pnl_usd = stats.unrealized_pnl_usd;
        }
    }
}

async fn wallet_tokens(state: &AppState, address: &str) -> Result<Vec<TokenRow>> {
    let (lamports, tokens) = tokio::try_join!(state.rpc.balance(address), state.rpc.token_accounts(address))?;
    let mints: Vec<String> = std::iter::once(SOL_MINT.to_owned())
        .chain(tokens.iter().map(|t| t.mint.clone()))
        .collect();
    let (quotes, metas) = tokio::try_join!(state.coingecko.token_quotes(&mints), state.coingecko.token_meta(&mints))?;
    Ok(token_rows(lamports, &tokens, &quotes, &metas))
}

/// SOL first (always), then priced tokens by value. Unpriced tokens are left out.
fn token_rows(
    lamports: u64,
    tokens: &[TokenHolding],
    quotes: &HashMap<String, TokenQuote>,
    metas: &HashMap<String, TokenMeta>,
) -> Vec<TokenRow> {
    let sol = TokenHolding {
        mint: SOL_MINT.into(),
        raw: lamports,
        decimals: SOL_DECIMALS,
        program: SYSTEM_PROGRAM.into(),
    };
    let row = |h: &TokenHolding| {
        let quote = quotes.get(&h.mint)?;
        let is_sol = h.mint == SOL_MINT;
        let meta = metas.get(&h.mint);
        let balance = h.raw as f64 / 10f64.powi(h.decimals.into());
        Some(TokenRow {
            mint: h.mint.clone(),
            symbol: if is_sol { "SOL".into() } else { meta?.symbol.clone() },
            name: if is_sol { "Solana".into() } else { meta?.name.clone() },
            image: meta.and_then(|m| m.image.clone()),
            balance,
            decimals: h.decimals,
            token_program: h.program.clone(),
            price_usd: quote.price_usd,
            change_24h: quote.change_24h,
            value_usd: balance * quote.price_usd,
            avg_buy_usd: None,
            realized_pnl_usd: None,
            unrealized_pnl_usd: None,
        })
    };
    let mut rows: Vec<TokenRow> = tokens.iter().filter(|t| t.mint != SOL_MINT).filter_map(row).collect();
    rows.sort_by(|a, b| b.value_usd.total_cmp(&a.value_usd));
    row(&sol).into_iter().chain(rows).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn holding(mint: &str, raw: u64, decimals: u8) -> TokenHolding {
        TokenHolding { mint: mint.into(), raw, decimals, program: TOKEN_PROGRAM.into() }
    }

    fn meta(symbol: &str) -> TokenMeta {
        TokenMeta { symbol: symbol.into(), name: symbol.into(), image: None }
    }

    #[test]
    fn sol_first_then_by_value_and_unpriced_dropped() {
        let tokens = vec![holding("Cheap", 1_000_000, 6), holding("Rich", 2_000_000_000, 9), holding("Unpriced", 5, 0)];
        let quotes = HashMap::from([
            (SOL_MINT.to_string(), TokenQuote { price_usd: 100.0, change_24h: Some(2.0) }),
            ("Cheap".to_string(), TokenQuote { price_usd: 0.5, change_24h: None }),
            ("Rich".to_string(), TokenQuote { price_usd: 10.0, change_24h: Some(-1.0) }),
        ]);
        let metas = HashMap::from([("Cheap".to_string(), meta("CHP")), ("Rich".to_string(), meta("RCH"))]);

        let rows = token_rows(1_500_000_000, &tokens, &quotes, &metas);

        let summary: Vec<(&str, f64, f64)> = rows.iter().map(|r| (r.symbol.as_str(), r.balance, r.value_usd)).collect();
        assert_eq!(summary, [("SOL", 1.5, 150.0), ("RCH", 2.0, 20.0), ("CHP", 1.0, 0.5)]);
        assert_eq!(rows[0].token_program, SYSTEM_PROGRAM);
        assert_eq!((rows[0].decimals, rows[1].decimals), (9, 9));
    }

    #[test]
    fn sol_row_shows_even_when_empty() {
        let quotes = HashMap::from([(SOL_MINT.to_string(), TokenQuote { price_usd: 100.0, change_24h: None })]);
        let rows = token_rows(0, &[], &quotes, &HashMap::new());
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].value_usd, 0.0);
    }
}
