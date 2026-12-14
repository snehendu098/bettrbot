use anyhow::Result;

use crate::bus::{POSTS_STREAM, PostEvent, ui};
use crate::repo::posts::{self, ClaimedPost, PostStatus};
use crate::services::intent::{self, Intent, PerpIntent, PredictIntent, SpotIntent};
use crate::services::perps::{self, PerpError, PerpRequest};
use crate::services::predict::{self, PredictError, PredictRequest};
use crate::services::spot::{self, SpotError, SpotRequest};
use crate::services::{bot, replies};
use crate::state::AppState;

/// A post stuck in `processing` this long is treated as abandoned by a crashed trader.
const CLAIM_LEASE_SECS: i64 = 300;
/// Posts still `received` after this long were never published (or the publish was lost).
const STALE_AFTER_SECS: i64 = 30;
const SWEEP_BATCH: i64 = 100;

/// Only bus/DB errors are returned, so the message stays pending and is retried. Trade
/// errors are recorded and replied to: a trade must never be retried blindly.
pub async fn handle_post(state: &AppState, event: PostEvent) -> Result<()> {
    let Some(post) = posts::claim(&state.db, event.post_id, CLAIM_LEASE_SECS).await? else {
        tracing::debug!(post_id = %event.post_id, "post already handled");
        return Ok(());
    };

    let (status, error, reply) = run(state, &post).await;
    posts::finish(&state.db, post.id, status, error.as_deref()).await?;
    ui::notify(&state.redis, post.user_id, &ui::AFTER_TRADE).await;
    tracing::info!(post_id = %post.id, ?status, error, "post handled");
    match send_reply(state, &post.tweet_id, &reply).await {
        Ok(reply_id) => posts::set_reply_tweet_id(&state.db, post.id, &reply_id).await?,
        Err(error) => tracing::warn!(post_id = %post.id, "reply failed: {error:#}"),
    }
    Ok(())
}

type Outcome = (PostStatus, Option<String>, String);

async fn run(state: &AppState, post: &ClaimedPost) -> Outcome {
    match intent::parse(&post.text) {
        Ok(Intent::Spot(intent)) => run_spot(state, post, intent).await,
        Ok(Intent::Perp(intent)) => run_perp(state, post, intent).await,
        Ok(Intent::Predict(intent)) => run_predict(state, post, intent).await,
        Err(error) => (
            PostStatus::Rejected,
            Some(error.to_string()),
            replies::invalid_command(&error),
        ),
    }
}

async fn run_spot(state: &AppState, post: &ClaimedPost, intent: SpotIntent) -> Outcome {
    let request = SpotRequest {
        user_id: post.user_id,
        post_id: Some(post.id),
        intent,
        dry_run: false,
    };
    match spot::execute(state, &request).await {
        Ok(receipt) => (PostStatus::Executed, None, replies::receipt(&receipt)),
        Err(error) => {
            let status = match error {
                SpotError::Internal(_) | SpotError::FailedOnchain(_) => PostStatus::Failed,
                _ => PostStatus::Rejected,
            };
            (status, Some(format!("{error:#}")), replies::spot_error(&error))
        }
    }
}

async fn run_perp(state: &AppState, post: &ClaimedPost, intent: PerpIntent) -> Outcome {
    let request = PerpRequest {
        user_id: post.user_id,
        post_id: Some(post.id),
        intent,
        dry_run: false,
    };
    match perps::execute(state, &request).await {
        Ok(receipt) => (PostStatus::Executed, None, replies::perp_receipt(&receipt)),
        Err(error) => {
            let status = match error {
                PerpError::Internal(_) | PerpError::Venue(_) | PerpError::NotFilled(_) => {
                    PostStatus::Failed
                }
                _ => PostStatus::Rejected,
            };
            (status, Some(format!("{error:#}")), replies::perp_error(&error))
        }
    }
}

async fn run_predict(state: &AppState, post: &ClaimedPost, intent: PredictIntent) -> Outcome {
    let request = PredictRequest {
        user_id: post.user_id,
        post_id: Some(post.id),
        intent,
        dry_run: false,
    };
    match predict::execute(state, &request).await {
        Ok(receipt) => (PostStatus::Executed, None, replies::predict_receipt(&receipt)),
        Err(error) => {
            let status = match error {
                PredictError::Internal(_) | PredictError::Rejected(_) => PostStatus::Failed,
                _ => PostStatus::Rejected,
            };
            (status, Some(format!("{error:#}")), replies::predict_error(&error))
        }
    }
}

async fn send_reply(state: &AppState, tweet_id: &str, text: &str) -> Result<String> {
    let token = bot::access_token(&state.db, &state.x).await?;
    state.x.reply(&token, tweet_id, text).await
}

pub async fn republish_stale(state: &AppState) -> Result<usize> {
    let post_ids = posts::stale_received(&state.db, STALE_AFTER_SECS, SWEEP_BATCH).await?;
    for post_id in &post_ids {
        state
            .bus
            .publish(POSTS_STREAM, &PostEvent { post_id: *post_id })
            .await?;
    }
    Ok(post_ids.len())
}
