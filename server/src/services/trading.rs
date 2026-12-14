use anyhow::Result;

use crate::bus::{POSTS_STREAM, PostEvent};
use crate::repo::posts::{self, ClaimedPost, PostStatus};
use crate::repo::{rules, wallets};
use crate::state::AppState;

/// A post stuck in `processing` this long is treated as abandoned by a crashed trader.
const CLAIM_LEASE_SECS: i64 = 300;
/// Posts still `received` after this long were never published (or the publish was lost).
const STALE_AFTER_SECS: i64 = 30;
const SWEEP_BATCH: i64 = 100;

/// Errors are returned (not recorded) so the message stays pending on the bus and is retried.
pub async fn handle_post(state: &AppState, event: PostEvent) -> Result<()> {
    let Some(post) = posts::claim(&state.db, event.post_id, CLAIM_LEASE_SECS).await? else {
        tracing::debug!(post_id = %event.post_id, "post already handled");
        return Ok(());
    };

    let reason = rejection_reason(state, &post).await?;
    posts::finish(&state.db, post.id, PostStatus::Rejected, Some(reason)).await?;
    tracing::info!(post_id = %post.id, reason, "post rejected");
    Ok(())
}

async fn rejection_reason(state: &AppState, post: &ClaimedPost) -> Result<&'static str> {
    let is_trading_on = rules::get(&state.db, post.user_id)
        .await?
        .is_some_and(|r| r.enabled);
    if !is_trading_on {
        return Ok("bot trading is turned off");
    }
    let has_signer = wallets::find_by_user(&state.db, post.user_id)
        .await?
        .is_some_and(|w| w.bot_signer_enabled);
    if !has_signer {
        return Ok("bot signer is not granted");
    }
    Ok("trade intents are not supported yet")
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
