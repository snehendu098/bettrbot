//! Helius Enhanced Transactions: the wallet's plain SOL and token transfers, for activity.

use anyhow::{Context as _, Result};
use serde_json::Value;

const API_URL: &str = "https://api-mainnet.helius-rpc.com/v0/addresses";
const LAMPORTS_PER_SOL: f64 = 1e9;
pub const PHOENIX_PROGRAM: &str = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";

/// What a wallet tx was, beyond its main movement.
#[derive(Debug, Clone, PartialEq)]
pub enum Context {
    /// A plain transfer in or out.
    Plain,
    /// Touches Phoenix: a deposit (send), withdrawal (receive) or account setup (SOL rent).
    Phoenix,
    /// The movement is what was paid; this is what came back.
    Swap { received_mint: Option<String>, received: f64 },
}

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
    pub context: Context,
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
    Some(format!("{API_URL}/{wallet}/transactions?api-key={key}&limit=100"))
}

/// One item per plain transfer, Phoenix tx or swap: its token movement if any, else its SOL
/// movement (for swaps, what was paid). Other tx types are left out.
pub fn parse_transfers(wallet: &str, txs: &[Value]) -> Vec<Transfer> {
    txs.iter().filter_map(|tx| parse_one(wallet, tx)).collect()
}

fn parse_one(wallet: &str, tx: &Value) -> Option<Transfer> {
    let touches_phoenix = tx["instructions"]
        .as_array()
        .is_some_and(|ixs| ixs.iter().any(|ix| ix["programId"] == PHOENIX_PROGRAM));
    let (direction, mint, amount, context) = if touches_phoenix {
        let (direction, mint, amount) = token_move(wallet, tx).or_else(|| sol_move(wallet, tx))?;
        (direction, mint, amount, Context::Phoenix)
    } else if tx["type"] == "SWAP" {
        let (paid_mint, paid) = moves(wallet, tx, Direction::Send)?;
        let (received_mint, received) = moves(wallet, tx, Direction::Receive)?;
        (Direction::Send, paid_mint, paid, Context::Swap { received_mint, received })
    } else if tx["type"] == "TRANSFER" {
        let (direction, mint, amount) = token_move(wallet, tx).or_else(|| sol_move(wallet, tx))?;
        (direction, mint, amount, Context::Plain)
    } else {
        return None;
    };
    Some(Transfer {
        signature: tx["signature"].as_str()?.to_owned(),
        at: tx["timestamp"].as_i64()?,
        direction,
        mint,
        amount,
        context,
    })
}

/// A swap leg in `want` direction: its token if any, else its SOL.
fn moves(wallet: &str, tx: &Value, want: Direction) -> Option<(Option<String>, f64)> {
    let token = tx["tokenTransfers"].as_array().into_iter().flatten().find_map(|t| {
        (direction(wallet, &t["fromUserAccount"], &t["toUserAccount"])? == want)
            .then(|| Some((Some(t["mint"].as_str()?.to_owned()), t["tokenAmount"].as_f64().filter(|a| *a > 0.0)?)))
            .flatten()
    });
    token.or_else(|| {
        let (direction, _, amount) = sol_move_in(wallet, tx, want)?;
        (direction == want).then_some((None, amount))
    })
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
    sol_moves(wallet, tx, None)
}

fn sol_move_in(wallet: &str, tx: &Value, want: Direction) -> Option<(Direction, Option<String>, f64)> {
    sol_moves(wallet, tx, Some(want))
}

fn sol_moves(wallet: &str, tx: &Value, want: Option<Direction>) -> Option<(Direction, Option<String>, f64)> {
    tx["nativeTransfers"]
        .as_array()?
        .iter()
        .filter_map(|t| {
            let direction = direction(wallet, &t["fromUserAccount"], &t["toUserAccount"])?;
            Some((direction, t["amount"].as_u64().filter(|a| *a > 0)?))
        })
        .filter(|(direction, _)| want.is_none_or(|w| w == *direction))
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
            Transfer { signature: "s1".into(), at: 1_765_000_000, direction: Direction::Receive, mint: None, amount: 1.5, context: Context::Plain },
            Transfer { signature: "s2".into(), at: 1_765_000_000, direction: Direction::Send, mint: Some(USDC.into()), amount: 12.5, context: Context::Plain },
        ]);
    }

    #[test]
    fn skips_unrelated_self_and_unknown_txs() {
        let mut other = tx("s3", json!([{"fromUserAccount": ME, "toUserAccount": "Pool", "amount": 5}]), json!([]));
        other["type"] = json!("NFT_SALE");
        let txs = vec![
            other,
            tx("s4", json!([{"fromUserAccount": "A", "toUserAccount": "B", "amount": 9}]), json!([])),
            tx("s5", json!([{"fromUserAccount": ME, "toUserAccount": ME, "amount": 9}]), json!([])),
            json!({"garbage": true}),
        ];
        assert!(parse_transfers(ME, &txs).is_empty());
    }

    #[test]
    fn phoenix_txs_are_tagged_with_their_main_movement() {
        let mut deposit = tx("p1", json!([]), json!([{"fromUserAccount": ME, "toUserAccount": "Vault", "mint": USDC, "tokenAmount": 12.0}]));
        deposit["type"] = json!("UNKNOWN");
        deposit["instructions"] = json!([{"programId": PHOENIX_PROGRAM}]);
        let mut setup = tx("p2", json!([{"fromUserAccount": ME, "toUserAccount": "Trader", "amount": 14_132_000u64}]), json!([]));
        setup["type"] = json!("UNKNOWN");
        setup["instructions"] = json!([{"programId": "ComputeBudget111111111111111111111111111111"}, {"programId": PHOENIX_PROGRAM}]);
        let parsed = parse_transfers(ME, &[deposit, setup]);
        assert_eq!((parsed[0].context.clone(), parsed[0].direction, parsed[0].amount), (Context::Phoenix, Direction::Send, 12.0));
        assert_eq!((parsed[1].context.clone(), parsed[1].mint.clone(), parsed[1].amount), (Context::Phoenix, None, 0.014132));
    }

    #[test]
    fn swaps_record_what_was_paid_and_received() {
        let mut swap = tx("w1", json!([{"fromUserAccount": ME, "toUserAccount": "Pool", "amount": 10_000_000u64}]),
            json!([{"fromUserAccount": "Pool", "toUserAccount": ME, "mint": USDC, "tokenAmount": 0.55}]));
        swap["type"] = json!("SWAP");
        let parsed = parse_transfers(ME, &[swap]);
        assert_eq!(parsed.len(), 1);
        assert_eq!((parsed[0].direction, parsed[0].mint.clone(), parsed[0].amount), (Direction::Send, None, 0.01));
        assert_eq!(parsed[0].context, Context::Swap { received_mint: Some(USDC.into()), received: 0.55 });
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
        assert_eq!(url, "https://api-mainnet.helius-rpc.com/v0/addresses/Wallet/transactions?api-key=abc123&limit=100");
        assert!(transactions_url("https://api.mainnet-beta.solana.com", "Wallet").is_none());
    }
}
