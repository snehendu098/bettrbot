//! Live perp market data for the app. One upstream Phoenix WebSocket serves every viewer: each
//! chart holds a ref-counted subscription to (symbol, interval), the socket's subscription set
//! follows those counts, and ticks fan out through a broadcast channel. The newest bar and mark
//! per market are kept so a new viewer gets them at once. The socket only starts on first use,
//! so processes that never chart (trader, cli) never connect.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use desk_model::{Candle, Event, Subscription, Venue};
use serde::Serialize;
use tokio::sync::{broadcast, mpsc, watch};

use crate::services::perps::venues::Venues;

/// A closed chart keeps its upstream subscription this long, so flipping intervals or
/// reconnecting doesn't churn the socket.
const RELEASE_GRACE: Duration = Duration::from_secs(30);
const TICK_BUFFER: usize = 1_024;
const UPSTREAM_BUFFER: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Key {
    pub symbol: String,
    pub interval: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Tick {
    Candle { symbol: String, interval: String, candle: Candle },
    Mark { symbol: String, price: f64 },
}

impl Tick {
    fn from_event(event: Event) -> Option<Self> {
        match event {
            Event::Candle { market_id, interval, candle } => {
                Some(Self::Candle { symbol: symbol_of(&market_id)?, interval, candle })
            }
            Event::Ticker(t) => Some(Self::Mark { symbol: symbol_of(&t.market_id)?, price: t.mark.unwrap_or(t.last) }),
            _ => None,
        }
    }

    /// Whether a viewer of `key` wants this tick.
    pub fn is_for(&self, key: &Key) -> bool {
        match self {
            Self::Candle { symbol, interval, .. } => *symbol == key.symbol && *interval == key.interval,
            Self::Mark { symbol, .. } => *symbol == key.symbol,
        }
    }
}

/// "phoenix:SOL" -> "SOL".
fn symbol_of(market_id: &str) -> Option<String> {
    market_id.split_once(':').map(|(_, symbol)| symbol.to_owned())
}

pub struct Feed {
    venues: Arc<Venues>,
    viewers: Mutex<HashMap<Key, usize>>,
    want: watch::Sender<Vec<Subscription>>,
    ticks: broadcast::Sender<Arc<Tick>>,
    latest: Arc<Mutex<Latest>>,
    upstream: OnceLock<()>,
}

#[derive(Default)]
struct Latest {
    candles: HashMap<Key, Tick>,
    marks: HashMap<String, Tick>,
}

/// Held by one viewer; dropping it releases the subscription after `RELEASE_GRACE`.
pub struct Viewer {
    feed: Arc<Feed>,
    key: Key,
    pub ticks: broadcast::Receiver<Arc<Tick>>,
}

impl Drop for Viewer {
    fn drop(&mut self) {
        let (feed, key) = (self.feed.clone(), self.key.clone());
        tokio::spawn(async move {
            tokio::time::sleep(RELEASE_GRACE).await;
            feed.release(&key);
        });
    }
}

impl Feed {
    pub fn new(venues: Arc<Venues>) -> Arc<Self> {
        Arc::new(Self {
            venues,
            viewers: Mutex::default(),
            want: watch::channel(Vec::new()).0,
            ticks: broadcast::channel(TICK_BUFFER).0,
            latest: Arc::default(),
            upstream: OnceLock::new(),
        })
    }

    /// Starts watching `key`; returns the viewer and the newest bar and mark already known.
    pub fn watch(self: &Arc<Self>, key: Key) -> (Viewer, Vec<Tick>) {
        self.upstream.get_or_init(|| self.start_upstream());
        let ticks = self.ticks.subscribe();
        if acquire(&mut self.viewers.lock().expect("feed viewers poisoned"), &key) {
            self.publish_wanted();
        }
        let snapshot = {
            let latest = self.latest.lock().expect("feed latest poisoned");
            latest.candles.get(&key).into_iter().chain(latest.marks.get(&key.symbol)).cloned().collect()
        };
        (Viewer { feed: self.clone(), key, ticks }, snapshot)
    }

    fn release(&self, key: &Key) {
        if release(&mut self.viewers.lock().expect("feed viewers poisoned"), key) {
            self.latest.lock().expect("feed latest poisoned").candles.remove(key);
            self.publish_wanted();
        }
    }

    fn publish_wanted(&self) {
        let viewers = self.viewers.lock().expect("feed viewers poisoned");
        self.want.send_replace(wanted(viewers.keys()));
    }

    fn start_upstream(&self) {
        let (tx, mut rx) = mpsc::channel(UPSTREAM_BUFFER);
        let (venues, subs) = (self.venues.clone(), self.want.subscribe());
        tokio::spawn(async move {
            if let Err(error) = venues.phoenix.run(subs, tx).await {
                tracing::warn!(%error, "phoenix market feed stopped");
            }
        });
        let (ticks, latest) = (self.ticks.clone(), self.latest.clone());
        tokio::spawn(async move {
            while let Some(event) = rx.recv().await {
                let Some(tick) = Tick::from_event(event) else { continue };
                remember(&mut latest.lock().expect("feed latest poisoned"), &tick);
                // No receivers just means nobody is watching right now.
                let _ = ticks.send(Arc::new(tick));
            }
        });
    }
}

fn remember(latest: &mut Latest, tick: &Tick) {
    match tick {
        Tick::Candle { symbol, interval, .. } => {
            let key = Key { symbol: symbol.clone(), interval: interval.clone() };
            latest.candles.insert(key, tick.clone());
        }
        Tick::Mark { symbol, .. } => {
            latest.marks.insert(symbol.clone(), tick.clone());
        }
    }
}

/// Counts a viewer in; true when `key` was unwatched (the upstream set must grow).
fn acquire(viewers: &mut HashMap<Key, usize>, key: &Key) -> bool {
    let count = viewers.entry(key.clone()).or_default();
    *count += 1;
    *count == 1
}

/// Counts a viewer out; true when `key` is now unwatched (the upstream set must shrink).
fn release(viewers: &mut HashMap<Key, usize>, key: &Key) -> bool {
    let Some(count) = viewers.get_mut(key) else { return false };
    *count -= 1;
    if *count > 0 {
        return false;
    }
    viewers.remove(key);
    true
}

/// Bars for every watched (symbol, interval), plus each symbol's mark price.
fn wanted<'a>(keys: impl Iterator<Item = &'a Key>) -> Vec<Subscription> {
    let mut subs: Vec<Subscription> = Vec::new();
    for key in keys {
        subs.push(Subscription::Candles { symbol: key.symbol.clone(), interval: key.interval.clone() });
        let ticker = Subscription::Ticker { symbol: key.symbol.clone() };
        if !subs.contains(&ticker) {
            subs.push(ticker);
        }
    }
    subs
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(symbol: &str, interval: &str) -> Key {
        Key { symbol: symbol.into(), interval: interval.into() }
    }

    #[test]
    fn upstream_set_changes_only_on_first_and_last_viewer() {
        let mut viewers = HashMap::new();
        let sol = key("SOL", "1m");
        assert!(acquire(&mut viewers, &sol));
        assert!(!acquire(&mut viewers, &sol));
        assert!(!release(&mut viewers, &sol));
        assert!(release(&mut viewers, &sol));
        assert!(viewers.is_empty());
        assert!(!release(&mut viewers, &sol), "releasing an unwatched key is a no-op");
    }

    #[test]
    fn wanted_shares_one_ticker_per_symbol() {
        let keys = [key("SOL", "1m"), key("SOL", "1h")];
        let subs = wanted(keys.iter());
        assert_eq!(subs.len(), 3);
        assert_eq!(subs.iter().filter(|s| matches!(s, Subscription::Ticker { .. })).count(), 1);
    }

    #[test]
    fn ticks_route_by_symbol_and_interval() {
        let candle = Candle { time: 0, open: 1.0, high: 1.0, low: 1.0, close: 1.0, volume: 0.0 };
        let event = Event::Candle { market_id: "phoenix:SOL".into(), interval: "1m".into(), candle };
        let tick = Tick::from_event(event).unwrap();
        assert!(tick.is_for(&key("SOL", "1m")));
        assert!(!tick.is_for(&key("SOL", "5m")));
        assert!(!tick.is_for(&key("BTC", "1m")));
        let mark = Tick::Mark { symbol: "SOL".into(), price: 56.0 };
        assert!(mark.is_for(&key("SOL", "5m")), "marks go to every interval");
    }
}
