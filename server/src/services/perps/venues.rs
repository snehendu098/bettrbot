//! The perp venues the bot trades on, behind one small surface.

use anyhow::{Context, Result};
use desk_model::{Decimal, OrderRequest, OrderResult, Position, Pubkey, Venue, VenueAccount};
use desk_phoenix::Phoenix;
use rust_decimal::prelude::FromPrimitive;

use crate::config::Config;
use crate::services::intent::PerpVenue;
use crate::services::keys::{KeySigner, KeyVault};

/// One venue's market for a coin, at quote time.
pub struct VenueMarket {
    pub price: Decimal,
    pub max_leverage: u32,
    pub min_size: Option<Decimal>,
}

pub struct Venues {
    pub phoenix: Phoenix,
    pub vault: KeyVault,
    /// Pays network fees for Phoenix delegated orders; holds only fee SOL.
    pub relayer: KeySigner,
}

#[derive(Debug, thiserror::Error)]
pub enum VenueError {
    #[error("{0} isn't live yet")]
    NotLive(&'static str),
    #[error("{0} has no {1} market")]
    NoMarket(&'static str, String),
    #[error(transparent)]
    Venue(#[from] desk_model::Error),
}

impl Venues {
    pub fn new(config: &Config) -> Result<Self> {
        let phoenix = Phoenix::new(desk_phoenix::Config {
            rpc_url: config.solana_rpc_url.clone(),
            ..Default::default()
        });
        Ok(Self {
            phoenix,
            vault: KeyVault::new(&config.perps.delegate_keys_secret)?,
            relayer: KeySigner::from_base58(&config.perps.relayer_private_key)
                .context("RELAYER_PRIVATE_KEY is invalid")?,
        })
    }

    pub async fn market(&self, venue: PerpVenue, symbol: &str) -> Result<VenueMarket, VenueError> {
        let phoenix = self.live(venue)?;
        let markets = phoenix.markets().await?;
        let market = markets
            .into_iter()
            .find(|m| m.symbol == symbol && !m.isolated_only)
            .ok_or_else(|| VenueError::NoMarket(venue.name(), symbol.to_owned()))?;
        let tickers = phoenix.tickers().await?;
        let ticker = tickers
            .iter()
            .find(|t| t.market_id == market.id)
            .ok_or_else(|| VenueError::NoMarket(venue.name(), symbol.to_owned()))?;
        let price = Decimal::from_f64(ticker.mark.unwrap_or(ticker.last))
            .filter(|p| *p > Decimal::ZERO)
            .ok_or_else(|| VenueError::NoMarket(venue.name(), symbol.to_owned()))?;
        Ok(VenueMarket {
            price,
            max_leverage: market.max_leverage.unwrap_or(1),
            min_size: market.min_size.and_then(Decimal::from_f64),
        })
    }

    pub async fn account(&self, venue: PerpVenue, owner: &Pubkey) -> Result<VenueAccount, VenueError> {
        Ok(self.live(venue)?.account(owner).await?)
    }

    pub async fn position(
        &self,
        venue: PerpVenue,
        owner: &Pubkey,
        symbol: &str,
    ) -> Result<Option<Position>, VenueError> {
        let account = self.account(venue, owner).await?;
        Ok(account.positions.into_iter().find(|p| p.symbol == symbol && p.size > 0.0))
    }

    /// Market order on `owner`'s account, signed by the user's trade-only delegate.
    pub async fn place(
        &self,
        venue: PerpVenue,
        request: &OrderRequest,
        owner: &Pubkey,
        delegate: &KeySigner,
    ) -> Result<OrderResult, VenueError> {
        let phoenix = self.live(venue)?;
        Ok(phoenix
            .place_market_delegated(request, owner, delegate, &self.relayer)
            .await?)
    }

    fn live(&self, venue: PerpVenue) -> Result<&Phoenix, VenueError> {
        match venue {
            PerpVenue::Phoenix => Ok(&self.phoenix),
            // Beta-gated: needs an access code before its agent key can be bound.
            PerpVenue::Pacifica => Err(VenueError::NotLive("Pacifica")),
        }
    }
}
