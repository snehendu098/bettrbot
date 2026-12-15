use anyhow::Result;

use crate::bus::{POSTS_STREAM, PostEvent, ui};
use crate::repo::posts::{self, ClaimedPost, PostStatus};
use crate::services::intent::{self, CopySize, DcaIntent, Intent, PerpAction, PerpIntent, Side, SpotAmount, SpotIntent, TokenRef};
use crate::services::perps::{self, PerpError, PerpRequest};
use crate::services::spot::{self, SpotError, SpotRequest};
use crate::services::{account_replies, bot, orders, replies};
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
        Ok(Intent::Copy(size)) => run_copy(state, post, size).await,
        Ok(intent) => run_intent(state, post, intent).await,
        Err(error) => (
            PostStatus::Rejected,
            Some(error.to_string()),
            replies::invalid_command(&error),
        ),
    }
}

async fn run_intent(state: &AppState, post: &ClaimedPost, intent: Intent) -> Outcome {
    match intent {
        Intent::Spot(intent) => run_spot(state, post, intent).await,
        Intent::Perp(intent) => run_perp(state, post, intent).await,
        Intent::SpotCancel(token) => spot_outcome(orders::cancel(state, post.user_id, &token).await),
        Intent::Dca(DcaIntent::Start { token, sol_total, buys, interval_secs }) => {
            let token = match parent_token(state, post, token).await {
                Ok(token) => token,
                Err(error) => return spot_outcome(Err(error)),
            };
            spot_outcome(orders::start_dca(state, post, &token, sol_total, buys, interval_secs).await)
        }
        Intent::Dca(DcaIntent::Stop { token }) => spot_outcome(orders::stop_dca(state, post.user_id, &token).await),
        Intent::Account(query) => match account_replies::reply(state, post.user_id, query).await {
            Ok(text) => (PostStatus::Executed, None, text),
            Err(error) => (
                PostStatus::Failed,
                Some(format!("{error:#}")),
                replies::clip(format!("Couldn't read your account: {error}.")),
            ),
        },
        Intent::Copy(_) => (
            PostStatus::Rejected,
            Some("copy of a copy".into()),
            "Didn't copy: that post is itself a copy. Reply copy to the original trade.".into(),
        ),
    }
}

/// `copy`: the trade in the post replied to, sized for the copier, run as their own trade.
async fn run_copy(state: &AppState, post: &ClaimedPost, size: CopySize) -> Outcome {
    let rejected = |why: &str| (PostStatus::Rejected, Some(why.to_owned()), format!("Didn't copy: {why}."));
    let Some(parent) = parent_id(state, post).await else {
        return rejected("reply copy to a bettr trade");
    };
    let source = match posts::copy_source(&state.db, &parent).await {
        Ok(Some(source)) => source,
        Ok(None) => return rejected("that post isn't an executed bettr trade"),
        Err(error) => return (PostStatus::Failed, Some(format!("{error:#}")), replies::spot_error(&SpotError::Internal(error.into()))),
    };
    let intent = match intent::parse(&source.text).map_err(|_| "unreadable command").and_then(|i| scale(i, size)) {
        Ok(intent) => intent,
        Err(why) => return rejected(why),
    };
    let (status, error, reply) = run_intent(state, post, intent).await;
    let who = source.username.map(|u| format!(" @{u}")).unwrap_or_default();
    (status, error, replies::clip(format!("Copied{who}: {reply}")))
}

/// Resizes a copied trade. Percent sells and closes apply to the copier's own holding as-is.
pub fn scale(intent: Intent, size: CopySize) -> Result<Intent, &'static str> {
    let resize = |value: rust_decimal::Decimal| match size {
        CopySize::Same => value,
        CopySize::Factor(factor) => (value * factor).round_dp(9),
        CopySize::Usd(usd) => usd,
    };
    match intent {
        Intent::Spot(mut spot) => {
            spot.amount = match (spot.side, spot.amount, size) {
                (Side::Buy, _, CopySize::Usd(usd)) => SpotAmount::Usd(usd),
                (Side::Sell, _, CopySize::Usd(_)) => return Err("copy $ works on buys and opens only"),
                (_, SpotAmount::Units(units), _) => SpotAmount::Units(resize(units)),
                (_, SpotAmount::Usd(usd), _) => SpotAmount::Usd(resize(usd)),
                (_, percent @ SpotAmount::Percent(_), _) => percent,
            };
            if spot.token == TokenRef::Parent {
                return Err("that trade used `this`, copy needs the token");
            }
            Ok(Intent::Spot(spot))
        }
        Intent::Perp(mut perp) => {
            if let PerpAction::Open { ref mut margin_usd, .. } = perp.action {
                *margin_usd = resize(*margin_usd);
            } else if let CopySize::Usd(_) = size {
                return Err("copy $ works on buys and opens only");
            }
            Ok(Intent::Perp(perp))
        }
        _ => Err("only spot and perp trades can be copied"),
    }
}

/// The tweet this mention replies to: stored from the webhook, else asked of X once.
async fn parent_id(state: &AppState, post: &ClaimedPost) -> Option<String> {
    if let Some(parent) = &post.parent_tweet_id {
        return Some(parent.clone());
    }
    let token = bot::access_token(&state.db, &state.x).await.ok()?;
    let tweet = state.x.tweet(&token, &post.tweet_id).await.inspect_err(|e| tracing::warn!("tweet lookup failed: {e:#}")).ok()?;
    let parent = tweet.replied_to()?.to_owned();
    let _ = posts::set_parent_tweet_id(&state.db, post.id, &parent).await;
    Some(parent)
}

/// `this` -> the one token named in the post replied to. Its text is only scanned for tokens.
async fn parent_token(state: &AppState, post: &ClaimedPost, token: TokenRef) -> Result<TokenRef, SpotError> {
    if token != TokenRef::Parent {
        return Ok(token);
    }
    let no_parent = || SpotError::NoParentToken("`this` works only as a reply to a post that names one token".into());
    let parent = parent_id(state, post).await.ok_or_else(no_parent)?;
    let bot_token = bot::access_token(&state.db, &state.x).await?;
    let text = state.x.tweet(&bot_token, &parent).await.map_err(|_| no_parent())?.text;
    match intent::tokens_in(&text).as_slice() {
        [one] => Ok(one.clone()),
        found => Err(SpotError::NoParentToken(format!(
            "found {} tokens in that post, use s b <token> <amount>",
            found.len()
        ))),
    }
}

async fn run_spot(state: &AppState, post: &ClaimedPost, mut intent: SpotIntent) -> Outcome {
    intent.token = match parent_token(state, post, intent.token).await {
        Ok(token) => token,
        Err(error) => return spot_outcome(Err(error)),
    };
    if intent.options.waits() {
        return spot_outcome(orders::place_wait(state, post, &intent).await);
    }
    let request = SpotRequest {
        user_id: post.user_id,
        post_id: Some(post.id),
        intent: intent.clone(),
        dry_run: false,
    };
    let receipt = match spot::execute(state, &request).await {
        Ok(receipt) => receipt,
        Err(error) => return spot_outcome(Err(error)),
    };
    let reply = replies::receipt(&receipt);
    let note = orders::place_exits(state, post.user_id, Some(post.id), &receipt, &intent.options)
        .await
        .unwrap_or_else(|error| {
            tracing::error!(post_id = %post.id, "exits not set: {error:#}");
            Some("TP/SL could not be set.".into())
        });
    let reply = note.map_or(reply.clone(), |note| replies::with_note(&reply, &note));
    (PostStatus::Executed, None, reply)
}

fn spot_outcome(result: Result<String, SpotError>) -> Outcome {
    match result {
        Ok(reply) => (PostStatus::Executed, None, reply),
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
    let trail = match request.intent.action {
        PerpAction::Open { trail_pct, .. } => trail_pct,
        _ => None,
    };
    match perps::execute(state, &request).await {
        Ok(receipt) => {
            let reply = replies::perp_receipt(&receipt);
            let Some(pct) = trail.filter(|_| !receipt.resting) else {
                return (PostStatus::Executed, None, reply);
            };
            let note = orders::place_trailing(state, post.user_id, Some(post.id), &receipt, pct)
                .await
                .unwrap_or_else(|error| {
                    tracing::error!(post_id = %post.id, "trailing stop not set: {error:#}");
                    "Trailing stop could not be set.".into()
                });
            (PostStatus::Executed, None, replies::with_note(&reply, &note))
        }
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

#[cfg(test)]
mod tests {
    use super::*;
    use rust_decimal::Decimal;

    fn parsed(text: &str) -> Intent {
        intent::parse(text).unwrap()
    }

    #[test]
    fn copies_scale_amounts_but_not_percentages() {
        let half = CopySize::Factor(Decimal::new(5, 1));
        assert_eq!(scale(parsed("s b bonk 0.2"), half), Ok(parsed("s b bonk 0.1")));
        assert_eq!(scale(parsed("s b bonk $20"), half), Ok(parsed("s b bonk $10")));
        assert_eq!(scale(parsed("s b bonk 0.2"), CopySize::Usd(Decimal::from(5))), Ok(parsed("s b bonk $5")));
        assert_eq!(scale(parsed("s s bonk 50%"), half), Ok(parsed("s s bonk 50%")));
        assert_eq!(scale(parsed("s s bonk 1000"), half), Ok(parsed("s s bonk 500")));
        assert_eq!(scale(parsed("p l sol 20 3x tp70"), half), Ok(parsed("p l sol 10 3x tp70")));
        assert_eq!(scale(parsed("p c sol 25%"), CopySize::Same), Ok(parsed("p c sol 25%")));
        assert!(scale(parsed("s s bonk 50%"), CopySize::Usd(Decimal::from(5))).is_err());
        assert!(scale(parsed("p c sol"), CopySize::Usd(Decimal::from(5))).is_err());
        assert!(scale(parsed("s b this 0.1"), CopySize::Same).is_err());
        assert!(scale(parsed("bal"), CopySize::Same).is_err());
        assert!(scale(parsed("d b bonk 1 4 1h"), CopySize::Same).is_err());
    }
}
