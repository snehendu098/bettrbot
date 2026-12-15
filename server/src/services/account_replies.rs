//! Read-only replies: `bal`, `pos`, `pnl`, `orders`, `help`. Nothing is signed.

use anyhow::{Context, Result};
use uuid::Uuid;

use crate::repo::{orders, users, wallets};
use crate::services::intent::AccountQuery;
use crate::services::{holdings, perps, replies};
use crate::state::AppState;

const TOP_TOKENS: usize = 3;
pub const HELP: &str = "s b BONK 0.1 or $10 · s s BONK 50%/all · lim/mc/tp/sl/slip2% · p l SOL 20 3x tp+20% sl-10% ts3% · p c SOL · d b BONK 1 4 1h · copy 0.5x · bal pos pnl orders";

pub async fn reply(state: &AppState, user_id: Uuid, query: AccountQuery) -> Result<String> {
    if query == AccountQuery::Help {
        return Ok(HELP.to_owned());
    }
    let user = users::find(&state.db, user_id).await?.context("user gone")?;
    let wallet = wallets::find_by_user(&state.db, user_id).await?.context("no wallet yet, open the bettr app")?;
    let text = match query {
        AccountQuery::Balance => {
            let holdings = holdings::load(state, &user, &wallet).await?;
            let mut tokens = holdings.tokens;
            tokens.sort_by(|a, b| b.value_usd.total_cmp(&a.value_usd));
            let top: Vec<String> =
                tokens.iter().take(TOP_TOKENS).map(|t| format!("${} ${:.2}", t.symbol, t.value_usd)).collect();
            format!("Balance ${:.2}: {}.", holdings.total_usd, top.join(", "))
        }
        AccountQuery::Positions => {
            let accounts = perps::setup::accounts(state, &user).await.map_err(|e| anyhow::anyhow!("{e}"))?;
            let rows: Vec<String> = accounts
                .iter()
                .flat_map(|a| a.positions.iter().map(move |p| (a.venue, p)))
                .map(|(venue, p)| format!("${} {:?} {} on {}, PnL ${:.2}", p.symbol, p.side, p.size, venue.name(), p.u_pnl))
                .collect();
            if rows.is_empty() { "No open perp positions.".to_owned() } else { format!("{}.", rows.join("; ")) }
        }
        AccountQuery::Pnl => {
            let pnl = crate::services::wallets::pnl(state, &wallet.address).await?;
            let usd = |v: Option<f64>| v.map_or("n/a".to_owned(), |v| format!("${v:.2}"));
            format!(
                "PnL: realized {}, unrealized {}.",
                usd(pnl.total_realized_pnl_usd),
                usd(pnl.total_unrealized_pnl_usd)
            )
        }
        AccountQuery::Orders => {
            let (pending, plans) = tokio::try_join!(
                orders::active_for_user(&state.db, user_id),
                orders::active_dca_for_user(&state.db, user_id)
            )?;
            let mut rows: Vec<String> = pending.iter().map(crate::services::orders::describe).collect();
            rows.extend(plans.iter().map(crate::services::orders::describe_dca));
            if rows.is_empty() { "No waiting orders.".to_owned() } else { format!("{}.", rows.join("; ")) }
        }
        AccountQuery::Help => HELP.to_owned(),
    };
    Ok(replies::clip(text))
}
