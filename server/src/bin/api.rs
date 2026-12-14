use anyhow::Result;
use bettr::config::Config;
use bettr::state::AppState;
use bettr::{routes, shutdown, telemetry};

#[tokio::main]
async fn main() -> Result<()> {
    telemetry::init();
    let state = AppState::connect(Config::load()?).await?;
    state.migrate().await?;
    tokio::spawn(bettr::bus::ui::listen(state.config.redis_url.clone(), state.ui_events.clone()));

    let addr = format!("127.0.0.1:{}", state.config.port);
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!(%addr, "api listening");
    axum::serve(listener, routes::router(state)?)
        .with_graceful_shutdown(shutdown::signal())
        .await?;
    Ok(())
}
