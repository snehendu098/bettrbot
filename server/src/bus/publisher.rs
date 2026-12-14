use anyhow::Result;
use redis::AsyncCommands;
use redis::aio::ConnectionManager;
use redis::streams::StreamMaxlen;
use serde::Serialize;

use super::PAYLOAD_FIELD;

const STREAM_MAX_LEN: usize = 100_000;

#[derive(Clone)]
pub struct Publisher {
    conn: ConnectionManager,
}

impl Publisher {
    pub fn new(conn: ConnectionManager) -> Self {
        Self { conn }
    }

    pub async fn publish<T: Serialize>(&self, stream: &str, event: &T) -> Result<String> {
        let payload = serde_json::to_string(event)?;
        let id: Option<String> = self
            .conn
            .clone()
            .xadd_maxlen(
                stream,
                StreamMaxlen::Approx(STREAM_MAX_LEN),
                "*",
                &[(PAYLOAD_FIELD, payload)],
            )
            .await?;
        Ok(id.unwrap_or_default())
    }
}
