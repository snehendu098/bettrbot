use sqlx::{FromRow, PgExecutor};
use uuid::Uuid;

#[derive(Debug, Clone, FromRow)]
pub struct User {
    pub id: Uuid,
    pub privy_did: String,
    pub x_user_id: String,
    pub x_username: String,
}

pub async fn upsert(
    db: impl PgExecutor<'_>,
    privy_did: &str,
    x_user_id: &str,
    x_username: &str,
) -> sqlx::Result<User> {
    sqlx::query_as(
        "INSERT INTO users (privy_did, x_user_id, x_username) VALUES ($1, $2, $3)
         ON CONFLICT (privy_did) DO UPDATE
           SET x_user_id = excluded.x_user_id, x_username = excluded.x_username, updated_at = now()
         RETURNING id, privy_did, x_user_id, x_username",
    )
    .bind(privy_did)
    .bind(x_user_id)
    .bind(x_username)
    .fetch_one(db)
    .await
}

pub async fn find_by_privy_did(
    db: impl PgExecutor<'_>,
    privy_did: &str,
) -> sqlx::Result<Option<User>> {
    sqlx::query_as("SELECT id, privy_did, x_user_id, x_username FROM users WHERE privy_did = $1")
        .bind(privy_did)
        .fetch_optional(db)
        .await
}

pub async fn find_id_by_x_user_id(
    db: impl PgExecutor<'_>,
    x_user_id: &str,
) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar("SELECT id FROM users WHERE x_user_id = $1")
        .bind(x_user_id)
        .fetch_optional(db)
        .await
}

pub async fn find_id_by_x_username(
    db: impl PgExecutor<'_>,
    x_username: &str,
) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar("SELECT id FROM users WHERE lower(x_username) = lower($1)")
        .bind(x_username)
        .fetch_optional(db)
        .await
}

pub async fn all(db: impl PgExecutor<'_>) -> sqlx::Result<Vec<User>> {
    sqlx::query_as("SELECT id, privy_did, x_user_id, x_username FROM users")
        .fetch_all(db)
        .await
}

pub async fn find(db: impl PgExecutor<'_>, id: Uuid) -> sqlx::Result<Option<User>> {
    sqlx::query_as("SELECT id, privy_did, x_user_id, x_username FROM users WHERE id = $1")
        .bind(id)
        .fetch_optional(db)
        .await
}
