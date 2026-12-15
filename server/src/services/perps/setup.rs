//! Web-app setup for perps: the user's wallet signs every step, the server keeps only a
//! trade-only delegate key. Phoenix: register (Phoenix co-signs), then `DelegateTrader` to our
//! delegate plus an optional USDC deposit.

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use desk_model::{Decimal, Pubkey, Venue};
use desk_phoenix::tx as phoenix_tx;
use rust_decimal::prelude::FromPrimitive;
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::repo::perps::{self as repo, VenueAccount, VenueAccountStatus};
use crate::repo::users::User;
use crate::repo::wallets;
use crate::services::intent::PerpVenue;
use crate::services::keys::KeySigner;
use crate::state::AppState;

const SIGNATURE_LEN: usize = 64;
const MAX_USDC: u64 = 100_000;
const CONFIRM_ATTEMPTS: u32 = 15;
const CONFIRM_POLL: std::time::Duration = std::time::Duration::from_secs(2);

/// What the app must do next. `transaction` is a base64 unsigned v0 transaction.
#[derive(Serialize)]
#[serde(tag = "step", rename_all = "snake_case")]
pub enum SetupStep {
    /// Sign only (don't send), then POST it to `/perps/phoenix/register`.
    Register { transaction: String },
    /// Sign and send, then POST the signature to `/perps/phoenix/confirm`.
    Delegate { transaction: String },
    Done,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FundsDirection {
    Deposit,
    Withdraw,
}

#[derive(Serialize)]
pub struct VenueAccountView {
    pub venue: PerpVenue,
    pub status: VenueAccountStatus,
    pub delegate: String,
    pub equity_usd: Option<f64>,
    pub available_usd: Option<f64>,
    pub positions: Vec<desk_model::Position>,
    /// Resting orders and TP/SL legs.
    pub open_orders: Vec<desk_model::OpenOrder>,
    /// CoinGecko logo per symbol in `positions` and `open_orders`.
    pub images: std::collections::BTreeMap<String, String>,
}

pub async fn next_step(
    state: &AppState,
    user: &User,
    venue: PerpVenue,
    deposit_usdc: Option<Decimal>,
) -> AppResult<SetupStep> {
    let phoenix = phoenix(state, venue)?;
    let account = ensure_account(state, user, venue).await?;
    if account.status == VenueAccountStatus::Active {
        return Ok(SetupStep::Done);
    }
    let owner = owner(state, user).await?;
    match phoenix.account(&owner).await {
        Err(desk_model::Error::NotOnboarded) => {
            let register = phoenix.prepare_register(&owner).await.map_err(venue_error)?;
            let message = phoenix_tx::message_bytes(&register.message);
            repo::set_pending_message(&state.db, user.id, venue, Some(&message)).await?;
            let transaction = STANDARD.encode(phoenix_tx::unsigned_wire(&register.message));
            Ok(SetupStep::Register { transaction })
        }
        Err(error) => Err(venue_error(error)),
        Ok(_) => {
            let delegate = Pubkey::from_base58(&account.delegate_pubkey).map_err(venue_error)?;
            let deposit = deposit_usdc.map(checked_usdc).transpose()?;
            let wire = phoenix.delegate_tx(&owner, &delegate, deposit).await.map_err(venue_error)?;
            Ok(SetupStep::Delegate { transaction: STANDARD.encode(wire) })
        }
    }
}

/// Forwards the wallet-signed register tx, only if it is exactly the one we issued.
pub async fn register(state: &AppState, user: &User, signed_base64: &str) -> AppResult<SetupStep> {
    let venue = PerpVenue::Phoenix;
    let phoenix = phoenix(state, venue)?;
    let account = repo::account(&state.db, user.id, venue)
        .await?
        .ok_or(AppError::NotFound("Phoenix setup"))?;
    let wire = STANDARD
        .decode(signed_base64)
        .map_err(|_| AppError::BadRequest("transaction is not base64".into()))?;
    let is_issued = account.pending_message.as_deref().is_some_and(|m| message_of(&wire) == Some(m));
    if !is_issued {
        return Err(AppError::BadRequest("not the register transaction we issued".into()));
    }
    let owner = owner(state, user).await?;
    phoenix.send_register_signed(&wire, &owner).await.map_err(venue_error)?;
    repo::set_pending_message(&state.db, user.id, venue, None).await?;
    next_step(state, user, venue, None).await
}

/// Activates the venue once the user's `DelegateTrader` tx landed for our delegate.
pub async fn confirm(state: &AppState, user: &User, signature: &str) -> AppResult<SetupStep> {
    let venue = PerpVenue::Phoenix;
    let phoenix = phoenix(state, venue)?;
    let account = repo::account(&state.db, user.id, venue)
        .await?
        .ok_or(AppError::NotFound("Phoenix setup"))?;
    let owner = owner(state, user).await?;
    let delegate = Pubkey::from_base58(&account.delegate_pubkey).map_err(venue_error)?;
    let mut is_delegated = false;
    for _ in 0..CONFIRM_ATTEMPTS {
        // Not found yet reads as not delegated; the tx may still be landing.
        is_delegated = phoenix
            .confirms_delegation(signature, &owner, &delegate)
            .await
            .unwrap_or(false);
        if is_delegated {
            break;
        }
        tokio::time::sleep(CONFIRM_POLL).await;
    }
    if !is_delegated {
        return Err(AppError::Conflict("delegation not confirmed yet, retry shortly".into()));
    }
    repo::activate(&state.db, user.id, venue).await?;
    Ok(SetupStep::Done)
}

/// Unsigned USDC transfer between the wallet and its venue margin account, for the wallet
/// to sign and send. Only the user's own wallet can withdraw; the bot's delegate cannot.
pub async fn move_usdc(
    state: &AppState,
    user: &User,
    venue: PerpVenue,
    direction: FundsDirection,
    usdc: Decimal,
) -> AppResult<String> {
    let phoenix = phoenix(state, venue)?;
    let owner = owner(state, user).await?;
    let usdc = checked_usdc(usdc)?;
    if direction == FundsDirection::Withdraw {
        let account = phoenix.account(&owner).await.map_err(venue_error)?;
        withdrawable(usdc, account.available_usd)?;
    }
    let is_deposit = direction == FundsDirection::Deposit;
    let wire = phoenix.funds_tx(&owner, is_deposit, usdc).await.map_err(venue_error)?;
    Ok(STANDARD.encode(wire))
}

pub async fn accounts(state: &AppState, user: &User) -> AppResult<Vec<VenueAccountView>> {
    let owner = owner(state, user).await.ok();
    let mut views = Vec::new();
    for account in repo::accounts(&state.db, user.id).await? {
        let live = match &owner {
            Some(owner) => state.venues.account(account.venue, owner).await.ok(),
            None => None,
        };
        let (positions, open_orders) = live.as_ref().map(|a| (a.positions.clone(), a.open_orders.clone())).unwrap_or_default();
        let symbols: std::collections::BTreeSet<&str> =
            positions.iter().map(|p| p.symbol.as_str()).chain(open_orders.iter().map(|o| o.symbol.as_str())).collect();
        let lookups = symbols.iter().map(|symbol| async move {
            crate::services::perps::coin_image(state, symbol).await.map(|image| (symbol.to_string(), image))
        });
        let images = futures_util::future::join_all(lookups).await.into_iter().flatten().collect();
        views.push(VenueAccountView {
            venue: account.venue,
            status: account.status,
            delegate: account.delegate_pubkey,
            equity_usd: live.as_ref().map(|a| a.equity_usd),
            available_usd: live.as_ref().and_then(|a| a.available_usd),
            positions,
            open_orders,
            images,
        });
    }
    Ok(views)
}

async fn ensure_account(state: &AppState, user: &User, venue: PerpVenue) -> AppResult<VenueAccount> {
    if let Some(account) = repo::account(&state.db, user.id, venue).await? {
        return Ok(account);
    }
    let (signer, sealed): (KeySigner, Vec<u8>) = state.venues.vault.generate()?;
    Ok(repo::create_account(&state.db, user.id, venue, &signer.address(), &sealed).await?)
}

async fn owner(state: &AppState, user: &User) -> AppResult<Pubkey> {
    let wallet = wallets::find_by_user(&state.db, user.id)
        .await?
        .ok_or(AppError::NotFound("wallet"))?;
    Pubkey::from_base58(&wallet.address).map_err(venue_error)
}

fn phoenix(state: &AppState, venue: PerpVenue) -> AppResult<&desk_phoenix::Phoenix> {
    match venue {
        PerpVenue::Phoenix => Ok(&state.venues.phoenix),
        PerpVenue::Pacifica => Err(AppError::Conflict("Pacifica needs a beta access code".into())),
    }
}

fn checked_usdc(usdc: Decimal) -> AppResult<Decimal> {
    let is_valid = usdc > Decimal::ZERO && usdc <= Decimal::from(MAX_USDC);
    is_valid
        .then_some(usdc)
        .ok_or_else(|| AppError::BadRequest(format!("amount must be between 0 and {MAX_USDC} USDC")))
}

/// Free margin only: USDC backing open positions can't leave.
fn withdrawable(usdc: Decimal, available_usd: Option<f64>) -> AppResult<Decimal> {
    let available = available_usd.and_then(Decimal::from_f64).unwrap_or_default();
    if usdc > available {
        return Err(AppError::BadRequest(format!(
            "only {} USDC is free to withdraw",
            available.round_dp(2)
        )));
    }
    Ok(usdc)
}

/// The message bytes of a wire transaction (after the signature slots).
fn message_of(wire: &[u8]) -> Option<&[u8]> {
    let (count, prefix) = compact_u16(wire)?;
    wire.get(prefix + count * SIGNATURE_LEN..)
}

fn compact_u16(bytes: &[u8]) -> Option<(usize, usize)> {
    let mut value = 0usize;
    for (i, byte) in bytes.iter().take(3).enumerate() {
        value |= usize::from(byte & 0x7f) << (7 * i);
        if byte & 0x80 == 0 {
            return Some((value, i + 1));
        }
    }
    None
}

fn venue_error(error: desk_model::Error) -> AppError {
    match error {
        desk_model::Error::Rejected { message, .. } => AppError::BadRequest(message),
        desk_model::Error::GeoBlocked => AppError::Conflict("the venue isn't available in your region".into()),
        other => AppError::Internal(other.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn usdc_amount_must_be_positive_and_bounded() {
        assert!(checked_usdc(Decimal::ZERO).is_err());
        assert!(checked_usdc(Decimal::from(-1)).is_err());
        assert!(checked_usdc(Decimal::from(MAX_USDC + 1)).is_err());
        assert_eq!(checked_usdc(Decimal::TEN).unwrap(), Decimal::TEN);
    }

    #[test]
    fn withdraw_cannot_exceed_available_margin() {
        let available = Some(12.5);
        assert_eq!(withdrawable(Decimal::TEN, available).unwrap(), Decimal::TEN);
        assert!(withdrawable(Decimal::from(13), available).is_err());
        assert!(withdrawable(Decimal::ONE, None).is_err());
    }

    #[test]
    fn finds_message_after_signature_slots() {
        let mut wire = vec![2u8];
        wire.extend([0u8; 128]);
        wire.extend([9, 8, 7]);
        assert_eq!(message_of(&wire), Some([9u8, 8, 7].as_slice()));
        assert_eq!(message_of(&[2u8, 0, 0]), None);
        assert_eq!(compact_u16(&[0x80, 0x01]), Some((128, 2)));
    }
}
