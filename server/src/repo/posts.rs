use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::{FromRow, PgExecutor};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, sqlx::Type)]
#[sqlx(type_name = "post_status", rename_all = "lowercase")]
#[serde(rename_all = "lowercase")]
pub enum PostStatus {
    Received,
    Processing,
    Executed,
    Rejected,
    Failed,
}

#[derive(Debug, Clone, FromRow)]
pub struct Post {
    pub id: Uuid,
    pub tweet_id: String,
    pub text: String,
    pub tweeted_at: Option<DateTime<Utc>>,
    pub status: PostStatus,
    pub error: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct ClaimedPost {
    pub id: Uuid,
    pub tweet_id: String,
    pub user_id: Uuid,
    pub text: String,
}

pub struct NewPost<'a> {
    pub tweet_id: &'a str,
    pub user_id: Uuid,
    pub text: &'a str,
    pub tweeted_at: Option<DateTime<Utc>>,
}

/// Returns `None` when the tweet was already stored.
pub async fn insert(db: impl PgExecutor<'_>, post: &NewPost<'_>) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar(
        "INSERT INTO posts (tweet_id, user_id, text, tweeted_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (tweet_id) DO NOTHING
         RETURNING id",
    )
    .bind(post.tweet_id)
    .bind(post.user_id)
    .bind(post.text)
    .bind(post.tweeted_at)
    .fetch_optional(db)
    .await
}

pub async fn list_for_user(
    db: impl PgExecutor<'_>,
    user_id: Uuid,
    limit: i64,
    before: Option<DateTime<Utc>>,
) -> sqlx::Result<Vec<Post>> {
    sqlx::query_as(
        "SELECT id, tweet_id, text, tweeted_at, status, error, created_at FROM posts
         WHERE user_id = $1 AND ($2::timestamptz IS NULL OR created_at < $2)
         ORDER BY created_at DESC
         LIMIT $3",
    )
    .bind(user_id)
    .bind(before)
    .bind(limit)
    .fetch_all(db)
    .await
}

/// Atomically takes ownership of a post. A post stuck in `processing` longer than the lease
/// (crashed trader) can be claimed again; anything already finished cannot.
pub async fn claim(
    db: impl PgExecutor<'_>,
    post_id: Uuid,
    lease_secs: i64,
) -> sqlx::Result<Option<ClaimedPost>> {
    sqlx::query_as(
        "UPDATE posts SET status = 'processing', updated_at = now()
         WHERE id = $1
           AND (status = 'received'
                OR (status = 'processing' AND updated_at < now() - make_interval(secs => $2)))
         RETURNING id, tweet_id, user_id, text",
    )
    .bind(post_id)
    .bind(lease_secs as f64)
    .fetch_optional(db)
    .await
}

pub async fn finish(
    db: impl PgExecutor<'_>,
    post_id: Uuid,
    status: PostStatus,
    error: Option<&str>,
) -> sqlx::Result<()> {
    sqlx::query("UPDATE posts SET status = $2, error = $3, updated_at = now() WHERE id = $1")
        .bind(post_id)
        .bind(status)
        .bind(error)
        .execute(db)
        .await?;
    Ok(())
}

pub async fn stale_received(
    db: impl PgExecutor<'_>,
    older_than_secs: i64,
    limit: i64,
) -> sqlx::Result<Vec<Uuid>> {
    sqlx::query_scalar(
        "SELECT id FROM posts
         WHERE status = 'received' AND created_at < now() - make_interval(secs => $1)
         ORDER BY created_at
         LIMIT $2",
    )
    .bind(older_than_secs as f64)
    .bind(limit)
    .fetch_all(db)
    .await
}

pub async fn set_reply_tweet_id(db: impl PgExecutor<'_>, post_id: Uuid, reply_tweet_id: &str) -> sqlx::Result<()> {
    sqlx::query("UPDATE posts SET reply_tweet_id = $2 WHERE id = $1")
        .bind(post_id)
        .bind(reply_tweet_id)
        .execute(db)
        .await?;
    Ok(())
}

/// (reply tweet id, command text) for receipts of trades that went through, or dry runs of
/// them, so others can copy them.
pub async fn copyable(db: impl PgExecutor<'_>, reply_tweet_ids: &[String]) -> sqlx::Result<Vec<(String, String)>> {
    sqlx::query_as(
        "SELECT reply_tweet_id, text FROM posts
         WHERE reply_tweet_id = ANY($1) AND (status = 'executed' OR error LIKE 'dry run:%')",
    )
    .bind(reply_tweet_ids)
    .fetch_all(db)
    .await
}
