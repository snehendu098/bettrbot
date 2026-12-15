use std::time::Duration;

use anyhow::Result;
use bettr::bus::{POSTS_STREAM, PostEvent, Subscriber, TRADER_GROUP};
use bettr::config::Config;
use bettr::services::{portfolio, trading};
use bettr::state::AppState;
use bettr::{shutdown, telemetry};
use tokio::sync::watch;

const SWEEP_INTERVAL: Duration = Duration::from_secs(15);
const SNAPSHOT_INTERVAL: Duration = Duration::from_secs(15 * 60);
// ponytail: polls CoinGecko caches; fast perp moves can slip past a trailing stop. Phoenix WS marks if that matters.
const ORDERS_INTERVAL: Duration = Duration::from_secs(15);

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
    tracing::info!(%consumer, dry_run = state.config.dry_run, "trader subscribed to {POSTS_STREAM}");

    let sweeper = tokio::spawn(sweep_loop(state.clone(), stop.clone()));
    let snapshots = tokio::spawn(every(SNAPSHOT_INTERVAL, stop.clone(), state.clone(), snapshot_portfolios));
    let waiting = tokio::spawn(every(ORDERS_INTERVAL, stop.clone(), state.clone(), fire_orders));
    let handler = |event: PostEvent| {
        let state = state.clone();
        async move { trading::handle_post(&state, event).await }
    };
    subscriber.run(handler, stop).await?;
    sweeper.await?;
    snapshots.await?;
    waiting.await?;
    Ok(())
}

async fn every<F, Fut>(period: Duration, mut stop: watch::Receiver<bool>, state: AppState, task: F)
where
    F: Fn(AppState) -> Fut,
    Fut: Future<Output = ()>,
{
    let mut interval = tokio::time::interval(period);
    loop {
        tokio::select! {
            _ = interval.tick() => task(state.clone()).await,
            _ = stop.changed() => return,
        }
    }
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

/// Waiting orders and DCA buys. One trader runs this; the claim guards make a second safe.
async fn fire_orders(state: AppState) {
    if let Err(error) = bettr::services::orders::tick(&state).await {
        tracing::warn!(error = format!("{error:#}"), "order tick failed");
    }
}

async fn snapshot_portfolios(state: AppState) {
    match portfolio::snapshot_all(&state).await {
        Ok(count) => tracing::info!(count, "portfolio snapshots recorded"),
        Err(error) => tracing::warn!(error = format!("{error:#}"), "portfolio snapshot failed"),
    }
}
