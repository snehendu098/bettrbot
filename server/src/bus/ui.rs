//! "Something changed" hints for the web app: Redis pub/sub `ui:user:{id}` → SSE `/events`.

use std::time::Duration;

use futures_util::StreamExt;
use redis::AsyncCommands;
use redis::aio::ConnectionManager;
use serde::Serialize;
use tokio::sync::broadcast;
use uuid::Uuid;

const CHANNEL_PREFIX: &str = "ui:user:";
const RECONNECT_DELAY: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum UiKind {
    Posts,
    Activity,
    Holdings,
    Positions,
}

/// Everything a finished trade can change.
pub const AFTER_TRADE: [UiKind; 4] = [UiKind::Posts, UiKind::Activity, UiKind::Holdings, UiKind::Positions];

#[derive(Debug, Clone)]
pub struct UiEvent {
    pub user_id: Uuid,
    /// JSON sent as the SSE `data`.
    pub payload: String,
}

/// Best-effort: a lost hint only delays the UI until its 30 s refresh.
pub async fn notify(redis: &ConnectionManager, user_id: Uuid, kinds: &[UiKind]) {
    let mut redis = redis.clone();
    for kind in kinds {
        let sent: redis::RedisResult<i64> = redis.publish(channel(user_id), payload(*kind)).await;
        if let Err(error) = sent {
            tracing::debug!(%user_id, "ui notify failed: {error}");
        }
    }
}

/// Forwards every `ui:user:*` message into `events` until the process stops.
pub async fn listen(redis_url: String, events: broadcast::Sender<UiEvent>) {
    loop {
        if let Err(error) = forward(&redis_url, &events).await {
            tracing::warn!("ui event listener: {error:#}");
        }
        tokio::time::sleep(RECONNECT_DELAY).await;
    }
}

async fn forward(redis_url: &str, events: &broadcast::Sender<UiEvent>) -> anyhow::Result<()> {
    let mut pubsub = redis::Client::open(redis_url)?.get_async_pubsub().await?;
    pubsub.psubscribe(format!("{CHANNEL_PREFIX}*")).await?;
    let mut messages = pubsub.on_message();
    while let Some(message) = messages.next().await {
        let (Some(user_id), Ok(payload)) = (user_of(message.get_channel_name()), message.get_payload::<String>()) else {
            continue;
        };
        // No open tabs → no receivers → send errors; that's fine.
        let _ = events.send(UiEvent { user_id, payload });
    }
    anyhow::bail!("pub/sub stream ended")
}

fn channel(user_id: Uuid) -> String {
    format!("{CHANNEL_PREFIX}{user_id}")
}

fn user_of(channel: &str) -> Option<Uuid> {
    channel.strip_prefix(CHANNEL_PREFIX)?.parse().ok()
}

fn payload(kind: UiKind) -> String {
    serde_json::json!({ "type": kind }).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn channel_round_trips_user_id() {
        let user_id = Uuid::new_v4();
        assert_eq!(user_of(&channel(user_id)), Some(user_id));
        assert_eq!(user_of("ui:user:not-a-uuid"), None);
        assert_eq!(user_of("stream:posts"), None);
    }

    #[test]
    fn payload_matches_client_contract() {
        assert_eq!(payload(UiKind::Holdings), r#"{"type":"holdings"}"#);
    }
}
