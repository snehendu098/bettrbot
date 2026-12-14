use std::future::Future;
use std::time::Duration;

use anyhow::{Context, Result};
use redis::aio::{ConnectionManager, ConnectionManagerConfig};
use redis::streams::{
    StreamAutoClaimOptions, StreamAutoClaimReply, StreamId, StreamReadOptions, StreamReadReply,
};
use redis::{AsyncCommands, RedisResult};
use serde::de::DeserializeOwned;
use tokio::sync::watch;

use super::PAYLOAD_FIELD;

const BATCH_SIZE: usize = 10;
const READ_BLOCK_MS: usize = 5_000;
const RECLAIM_IDLE_MS: u64 = 60_000;
const RESPONSE_TIMEOUT: Duration = Duration::from_millis(READ_BLOCK_MS as u64 + 5_000);

/// One member of a consumer group: each message goes to exactly one member, stays pending until
/// acked, and is reclaimed from members that died or failed after `RECLAIM_IDLE_MS`.
pub struct Subscriber {
    conn: ConnectionManager,
    stream: String,
    group: String,
    consumer: String,
}

impl Subscriber {
    /// Opens a dedicated connection: a blocking read would stall every other command sharing it.
    pub async fn join(redis_url: &str, stream: &str, group: &str, consumer: &str) -> Result<Self> {
        let config = ConnectionManagerConfig::new().set_response_timeout(Some(RESPONSE_TIMEOUT));
        let conn = redis::Client::open(redis_url)?
            .get_connection_manager_with_config(config)
            .await?;
        let subscriber = Self {
            conn,
            stream: stream.into(),
            group: group.into(),
            consumer: consumer.into(),
        };
        subscriber.ensure_group().await?;
        Ok(subscriber)
    }

    pub async fn run<T, F, Fut>(
        &mut self,
        handler: F,
        mut shutdown: watch::Receiver<bool>,
    ) -> Result<()>
    where
        T: DeserializeOwned,
        F: Fn(T) -> Fut,
        Fut: Future<Output = Result<()>>,
    {
        while !*shutdown.borrow() {
            let reclaimed = self.reclaim_stale().await?;
            self.process(reclaimed, &handler).await?;

            let fresh = tokio::select! {
                messages = self.read_new() => messages?,
                _ = shutdown.changed() => break,
            };
            self.process(fresh, &handler).await?;
        }
        tracing::info!(stream = %self.stream, consumer = %self.consumer, "subscriber stopped");
        Ok(())
    }

    async fn process<T, F, Fut>(&mut self, messages: Vec<StreamId>, handler: &F) -> Result<()>
    where
        T: DeserializeOwned,
        F: Fn(T) -> Fut,
        Fut: Future<Output = Result<()>>,
    {
        for message in messages {
            let event = match decode::<T>(&message) {
                Ok(event) => event,
                Err(error) => {
                    tracing::error!(id = %message.id, error = format!("{error:#}"), "dropping undecodable message");
                    self.ack(&message.id).await?;
                    continue;
                }
            };
            match handler(event).await {
                Ok(()) => self.ack(&message.id).await?,
                Err(error) => {
                    tracing::warn!(id = %message.id, error = format!("{error:#}"), "handler failed, will retry")
                }
            }
        }
        Ok(())
    }

    async fn ensure_group(&self) -> Result<()> {
        let created: RedisResult<()> = self
            .conn
            .clone()
            .xgroup_create_mkstream(&self.stream, &self.group, "0")
            .await;
        match created {
            Err(error) if error.to_string().contains("BUSYGROUP") => Ok(()),
            other => other.context("creating consumer group"),
        }
    }

    async fn read_new(&mut self) -> Result<Vec<StreamId>> {
        let options = StreamReadOptions::default()
            .group(&self.group, &self.consumer)
            .count(BATCH_SIZE)
            .block(READ_BLOCK_MS);
        let reply: Option<StreamReadReply> = self
            .conn
            .xread_options(&[&self.stream], &[">"], &options)
            .await?;
        Ok(reply
            .into_iter()
            .flat_map(|r| r.keys)
            .flat_map(|key| key.ids)
            .collect())
    }

    async fn reclaim_stale(&mut self) -> Result<Vec<StreamId>> {
        let options = StreamAutoClaimOptions::default().count(BATCH_SIZE);
        let reply: StreamAutoClaimReply = self
            .conn
            .xautoclaim_options(
                &self.stream,
                &self.group,
                &self.consumer,
                RECLAIM_IDLE_MS,
                "0-0",
                options,
            )
            .await?;
        Ok(reply.claimed)
    }

    async fn ack(&mut self, id: &str) -> Result<()> {
        let _: i64 = self.conn.xack(&self.stream, &self.group, &[id]).await?;
        Ok(())
    }
}

fn decode<T: DeserializeOwned>(message: &StreamId) -> Result<T> {
    let raw: String = message
        .get(PAYLOAD_FIELD)
        .context("message without payload")?;
    serde_json::from_str(&raw).context("invalid payload JSON")
}
