use tracing_subscriber::EnvFilter;

const DEFAULT_FILTER: &str = "info,bettr=debug,tower_http=info";

/// `LOG_FORMAT=json` for machine-readable logs in deployed environments.
pub fn init() {
    let filter =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(DEFAULT_FILTER));
    let builder = tracing_subscriber::fmt().with_env_filter(filter);
    if std::env::var("LOG_FORMAT").as_deref() == Ok("json") {
        builder.json().init();
    } else {
        builder.init();
    }
}
