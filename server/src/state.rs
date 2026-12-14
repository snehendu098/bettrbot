use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, Result};
use redis::aio::ConnectionManager;
use sqlx::PgPool;
use sqlx::postgres::PgPoolOptions;

use crate::bus::Publisher;
use crate::clients::privy::PrivyClient;
use crate::clients::x::XClient;
use crate::config::Config;

const DB_MAX_CONNECTIONS: u32 = 10;
const DB_ACQUIRE_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub db: PgPool,
    pub redis: ConnectionManager,
    pub bus: Publisher,
    pub privy: PrivyClient,
    pub x: XClient,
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
        Ok(Self {
            x: XClient::new(&config.x),
            bus: Publisher::new(redis.clone()),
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
