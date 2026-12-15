//! Read-through JSON cache in Redis. Concurrent misses on one key share a single upstream
//! fetch (single-flight), so a burst of viewers costs one call. Redis being down only costs
//! the cache: the value is still fetched and returned.

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{Result, anyhow};
use futures_util::FutureExt;
use futures_util::future::{BoxFuture, Shared};
use redis::AsyncCommands;
use redis::aio::ConnectionManager;
use serde::Serialize;
use serde::de::DeserializeOwned;

type Flight = Shared<BoxFuture<'static, Result<Arc<String>, Arc<anyhow::Error>>>>;

#[derive(Clone, Default)]
pub struct Cache {
    flights: Arc<Mutex<HashMap<String, Flight>>>,
}

impl Cache {
    /// The cached value for `key`, else `fetch`'s, stored for `ttl`.
    pub async fn get_or_fetch<T, Fut>(
        &self,
        redis: &ConnectionManager,
        key: &str,
        ttl: Duration,
        fetch: impl FnOnce() -> Fut,
    ) -> Result<T>
    where
        T: Serialize + DeserializeOwned + Send + 'static,
        Fut: Future<Output = Result<T>> + Send + 'static,
    {
        let mut conn = redis.clone();
        match conn.get::<_, Option<String>>(key).await {
            Ok(Some(hit)) => match serde_json::from_str(&hit) {
                Ok(value) => return Ok(value),
                Err(error) => tracing::warn!(key, %error, "cache: unreadable entry, refetching"),
            },
            Ok(None) => {}
            Err(error) => tracing::warn!(key, %error, "cache: redis read failed"),
        }
        let flight = self.flight(key, ttl, conn, fetch);
        let result = flight.await;
        self.flights.lock().expect("cache flights poisoned").remove(key);
        let json = result.map_err(|e| anyhow!("{e:#}"))?;
        Ok(serde_json::from_str(&json)?)
    }

    /// Joins the fetch already running for `key`, or starts one.
    fn flight<T, Fut>(
        &self,
        key: &str,
        ttl: Duration,
        mut conn: ConnectionManager,
        fetch: impl FnOnce() -> Fut,
    ) -> Flight
    where
        T: Serialize + Send + 'static,
        Fut: Future<Output = Result<T>> + Send + 'static,
    {
        let mut flights = self.flights.lock().expect("cache flights poisoned");
        if let Some(running) = flights.get(key) {
            return running.clone();
        }
        let (owned_key, pending) = (key.to_owned(), fetch());
        let flight = async move {
            let json = serde_json::to_string(&pending.await.map_err(Arc::new)?).map_err(|e| Arc::new(e.into()))?;
            let stored: redis::RedisResult<()> = conn.set_ex(&owned_key, &json, ttl.as_secs().max(1)).await;
            if let Err(error) = stored {
                tracing::warn!(key = owned_key, %error, "cache: redis write failed");
            }
            Ok(Arc::new(json))
        }
        .boxed()
        .shared();
        flights.insert(key.to_owned(), flight.clone());
        flight
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// Needs the local Redis: `REDIS_URL=redis://127.0.0.1:6379 cargo test -- --ignored cache`.
    #[tokio::test]
    #[ignore]
    async fn concurrent_misses_share_one_fetch_and_hits_skip_it() {
        let url = std::env::var("REDIS_URL").unwrap_or_else(|_| "redis://127.0.0.1:6379".into());
        let redis = redis::Client::open(url).unwrap().get_connection_manager().await.unwrap();
        let (cache, calls) = (Cache::default(), Arc::new(AtomicUsize::new(0)));
        let key = format!("test:cache:{}", uuid::Uuid::new_v4());
        let fetch = || {
            let calls = calls.clone();
            async move {
                calls.fetch_add(1, Ordering::SeqCst);
                tokio::time::sleep(Duration::from_millis(50)).await;
                Ok(vec![1, 2, 3])
            }
        };
        let ttl = Duration::from_secs(5);
        let (a, b) = tokio::join!(
            cache.get_or_fetch::<Vec<i32>, _>(&redis, &key, ttl, fetch),
            cache.get_or_fetch::<Vec<i32>, _>(&redis, &key, ttl, fetch),
        );
        assert_eq!((a.unwrap(), b.unwrap()), (vec![1, 2, 3], vec![1, 2, 3]));
        assert_eq!(calls.load(Ordering::SeqCst), 1, "one upstream call for two concurrent misses");
        let hit: Vec<i32> = cache.get_or_fetch(&redis, &key, ttl, fetch).await.unwrap();
        assert_eq!((hit, calls.load(Ordering::SeqCst)), (vec![1, 2, 3], 1), "a hit never fetches");
    }
}
