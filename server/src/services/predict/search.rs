//! Title search over the cached markets (extension autocomplete).

use chrono::{DateTime, Utc};
use serde::Serialize;

use crate::repo::predict as repo;
use crate::services::predict::codes;
use crate::state::AppState;

const MAX_RESULTS: i64 = 10;

#[derive(Debug, Serialize)]
pub struct MarketMatch {
    pub code: String,
    pub title: String,
    pub event_title: String,
    pub yes_price: f64,
    pub no_price: f64,
    pub closes_at: DateTime<Utc>,
}

pub async fn search_markets(state: &AppState, text: &str) -> sqlx::Result<Vec<MarketMatch>> {
    let Some(query) = prefix_query(text) else {
        return Ok(vec![]);
    };
    let markets = repo::search(&state.db, &query, MAX_RESULTS).await?;
    Ok(markets
        .into_iter()
        .filter_map(|m| {
            Some(MarketMatch {
                code: codes::encode(u32::try_from(m.id).ok()?)?,
                title: m.title,
                event_title: m.event_title,
                yes_price: m.yes_price,
                no_price: m.no_price,
                closes_at: m.closes_at,
            })
        })
        .collect())
}

pub const MAX_WORDS: usize = 6;

/// `to_tsquery('simple', …)` text matching every word as a prefix ("bitc" finds "bitcoin").
/// Only ASCII letters and digits survive, so user text can't inject tsquery syntax.
pub fn prefix_query(text: &str) -> Option<String> {
    let words: Vec<String> = text
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .take(MAX_WORDS)
        .map(|w| format!("{}:*", w.to_ascii_lowercase()))
        .collect();
    (!words.is_empty()).then(|| words.join(" & "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_prefix_query_from_words() {
        assert_eq!(prefix_query("Bitcoin 100k").as_deref(), Some("bitcoin:* & 100k:*"));
        assert_eq!(prefix_query("  fed  "), Some("fed:*".into()));
    }

    #[test]
    fn strips_tsquery_syntax_and_limits_words() {
        assert_eq!(prefix_query("trump's & (win)|!").as_deref(), Some("trump:* & s:* & win:*"));
        assert_eq!(prefix_query("&|!():*"), None);
        assert_eq!(prefix_query("a b c d e f g h i j").unwrap().matches(":*").count(), MAX_WORDS);
    }
}
