use anyhow::{Context, Result};

const ENV_PATH: &str = "../.env";

#[derive(Clone)]
pub struct Config {
    pub database_url: String,
    pub redis_url: String,
    pub server_url: String,
    pub client_url: String,
    /// `chrome-extension://<id>`, for the bettr browser extension.
    pub extension_origin: Option<String>,
    /// On unless `DRY_RUN=false`: trades run every check, then reply instead of signing.
    pub dry_run: bool,
    /// Privy pays network fees; needs gas sponsorship enabled in the Privy dashboard.
    pub sponsor_gas: bool,
    pub port: u16,
    pub solana_caip2: String,
    pub solana_rpc_url: String,
    pub treasury_address: String,
    pub coingecko_api_key: String,
    pub jupiter_api_key: Option<String>,
    pub perps: PerpsConfig,
    pub x: XConfig,
    pub privy: PrivyConfig,
}

#[derive(Clone)]
pub struct PerpsConfig {
    pub delegate_keys_secret: String,
    pub relayer_private_key: String,
    pub pacifica_api_key: Option<String>,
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
    /// Every binary calls this first, so it also picks the TLS backend: the venue crates pull in
    /// both rustls providers, and rustls then refuses to choose one itself.
    pub fn load() -> Result<Self> {
        rustls::crypto::aws_lc_rs::default_provider().install_default().ok();
        dotenvy::from_path(ENV_PATH).ok();
        Ok(Self {
            database_url: required("DATABASE_URL")?,
            redis_url: required("REDIS_URL")?,
            server_url: optional("SERVER_URL").unwrap_or_else(|| "http://localhost:4000".into()),
            client_url: optional("CLIENT_URL").unwrap_or_else(|| "http://localhost:3000".into()),
            extension_origin: optional("EXTENSION_ORIGIN"),
            dry_run: is_dry_run(optional("DRY_RUN").as_deref()),
            sponsor_gas: optional("PRIVY_SPONSOR_GAS").is_some_and(|v| v.trim().eq_ignore_ascii_case("true")),
            port: optional("PORT")
                .unwrap_or_else(|| "4000".into())
                .parse()
                .context("PORT must be a number")?,
            solana_caip2: required("SOLANA_CAIP2")?,
            solana_rpc_url: required("SOLANA_RPC_URL")?,
            treasury_address: required("TREASURY_ADDRESS")?,
            coingecko_api_key: required("COINGECKO_API_KEY")?,
            jupiter_api_key: optional("JUPITER_API_KEY"),
            perps: PerpsConfig {
                delegate_keys_secret: required("DELEGATE_KEYS_SECRET")?,
                relayer_private_key: required("RELAYER_PRIVATE_KEY")?,
                pacifica_api_key: optional("PACIFICA_API_KEY"),
            },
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

/// Fails safe: only an explicit `false`/`0` turns real trading on.
fn is_dry_run(value: Option<&str>) -> bool {
    !matches!(value.map(|v| v.trim().to_ascii_lowercase()).as_deref(), Some("false" | "0"))
}

fn optional(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .filter(|value| !value.trim().is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dry_run_is_on_unless_explicitly_disabled() {
        assert!(is_dry_run(None));
        assert!(is_dry_run(Some("true")));
        assert!(is_dry_run(Some("yes")));
        assert!(!is_dry_run(Some("false")));
        assert!(!is_dry_run(Some(" FALSE ")));
        assert!(!is_dry_run(Some("0")));
    }
}
