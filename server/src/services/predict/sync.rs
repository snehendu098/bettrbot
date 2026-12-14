//! Keeps `prediction_markets` in step with Jupiter so search never calls Jupiter.

use std::collections::HashSet;

use anyhow::Result;
use chrono::Utc;
use desk_jup_predict::ListedMarket;

use crate::repo::predict as repo;
use crate::state::AppState;

const UPSERT_BATCH: usize = 500;

/// Returns (markets seen, markets closed).
pub async fn sync_markets(state: &AppState) -> Result<(usize, u64)> {
    let started = Utc::now();
    let (markets, is_complete) = state.predict.listed_markets().await?;
    let markets = unique_markets(markets);
    for batch in markets.chunks(UPSERT_BATCH) {
        repo::upsert_markets(&state.db, batch).await?;
    }
    // A partial sync can't tell closed markets from unread pages.
    let closed = if is_complete {
        repo::close_unseen(&state.db, started).await?
    } else {
        0
    };
    Ok((markets.len(), closed))
}

/// Paging by volume can list a market twice when volumes move mid-sync; the first wins.
fn unique_markets(markets: Vec<ListedMarket>) -> Vec<ListedMarket> {
    let mut seen = HashSet::new();
    markets.into_iter().filter(|m| seen.insert(m.market_id.clone())).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn listed(id: &str, yes_price: f64) -> ListedMarket {
        ListedMarket {
            market_id: id.into(),
            title: id.into(),
            event_title: "e".into(),
            yes_price,
            no_price: 1.0 - yes_price,
            volume_usd: 1.0,
            closes_at: 0,
        }
    }

    #[test]
    fn keeps_first_listing_of_each_market() {
        let markets = vec![listed("A", 0.1), listed("B", 0.2), listed("A", 0.9)];
        let unique = unique_markets(markets);
        assert_eq!(unique.iter().map(|m| (m.market_id.as_str(), m.yes_price)).collect::<Vec<_>>(), [("A", 0.1), ("B", 0.2)]);
    }
}
