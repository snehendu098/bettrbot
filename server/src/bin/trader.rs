use std::time::Duration;

use anyhow::Result;
use bettr::bus::{POSTS_STREAM, PostEvent, Subscriber, TRADER_GROUP};
use bettr::config::Config;
use bettr::services::{portfolio, predict, trading};
use bettr::state::AppState;
use bettr::{shutdown, telemetry};
use tokio::sync::watch;

const SWEEP_INTERVAL: Duration = Duration::from_secs(15);
const MARKET_SYNC_INTERVAL: Duration = Duration::from_secs(5 * 60);
const CLAIM_INTERVAL: Duration = Duration::from_secs(10 * 60);
const SNAPSHOT_INTERVAL: Duration = Duration::from_secs(15 * 60);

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
    let market_sync = tokio::spawn(every(MARKET_SYNC_INTERVAL, stop.clone(), state.clone(), sync_markets));
    let claims = tokio::spawn(every(CLAIM_INTERVAL, stop.clone(), state.clone(), claim_winnings));
    let snapshots = tokio::spawn(every(SNAPSHOT_INTERVAL, stop.clone(), state.clone(), snapshot_portfolios));
    let handler = |event: PostEvent| {
        let state = state.clone();
        async move { trading::handle_post(&state, event).await }
    };
    subscriber.run(handler, stop).await?;
    sweeper.await?;
    market_sync.await?;
    claims.await?;
    snapshots.await?;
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

async fn sync_markets(state: AppState) {
    match predict::sync::sync_markets(&state).await {
        Ok((seen, closed)) => tracing::info!(seen, closed, "prediction markets synced"),
        Err(error) => tracing::warn!(error = format!("{error:#}"), "market sync failed"),
    }
}

async fn claim_winnings(state: AppState) {
    match predict::claim_all(&state).await {
        Ok(0) => {}
        Ok(count) => tracing::info!(count, "claimed prediction winnings"),
        Err(error) => tracing::warn!(error = format!("{error:#}"), "claim sweep failed"),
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

async fn snapshot_portfolios(state: AppState) {
    match portfolio::snapshot_all(&state).await {
        Ok(count) => tracing::info!(count, "portfolio snapshots recorded"),
        Err(error) => tracing::warn!(error = format!("{error:#}"), "portfolio snapshot failed"),
    }
}
