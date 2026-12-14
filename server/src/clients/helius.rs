//! Helius Enhanced Transactions: the wallet's plain SOL and token transfers, for activity.

use anyhow::{Context, Result};
use serde_json::Value;

const API_URL: &str = "https://api-mainnet.helius-rpc.com/v0/addresses";
const LAMPORTS_PER_SOL: f64 = 1e9;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Direction {
    Send,
    Receive,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Transfer {
    pub signature: String,
    /// Unix seconds.
    pub at: i64,
    pub direction: Direction,
    /// `None` for SOL.
    pub mint: Option<String>,
    /// Whole tokens.
    pub amount: f64,
}

/// Latest transfers touching `wallet`. Needs a Helius `SOLANA_RPC_URL` (its key is reused).
/// ponytail: newest 100 only; page with `before=<signature>` if older history is needed.
pub async fn recent_transfers(http: &reqwest::Client, rpc_url: &str, wallet: &str) -> Result<Vec<Transfer>> {
    let url = transactions_url(rpc_url, wallet).context("SOLANA_RPC_URL is not a Helius URL")?;
    let txs: Vec<Value> = http.get(url).send().await?.error_for_status()?.json().await?;
    Ok(parse_transfers(wallet, &txs))
}

fn transactions_url(rpc_url: &str, wallet: &str) -> Option<String> {
    let url = reqwest::Url::parse(rpc_url).ok()?;
    if !url.host_str()?.ends_with("helius-rpc.com") {
        return None;
    }
    let key = url.query_pairs().find(|(k, _)| k == "api-key")?.1;
    Some(format!("{API_URL}/{wallet}/transactions?api-key={key}&type=TRANSFER&limit=100"))
}

/// One item per transfer tx: its token movement if any, else its SOL movement.
pub fn parse_transfers(wallet: &str, txs: &[Value]) -> Vec<Transfer> {
    txs.iter()
        .filter(|tx| tx["type"] == "TRANSFER")
        .filter_map(|tx| {
            let (direction, mint, amount) = token_move(wallet, tx).or_else(|| sol_move(wallet, tx))?;
            Some(Transfer {
                signature: tx["signature"].as_str()?.to_owned(),
                at: tx["timestamp"].as_i64()?,
                direction,
                mint,
                amount,
            })
        })
        .collect()
}

fn token_move(wallet: &str, tx: &Value) -> Option<(Direction, Option<String>, f64)> {
    tx["tokenTransfers"].as_array()?.iter().find_map(|t| {
        let direction = direction(wallet, &t["fromUserAccount"], &t["toUserAccount"])?;
        let amount = t["tokenAmount"].as_f64().filter(|a| *a > 0.0)?;
        Some((direction, Some(t["mint"].as_str()?.to_owned()), amount))
    })
}

/// The largest SOL movement, so tips and rent top-ups don't stand in for the real transfer.
fn sol_move(wallet: &str, tx: &Value) -> Option<(Direction, Option<String>, f64)> {
    tx["nativeTransfers"]
        .as_array()?
        .iter()
        .filter_map(|t| {
            let direction = direction(wallet, &t["fromUserAccount"], &t["toUserAccount"])?;
            Some((direction, t["amount"].as_u64().filter(|a| *a > 0)?))
        })
        .max_by_key(|(_, lamports)| *lamports)
        .map(|(direction, lamports)| (direction, None, lamports as f64 / LAMPORTS_PER_SOL))
}

fn direction(wallet: &str, from: &Value, to: &Value) -> Option<Direction> {
    match (from.as_str() == Some(wallet), to.as_str() == Some(wallet)) {
        (true, false) => Some(Direction::Send),
        (false, true) => Some(Direction::Receive),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const ME: &str = "MeWallet111";
    const USDC: &str = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

    fn tx(signature: &str, native: serde_json::Value, tokens: serde_json::Value) -> serde_json::Value {
        json!({"signature": signature, "timestamp": 1_765_000_000, "type": "TRANSFER",
               "nativeTransfers": native, "tokenTransfers": tokens})
    }

    #[test]
    fn maps_sol_and_token_transfers_by_direction() {
        let txs = vec![
            tx("s1", json!([{"fromUserAccount": "Other", "toUserAccount": ME, "amount": 1_500_000_000u64}]), json!([])),
            tx("s2", json!([{"fromUserAccount": ME, "toUserAccount": "Other", "amount": 2_039_280}]),
               json!([{"fromUserAccount": ME, "toUserAccount": "Other", "mint": USDC, "tokenAmount": 12.5}])),
        ];
        let transfers = parse_transfers(ME, &txs);
        assert_eq!(transfers, vec![
            Transfer { signature: "s1".into(), at: 1_765_000_000, direction: Direction::Receive, mint: None, amount: 1.5 },
            Transfer { signature: "s2".into(), at: 1_765_000_000, direction: Direction::Send, mint: Some(USDC.into()), amount: 12.5 },
        ]);
    }

    #[test]
    fn skips_unrelated_self_and_non_transfer_txs() {
        let mut swap = tx("s3", json!([{"fromUserAccount": ME, "toUserAccount": "Pool", "amount": 5}]), json!([]));
        swap["type"] = json!("SWAP");
        let txs = vec![
            swap,
            tx("s4", json!([{"fromUserAccount": "A", "toUserAccount": "B", "amount": 9}]), json!([])),
            tx("s5", json!([{"fromUserAccount": ME, "toUserAccount": ME, "amount": 9}]), json!([])),
            json!({"garbage": true}),
        ];
        assert!(parse_transfers(ME, &txs).is_empty());
    }

    #[test]
    fn picks_the_largest_sol_movement_not_a_tip() {
        let txs = vec![tx("s6", json!([
            {"fromUserAccount": ME, "toUserAccount": "Tip", "amount": 6_000},
            {"fromUserAccount": ME, "toUserAccount": "Friend", "amount": 50_000_000u64}]), json!([]))];
        assert_eq!(parse_transfers(ME, &txs)[0].amount, 0.05);
    }

    #[test]
    fn api_url_reuses_the_rpc_key() {
        let url = transactions_url("https://mainnet.helius-rpc.com/?api-key=abc123", "Wallet").unwrap();
        assert_eq!(url, "https://api-mainnet.helius-rpc.com/v0/addresses/Wallet/transactions?api-key=abc123&type=TRANSFER&limit=100");
        assert!(transactions_url("https://api.mainnet-beta.solana.com", "Wallet").is_none());
    }
}
