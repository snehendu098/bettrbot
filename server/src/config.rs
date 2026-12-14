use anyhow::{Context, Result};

const ENV_PATH: &str = "../.env";

#[derive(Clone)]
pub struct Config {
    pub database_url: String,
    pub redis_url: String,
    pub server_url: String,
    pub client_url: String,
    pub port: u16,
    pub solana_caip2: String,
    pub x: XConfig,
    pub privy: PrivyConfig,
}

#[derive(Clone)]
pub struct XConfig {
    pub client_id: String,
    pub client_secret: String,
}

#[derive(Clone)]
pub struct PrivyConfig {
    pub app_id: String,
    pub app_secret: String,
    pub verification_key: Option<String>,
    pub signer_id: Option<String>,
    pub signer_private_key: Option<String>,
}

impl Config {
    pub fn load() -> Result<Self> {
        dotenvy::from_path(ENV_PATH).ok();
        Ok(Self {
            database_url: required("DATABASE_URL")?,
            redis_url: required("REDIS_URL")?,
            server_url: optional("SERVER_URL").unwrap_or_else(|| "http://localhost:4000".into()),
            client_url: optional("CLIENT_URL").unwrap_or_else(|| "http://localhost:3000".into()),
            port: optional("PORT")
                .unwrap_or_else(|| "4000".into())
                .parse()
                .context("PORT must be a number")?,
            solana_caip2: required("SOLANA_CAIP2")?,
            x: XConfig {
                client_id: required("X_CLIENT_ID")?,
                client_secret: required("X_CLIENT_SECRET")?,
            },
            privy: PrivyConfig {
                app_id: required("PRIVY_APP_ID")?,
                app_secret: required("PRIVY_APP_SECRET")?,
                verification_key: optional("PRIVY_VERIFICATION_KEY"),
                signer_id: optional("PRIVY_SIGNER_ID"),
                signer_private_key: optional("PRIVY_SIGNER_PRIVATE_KEY"),
            },
        })
    }
}

pub fn required(key: &str) -> Result<String> {
    optional(key).with_context(|| format!("{key} missing in main/.env"))
}

fn optional(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .filter(|value| !value.trim().is_empty())
}
