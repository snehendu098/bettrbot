use serde::Serialize;

use crate::error::{AppError, AppResult};
use crate::repo::users::User;
use crate::repo::wallets::Wallet;
use crate::repo::{rules, users, wallets};
use crate::state::AppState;

#[derive(Serialize)]
pub struct Account {
    pub x_username: String,
    pub wallet_address: Option<String>,
    pub bot_signer_enabled: bool,
}

impl Account {
    fn new(user: &User, wallet: Option<&Wallet>) -> Self {
        Self {
            x_username: user.x_username.clone(),
            wallet_address: wallet.map(|w| w.address.clone()),
            bot_signer_enabled: wallet.is_some_and(|w| w.bot_signer_enabled),
        }
    }
}

/// Mirrors the Privy user (X identity + embedded Solana wallet) into our database.
pub async fn sync(state: &AppState, privy_did: &str) -> AppResult<Account> {
    let privy_user = state.privy.get_user(privy_did).await?;
    let mut tx = state.db.begin().await?;

    let user = users::upsert(
        &mut *tx,
        &privy_user.did,
        &privy_user.x_user_id,
        &privy_user.x_username,
    )
    .await
    .map_err(|e| unique_violation_to_conflict(e, "this X account is linked to another login"))?;
    let wallet = match &privy_user.solana_wallet {
        Some(w) => Some(wallets::upsert(&mut *tx, user.id, &w.id, &w.address).await?),
        None => None,
    };
    rules::ensure_defaults(&mut *tx, user.id).await?;

    tx.commit().await?;
    Ok(Account::new(&user, wallet.as_ref()))
}

pub async fn get(state: &AppState, user: &User) -> AppResult<Account> {
    let wallet = wallets::find_by_user(&state.db, user.id).await?;
    Ok(Account::new(user, wallet.as_ref()))
}

/// Trusts nothing from the client: checks on Privy that our signer, bound to this user's
/// policy, is actually attached to their wallet.
pub async fn enable_bot_signer(state: &AppState, user: &User) -> AppResult<Account> {
    let wallet = wallets::find_by_user(&state.db, user.id)
        .await?
        .ok_or(AppError::NotFound("wallet"))?;
    let policy_id = rules::get(&state.db, user.id)
        .await?
        .and_then(|r| r.privy_policy_id)
        .ok_or_else(|| {
            AppError::BadRequest("save trading rules before enabling the bot signer".into())
        })?;
    let signer_id = state
        .privy
        .signer_id()
        .ok_or_else(|| anyhow::anyhow!("PRIVY_SIGNER_ID not configured"))?;

    let signers = state.privy.wallet_signers(&wallet.privy_wallet_id).await?;
    let is_granted = signers
        .iter()
        .any(|s| s.signer_id == signer_id && s.override_policy_ids.contains(&policy_id));
    if !is_granted {
        return Err(AppError::BadRequest(
            "bot signer with your trading policy is not attached to your wallet".into(),
        ));
    }

    wallets::set_bot_signer_enabled(&state.db, user.id, true).await?;
    get(state, user).await
}

pub async fn disable_bot_signer(state: &AppState, user: &User) -> AppResult<Account> {
    wallets::set_bot_signer_enabled(&state.db, user.id, false).await?;
    get(state, user).await
}

fn unique_violation_to_conflict(error: sqlx::Error, message: &str) -> AppError {
    match error.as_database_error() {
        Some(db_error) if db_error.is_unique_violation() => AppError::Conflict(message.into()),
        _ => error.into(),
    }
}
