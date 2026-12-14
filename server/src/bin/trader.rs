use std::time::Duration;

use anyhow::Result;
use bettr::bus::{POSTS_STREAM, PostEvent, Subscriber, TRADER_GROUP};
use bettr::config::Config;
use bettr::services::trading;
use bettr::state::AppState;
use bettr::{shutdown, telemetry};
use tokio::sync::watch;

const SWEEP_INTERVAL: Duration = Duration::from_secs(15);

#[tokio::main]
async fn main() -> Result<()> {
    telemetry::init();
    let state = AppState::connect(Config::load()?).await?;
    state.migrate().await?;
    let stop = shutdown::watch();

    // Stable per host so a restarted trader resumes its own pending messages.
    let consumer = std::env::var("TRADER_ID").unwrap_or_else(|_| "trader-1".into());
    let mut subscriber = Subscriber::join(
        &state.config.redis_url,
        POSTS_STREAM,
        TRADER_GROUP,
        &consumer,
    )
    .await?;
    tracing::info!(%consumer, "trader subscribed to {POSTS_STREAM}");

    let sweeper = tokio::spawn(sweep_loop(state.clone(), stop.clone()));
    let handler = |event: PostEvent| {
        let state = state.clone();
        async move { trading::handle_post(&state, event).await }
    };
    subscriber.run(handler, stop).await?;
    sweeper.await?;
    Ok(())
}

async fn sweep_loop(state: AppState, mut stop: watch::Receiver<bool>) {
    let mut interval = tokio::time::interval(SWEEP_INTERVAL);
    loop {
        tokio::select! {
            _ = interval.tick() => {},
            _ = stop.changed() => return,
        }
        match trading::republish_stale(&state).await {
            Ok(0) => {}
            Ok(count) => tracing::info!(count, "re-published stale posts"),
            Err(error) => tracing::warn!(error = format!("{error:#}"), "sweep failed"),
        }
    }
}
