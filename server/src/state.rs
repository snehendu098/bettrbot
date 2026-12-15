use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, Result};
use redis::aio::ConnectionManager;
use sqlx::PgPool;
use sqlx::postgres::PgPoolOptions;

use crate::bus::Publisher;
use crate::clients::coingecko::CoingeckoClient;
use crate::clients::jupiter::JupiterClient;
use crate::clients::privy::PrivyClient;
use crate::clients::solana_rpc::SolanaRpc;
use crate::clients::x::XClient;
use crate::config::Config;
use crate::services::perps::venues::Venues;

const DB_MAX_CONNECTIONS: u32 = 10;
const DB_ACQUIRE_TIMEOUT: Duration = Duration::from_secs(5);

const UI_EVENT_BUFFER: usize = 1024;

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub db: PgPool,
    pub redis: ConnectionManager,
    pub bus: Publisher,
    pub privy: PrivyClient,
    pub x: XClient,
    pub coingecko: CoingeckoClient,
    pub jupiter: JupiterClient,
    pub rpc: SolanaRpc,
    pub venues: Arc<Venues>,
    /// Live Phoenix bars and marks for open charts (one shared upstream socket).
    pub feed: Arc<crate::services::perps::feed::Feed>,
    pub cache: crate::services::cache::Cache,
    pub predict: Arc<desk_jup_predict::JupPredict>,
    /// Per-user change hints for open `/events` streams (fed by `bus::ui::listen` in the API).
    pub ui_events: tokio::sync::broadcast::Sender<crate::bus::ui::UiEvent>,
    /// Flips to true on shutdown so long-lived streams end.
    pub stopping: tokio::sync::watch::Receiver<bool>,
}

impl AppState {
    pub async fn connect(config: Config) -> Result<Self> {
        let db = PgPoolOptions::new()
            .max_connections(DB_MAX_CONNECTIONS)
            .acquire_timeout(DB_ACQUIRE_TIMEOUT)
            .connect(&config.database_url)
            .await
            .context("connecting to Postgres")?;
        let redis = redis::Client::open(config.redis_url.as_str())?
            .get_connection_manager()
            .await
            .context("connecting to Redis")?;
        let privy = PrivyClient::connect(&config.privy)
            .await
            .context("initialising Privy client")?;
        let venues = Arc::new(Venues::new(&config)?);
        Ok(Self {
            feed: crate::services::perps::feed::Feed::new(venues.clone()),
            cache: Default::default(),
            x: XClient::new(&config.x),
            coingecko: CoingeckoClient::new(&config.coingecko_api_key),
            jupiter: JupiterClient::new(config.jupiter_api_key.clone()),
            rpc: SolanaRpc::new(&config.solana_rpc_url),
            venues,
            predict: Arc::new(desk_jup_predict::JupPredict::new(desk_jup_predict::Config {
                api_key: config.jupiter_api_key.clone(),
                ..desk_jup_predict::Config::new(&config.solana_rpc_url)
            })),
            bus: Publisher::new(redis.clone()),
            ui_events: tokio::sync::broadcast::channel(UI_EVENT_BUFFER).0,
            stopping: crate::shutdown::watch(),
            config: Arc::new(config),
            db,
            redis,
            privy,
        })
    }

    pub async fn migrate(&self) -> Result<()> {
        sqlx::migrate!("./migrations")
            .run(&self.db)
            .await
            .context("running migrations")
    }
}
