use chrono::{DateTime, Utc};
use serde::Serialize;
use uuid::Uuid;

use crate::bus::{POSTS_STREAM, PostEvent};
use crate::clients::x::Tweet;
use crate::error::AppResult;
use crate::repo::posts::{self, NewPost, Post, PostStatus};
use crate::repo::users::User;
use crate::repo::{bot_state, users};
use crate::state::AppState;

pub const MAX_PAGE_SIZE: i64 = 100;

#[derive(Serialize)]
pub struct PostView {
    pub id: Uuid,
    pub tweet_id: String,
    pub text: String,
    pub tweeted_at: Option<DateTime<Utc>>,
    pub status: PostStatus,
    pub error: Option<String>,
    pub created_at: DateTime<Utc>,
}

impl From<Post> for PostView {
    fn from(post: Post) -> Self {
        Self {
            id: post.id,
            tweet_id: post.tweet_id,
            text: post.text,
            tweeted_at: post.tweeted_at,
            status: post.status,
            error: post.error,
            created_at: post.created_at,
        }
    }
}

pub async fn list(
    state: &AppState,
    user: &User,
    limit: i64,
    before: Option<DateTime<Utc>>,
) -> AppResult<Vec<PostView>> {
    let rows =
        posts::list_for_user(&state.db, user.id, limit.clamp(1, MAX_PAGE_SIZE), before).await?;
    Ok(rows.into_iter().map(PostView::from).collect())
}

/// Stores a mention of the bot from a registered user and puts it on the bus.
/// If publishing fails the post stays `received` and the trader's sweep re-publishes it.
pub async fn record_mention(state: &AppState, tweet: Tweet) -> AppResult<()> {
    let Some(author_id) = tweet.author_id.as_deref() else {
        return Ok(());
    };
    let (Some(bot_id), Some(bot_username)) = (
        bot_state::get(&state.db, bot_state::BOT_ID).await?,
        bot_state::get(&state.db, bot_state::BOT_USERNAME).await?,
    ) else {
        tracing::warn!("bot not registered, run `cli setup-webhook` first");
        return Ok(());
    };
    if author_id == bot_id {
        return Ok(());
    }
    let Some(user_id) = users::find_id_by_x_user_id(&state.db, author_id).await? else {
        tracing::debug!(tweet_id = %tweet.id, "mention from unregistered user ignored");
        return Ok(());
    };

    let text = strip_handle(&tweet.text, &bot_username);
    let new_post = NewPost {
        tweet_id: &tweet.id,
        user_id,
        text: &text,
        tweeted_at: parse_timestamp(tweet.created_at.as_deref()),
    };
    let Some(post_id) = posts::insert(&state.db, &new_post).await? else {
        return Ok(());
    };

    tracing::info!(%post_id, tweet_id = %tweet.id, "post received");
    if let Err(error) = state
        .bus
        .publish(POSTS_STREAM, &PostEvent { post_id })
        .await
    {
        tracing::warn!(%post_id, error = format!("{error:#}"), "publish failed, sweep will retry");
    }
    Ok(())
}

fn parse_timestamp(value: Option<&str>) -> Option<DateTime<Utc>> {
    value
        .and_then(|v| DateTime::parse_from_rfc3339(v).ok())
        .map(|t| t.with_timezone(&Utc))
}

fn strip_handle(text: &str, bot_username: &str) -> String {
    let handle = format!("@{bot_username}");
    text.split_whitespace()
        .filter(|word| !word.eq_ignore_ascii_case(&handle))
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strip_handle_removes_only_the_bot_handle() {
        assert_eq!(
            strip_handle("@MyBot buy 1 SOL @friend", "mybot"),
            "buy 1 SOL @friend"
        );
    }

    #[test]
    fn parses_x_timestamps() {
        assert!(parse_timestamp(Some("2026-12-14T07:20:14.000Z")).is_some());
        assert!(parse_timestamp(Some("garbage")).is_none());
    }
}
