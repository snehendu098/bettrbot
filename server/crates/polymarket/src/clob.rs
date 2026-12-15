//! CLOB REST reads: books, midpoints, best bid/ask, midpoint history. Unauthenticated.

use std::collections::HashMap;

use desk_model::Result;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::book::{Book, RawBook};
use crate::http::{Http, num};

pub const CLOB_URL: &str = "https://clob.polymarket.com";
/// Price history moved here when CLOB `/prices-history` was retired (410, 2026-12).
pub const DATA_URL: &str = "https://data-api.polymarket.com";

/// Max items per batch POST body.
const BATCH: usize = 500;
/// `/v2/prices-history` refuses explicit `start..end` ranges wider than this.
const HISTORY_WINDOW_SECS: i64 = 15 * 86_400;
/// Bucket kept forever (finer buckets only cover recent weeks): used for longer ranges.
const LONG_BUCKET_SECS: i64 = 43_200;
/// Pages followed per history read (a chart needs a few hundred points).
const MAX_HISTORY_PAGES: usize = 10;

pub struct Clob {
    http: Http,
    data: Http,
}

impl Clob {
    pub fn new(base_url: &str) -> Self {
        Self::with_data_url(base_url, DATA_URL)
    }

    pub fn with_data_url(base_url: &str, data_url: &str) -> Self {
        Self {
            http: Http::new(base_url),
            data: Http::new(data_url),
        }
    }

    /// `GET /book`. No book for the token: `Error::Rejected { code: "404" }`.
    pub async fn book(&self, token: &str) -> Result<Book> {
        self.http
            .get::<RawBook>("/book", &[("token_id", token.to_string())])
            .await?
            .parse()
    }

    /// `POST /books`, chunked. Tokens without a book are left out.
    pub async fn books(&self, tokens: &[String]) -> Result<Vec<Book>> {
        let mut out = Vec::with_capacity(tokens.len());
        for chunk in tokens.chunks(BATCH) {
            let raw: Vec<RawBook> = self.http.post("/books", &ids(chunk)).await?;
            for b in raw {
                out.push(b.parse()?);
            }
        }
        Ok(out)
    }

    /// `POST /midpoints`, chunked. Token -> midpoint; tokens without a book are left out.
    pub async fn midpoints(&self, tokens: &[String]) -> Result<HashMap<String, f64>> {
        let mut out = HashMap::with_capacity(tokens.len());
        for chunk in tokens.chunks(BATCH) {
            let raw: HashMap<String, String> = self.http.post("/midpoints", &ids(chunk)).await?;
            for (t, p) in raw {
                out.insert(t, num(&p)?);
            }
        }
        Ok(out)
    }

    /// `POST /prices` with both sides per token. Token -> (best bid, best ask).
    pub async fn best_prices(
        &self,
        tokens: &[String],
    ) -> Result<HashMap<String, (Option<f64>, Option<f64>)>> {
        let mut out = HashMap::with_capacity(tokens.len());
        // Two body items per token.
        for chunk in tokens.chunks(BATCH / 2) {
            let body: Vec<Value> = chunk
                .iter()
                .flat_map(|t| {
                    [
                        json!({"token_id": t, "side": "BUY"}),
                        json!({"token_id": t, "side": "SELL"}),
                    ]
                })
                .collect();
            let raw: HashMap<String, HashMap<String, String>> =
                self.http.post("/prices", &body).await?;
            for (t, sides) in raw {
                // BUY = best bid, SELL = best ask.
                let side = |s: &str| sides.get(s).map(|p| num(p)).transpose();
                out.insert(t, (side("BUY")?, side("SELL")?));
            }
        }
        Ok(out)
    }

    /// `GET /v2/prices-history` (data API): prices `(unix secs, price)` in `[from, to]`, sorted,
    /// one per timestamp. Up to 15 days: that exact range at `fidelity_min`; longer: full
    /// history at 12h buckets, trimmed here.
    pub async fn price_history(
        &self,
        token: &str,
        from_secs: i64,
        to_secs: i64,
        fidelity_min: u32,
    ) -> Result<Vec<(i64, f64)>> {
        #[derive(Deserialize)]
        struct Point {
            timestamp: i64,
            price: f64,
        }
        #[derive(Deserialize, Default)]
        struct Pagination {
            #[serde(default)]
            has_more: bool,
            next_cursor: Option<String>,
        }
        #[derive(Deserialize)]
        struct Resp {
            data: Vec<Point>,
            #[serde(default)]
            pagination: Pagination,
        }
        if to_secs <= from_secs {
            return Ok(vec![]);
        }
        let bucket = (i64::from(fidelity_min) * 60).clamp(60, 86_400);
        let mut q = vec![("token_id", token.to_string())];
        if to_secs - from_secs <= HISTORY_WINDOW_SECS {
            q.push(("start", from_secs.max(0).to_string()));
            q.push(("end", to_secs.to_string()));
            q.push(("bucket_seconds", bucket.to_string()));
        } else {
            q.push(("interval", "max".into()));
            q.push(("bucket_seconds", bucket.max(LONG_BUCKET_SECS).to_string()));
        }
        let mut points = Vec::new();
        for _ in 0..MAX_HISTORY_PAGES {
            let r: Resp = self.data.get("/v2/prices-history", &q).await?;
            points.extend(r.data.into_iter().map(|p| (p.timestamp, p.price)));
            match r.pagination.next_cursor.filter(|_| r.pagination.has_more) {
                Some(cursor) => {
                    q.retain(|(k, _)| *k != "cursor");
                    q.push(("cursor", cursor));
                }
                None => break,
            }
        }
        points.retain(|(t, _)| (from_secs..=to_secs).contains(t));
        points.sort_by_key(|p| p.0);
        points.dedup_by_key(|p| p.0);
        Ok(points)
    }
}

fn ids(tokens: &[String]) -> Vec<Value> {
    tokens.iter().map(|t| json!({ "token_id": t })).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fake;

    fn fixture(s: &str) -> Value {
        serde_json::from_str(s).unwrap()
    }

    fn query(path: &str, k: &str) -> i64 {
        path.split(['?', '&'])
            .find_map(|kv| kv.strip_prefix(&format!("{k}=")))
            .unwrap()
            .parse()
            .unwrap()
    }

    #[tokio::test]
    async fn parses_batch_reads() {
        let f = fake::serve(|_, path, _| match path {
            "/midpoints" => (
                200,
                fixture(include_str!("../tests/fixtures/midpoints.json")),
            ),
            "/prices" => (200, fixture(include_str!("../tests/fixtures/prices.json"))),
            "/books" => (
                200,
                json!([fixture(include_str!("../tests/fixtures/book.json"))]),
            ),
            p if p.starts_with("/v2/prices-history") => {
                let old = fixture(include_str!("../tests/fixtures/prices_history.json"));
                let data: Vec<Value> = old["history"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|h| json!({"timestamp": h["t"], "price": h["p"], "resolution_seconds": 0}))
                    .collect();
                (200, json!({ "data": data, "pagination": {"has_more": false} }))
            }
            _ => (404, json!({"error": "not found"})),
        })
        .await;
        let c = Clob::with_data_url(&f.url, &f.url);
        let yes = "111662129652828266889360374468657435151479595863413519836161861837506140152890";
        let no = "94483965432909797688470702512207472940215538148754820061518518664128018848687";
        let toks = vec![yes.to_string(), no.to_string()];

        let mids = c.midpoints(&toks).await.unwrap();
        assert_eq!(mids[yes], 0.9775);
        assert_eq!(mids[no], 0.0225);

        let px = c.best_prices(&toks).await.unwrap();
        assert_eq!(px[yes], (Some(0.977), Some(0.978)));
        assert_eq!(px[no], (Some(0.022), Some(0.023)));
        let body = f.log.lock().unwrap()[1].2.clone();
        assert_eq!(body[0], json!({"token_id": yes, "side": "BUY"}));
        assert_eq!(body[1], json!({"token_id": yes, "side": "SELL"}));

        let books = c.books(&toks[..1]).await.unwrap();
        assert_eq!(books[0].best_bid().unwrap().price, 0.978);
        assert_eq!(books[0].best_ask().unwrap().price, 0.979);

        let h = c
            .price_history(yes, 1796727000, 1796731000, 10)
            .await
            .unwrap();
        assert_eq!(h.len(), 6);
        assert_eq!(h[0], (1796727010, 0.978));
        assert_eq!(h[2], (1796728212, 0.9785));

        assert!(c.book("nope").await.is_err());
    }

    #[tokio::test]
    async fn batches_are_chunked() {
        let f = fake::serve(|_, _, _| (200, json!({}))).await;
        let c = Clob::new(&f.url);
        let toks: Vec<String> = (0..501).map(|i| i.to_string()).collect();
        c.midpoints(&toks).await.unwrap();
        c.best_prices(&toks).await.unwrap();
        let sizes: Vec<usize> = f
            .log
            .lock()
            .unwrap()
            .iter()
            .map(|c| c.2.as_array().unwrap().len())
            .collect();
        // midpoints: 500 + 1; prices: 250 tokens x 2 sides, twice, then 1 token x 2.
        assert_eq!(sizes, vec![500, 1, 500, 500, 2]);
    }

    #[tokio::test]
    async fn price_history_reads_v2_ranges_and_pages() {
        let day = 86_400;
        let (from, to) = (1_000_000, 1_000_000 + 40 * day);
        let f = fake::serve(move |_, path, _| {
            if path.contains("cursor=p2") {
                return (200, json!({"data": [{"timestamp": from + day, "price": 0.6, "resolution_seconds": 3600}],
                                    "pagination": {"has_more": false}}));
            }
            (
                200,
                json!({"data": [{"timestamp": to + day, "price": 0.7}, {"timestamp": from, "price": 0.5},
                                {"timestamp": from, "price": 0.5}],
                       "pagination": {"has_more": true, "next_cursor": "p2"}}),
            )
        })
        .await;
        let c = Clob::with_data_url(&f.url, &f.url);

        let long = c.price_history("T", from, to, 60).await.unwrap();
        assert_eq!(long, vec![(from, 0.5), (from + day, 0.6)], "paged, trimmed, sorted, deduped");
        c.price_history("T", from, from + 2 * day, 5).await.unwrap();

        let paths: Vec<String> = f.log.lock().unwrap().iter().map(|c| c.1.clone()).collect();
        assert!(paths[0].starts_with("/v2/prices-history") && paths[0].contains("interval=max"));
        assert!(paths[0].contains("bucket_seconds=43200") && paths[0].contains("token_id=T"));
        assert!(paths[1].contains("cursor=p2"));
        assert_eq!(query(&paths[2], "start"), from);
        assert_eq!(query(&paths[2], "end"), from + 2 * day);
        assert!(paths[2].contains("bucket_seconds=300"));
        assert!(c.price_history("T", to, from, 60).await.unwrap().is_empty());
    }
}
