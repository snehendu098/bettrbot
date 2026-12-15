use chrono::{DateTime, Duration, Utc};
use rust_decimal::Decimal;
use rust_decimal::prelude::ToPrimitive;
use serde::{Deserialize, Serialize};

use crate::clients::coingecko::{Pool, TokenInfo};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "safety_preset", rename_all = "lowercase")]
#[serde(rename_all = "lowercase")]
pub enum Preset {
    Strict,
    Balanced,
    Degen,
}

struct Thresholds {
    min_liquidity_usd: i64,
    min_pool_age: Duration,
    max_top10_percent: f64,
    min_gt_score: f64,
    allow_authorities: bool,
    allow_launchpad: bool,
    /// Largest single (unlabelled) holder; `None` = no limit.
    max_single_holder_pct: Option<f64>,
    /// Holder count fall over 7 days; `None` = no limit.
    max_holder_drop_7d_pct: Option<f64>,
}

impl Preset {
    /// Degen uses the Balanced findings as warnings and never blocks.
    fn thresholds(self) -> Thresholds {
        match self {
            Self::Strict => Thresholds {
                min_liquidity_usd: 100_000,
                min_pool_age: Duration::days(7),
                max_top10_percent: 50.0,
                min_gt_score: 50.0,
                allow_authorities: false,
                allow_launchpad: false,
                max_single_holder_pct: Some(15.0),
                max_holder_drop_7d_pct: Some(10.0),
            },
            Self::Balanced | Self::Degen => Thresholds {
                min_liquidity_usd: 20_000,
                min_pool_age: Duration::days(1),
                max_top10_percent: 80.0,
                min_gt_score: 0.0,
                allow_authorities: false,
                allow_launchpad: true,
                max_single_holder_pct: Some(30.0),
                max_holder_drop_7d_pct: Some(25.0),
            },
        }
    }

    pub fn slippage_bps(self) -> u16 {
        match self {
            Self::Strict => 100,
            Self::Balanced => 300,
            Self::Degen => 1_000,
        }
    }

    /// How far the executed price may sit from the Coingecko price.
    pub fn max_price_deviation(self) -> Decimal {
        match self {
            Self::Strict => Decimal::new(2, 2),
            Self::Balanced => Decimal::new(5, 2),
            Self::Degen => Decimal::new(15, 2),
        }
    }

    /// Perps: highest leverage allowed; `None` = the venue's maximum.
    pub fn max_leverage(self) -> Option<u32> {
        match self {
            Self::Strict => Some(2),
            Self::Balanced => Some(5),
            Self::Degen => None,
        }
    }

    /// Perps: the liquidation distance must cover this many typical daily moves.
    pub fn min_daily_moves_to_liquidation(self) -> Option<f64> {
        match self {
            Self::Strict => Some(3.0),
            Self::Balanced => Some(1.5),
            Self::Degen => None,
        }
    }

    /// Perps: how far the venue price may sit from the Coingecko price.
    pub fn max_mark_deviation(self) -> Decimal {
        match self {
            Self::Strict => Decimal::new(1, 2),
            Self::Balanced => Decimal::new(2, 2),
            Self::Degen => Decimal::new(5, 2),
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Verdict {
    pub is_allowed: bool,
    /// Plain-English findings, worst first. Under Degen these are warnings only.
    pub reasons: Vec<String>,
}

/// Judges a token for a newcomer. `pool` is the deepest pool Coingecko knows for it.
/// Holder and trader analytics from CoinGecko; each `None` when CoinGecko has no data
/// (tokens older than Sep 2023, beta gaps), and a `None` never blocks.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Signals {
    pub largest_holder_pct: Option<f64>,
    pub holders_change_7d_pct: Option<f64>,
    /// Of the top traders by realized PnL, how many hold none any more.
    pub top_traders_exited: Option<(usize, usize)>,
}

pub fn evaluate(
    info: &TokenInfo,
    pool: Option<&Pool>,
    signals: &Signals,
    preset: Preset,
    now: DateTime<Utc>,
) -> Verdict {
    let t = preset.thresholds();
    let mut reasons = findings(info, pool, now, &t);
    reasons.extend(signal_findings(signals, &t));
    let is_allowed = preset == Preset::Degen || reasons.is_empty();
    Verdict {
        is_allowed,
        reasons,
    }
}

/// What CoinGecko/GeckoTerminal said about a token, for the preview's safety card.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Checks {
    pub passed: bool,
    pub largest_holder_pct: Option<f64>,
    pub holders_change_7d_pct: Option<f64>,
    pub top_traders_exited: Option<(usize, usize)>,
    pub reasons: Vec<String>,
    pub liquidity_usd: Option<f64>,
    pub pool_age_days: Option<f64>,
    pub top10_percent: Option<f64>,
    pub gt_score: Option<f64>,
    /// `None` when CoinGecko doesn't know.
    pub honeypot: Option<bool>,
    pub mint_authority: Option<bool>,
    pub freeze_authority: Option<bool>,
    pub coingecko_price_usd: Option<f64>,
}

pub fn checks(
    info: &TokenInfo,
    pool: Option<&Pool>,
    signals: &Signals,
    price_usd: Option<f64>,
    verdict: &Verdict,
    now: DateTime<Utc>,
) -> Checks {
    let flag = |v: &Option<String>| match v.as_deref() {
        Some("yes") => Some(true),
        Some("no") => Some(false),
        _ => None,
    };
    Checks {
        passed: verdict.reasons.is_empty(),
        largest_holder_pct: signals.largest_holder_pct,
        holders_change_7d_pct: signals.holders_change_7d_pct,
        top_traders_exited: signals.top_traders_exited,
        reasons: verdict.reasons.clone(),
        liquidity_usd: pool.and_then(|p| p.reserve_usd.to_f64()),
        pool_age_days: pool
            .and_then(|p| p.created_at)
            .map(|created| ((now - created).num_hours() as f64 / 24.0 * 10.0).round() / 10.0),
        top10_percent: top10_percent(info),
        gt_score: info.gt_score.map(|s| s.round()),
        honeypot: flag(&info.is_honeypot),
        mint_authority: flag(&info.mint_authority),
        freeze_authority: flag(&info.freeze_authority),
        coingecko_price_usd: price_usd,
    }
}

fn findings(
    info: &TokenInfo,
    pool: Option<&Pool>,
    now: DateTime<Utc>,
    t: &Thresholds,
) -> Vec<String> {
    let mut reasons = Vec::new();
    if info.is_honeypot.as_deref() == Some("yes") {
        reasons.push("flagged as a honeypot: you may not be able to sell".into());
    }
    if !t.allow_authorities && info.mint_authority.as_deref() == Some("yes") {
        reasons.push("the creator can still mint more tokens".into());
    }
    if !t.allow_authorities && info.freeze_authority.as_deref() == Some("yes") {
        reasons.push("the creator can freeze your tokens".into());
    }
    if !t.allow_launchpad
        && info
            .launchpad_details
            .as_ref()
            .is_some_and(|l| l.completed != Some(true))
    {
        reasons.push("still on a launchpad bonding curve".into());
    }
    match pool {
        None => reasons.push("no trading pool found".into()),
        Some(pool) => reasons.extend(pool_findings(pool, now, t)),
    }
    if let Some(top10) = top10_percent(info).filter(|p| *p > t.max_top10_percent) {
        reasons.push(format!("top 10 wallets hold {top10:.0}% of supply"));
    }
    if let Some(score) = info.gt_score.filter(|s| *s < t.min_gt_score) {
        reasons.push(format!("low GeckoTerminal score ({score:.0}/100)"));
    }
    reasons
}

fn signal_findings(signals: &Signals, t: &Thresholds) -> Vec<String> {
    let mut reasons = Vec::new();
    if let Some(pct) = signals.largest_holder_pct.filter(|p| t.max_single_holder_pct.is_some_and(|max| *p > max)) {
        reasons.push(format!("one wallet holds {pct:.0}% of supply"));
    }
    if let Some(change) = signals.holders_change_7d_pct.filter(|c| t.max_holder_drop_7d_pct.is_some_and(|max| -*c > max)) {
        reasons.push(format!("holders down {:.0}% in 7 days", -change));
    }
    reasons
}

/// Biggest holder that isn't a labelled program/exchange account (pools, burn, CEX wallets).
/// ponytail: label heuristic; CoinGecko's generic "Wallet N" labels count as people.
pub fn largest_holder_pct(holders: &[crate::clients::coingecko_onchain::TopHolder]) -> Option<f64> {
    let is_person = |label: &Option<String>| {
        label.as_deref().is_none_or(|l| l.strip_prefix("Wallet ").is_some_and(|n| n.chars().all(|c| c.is_ascii_digit())))
    };
    holders.iter().filter(|h| is_person(&h.label)).filter_map(|h| h.percentage).reduce(f64::max)
}

/// Percent change from the first to the last holder count.
pub fn holders_change_pct(counts: &[u64]) -> Option<f64> {
    let (first, last) = (*counts.first()? as f64, *counts.last()? as f64);
    (first > 0.0).then(|| ((last - first) / first * 1000.0).round() / 10.0 + 0.0)
}

/// (top traders with no balance left, top traders with a known balance).
pub fn traders_exited(traders: &[crate::clients::coingecko_onchain::TopTrader]) -> Option<(usize, usize)> {
    let balances: Vec<f64> = traders.iter().filter_map(|t| t.token_balance).collect();
    (!balances.is_empty()).then(|| (balances.iter().filter(|b| **b < 1e-6).count(), balances.len()))
}

fn pool_findings(pool: &Pool, now: DateTime<Utc>, t: &Thresholds) -> Vec<String> {
    let mut reasons = Vec::new();
    if pool.reserve_usd < Decimal::from(t.min_liquidity_usd) {
        reasons.push(format!("only ${} of liquidity", pool.reserve_usd.round()));
    }
    if let Some(age) = pool
        .created_at
        .map(|created| now - created)
        .filter(|age| *age < t.min_pool_age)
    {
        reasons.push(format!("pool is only {}h old", age.num_hours()));
    }
    reasons
}

fn top10_percent(info: &TokenInfo) -> Option<f64> {
    let distribution = info.holders.as_ref()?.distribution_percentage.as_ref()?;
    distribution
        .get("top_10")?
        .parse::<Decimal>()
        .ok()?
        .to_f64()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn info(top10: &str, mint_authority: &str, gt_score: f64) -> TokenInfo {
        TokenInfo {
            address: "MINT".into(),
            symbol: "TKN".into(),
            decimals: 6,
            coingecko_coin_id: None,
            gt_score: Some(gt_score),
            gt_verified: false,
            mint_authority: Some(mint_authority.into()),
            freeze_authority: Some("no".into()),
            is_honeypot: Some("unknown".into()),
            holders: Some(crate::clients::coingecko::Holders {
                distribution_percentage: Some(HashMap::from([("top_10".into(), top10.into())])),
            }),
            launchpad_details: None,
        }
    }

    #[test]
    fn checks_show_what_coingecko_saw() {
        let now = Utc::now();
        let info = info("62.5", "yes", 31.0);
        let pool = pool(150_000, 72, now);
        let verdict = evaluate(&info, Some(&pool), &Signals::default(), Preset::Balanced, now);
        let c = checks(&info, Some(&pool), &Signals::default(), Some(0.0021), &verdict, now);
        assert_eq!(c.liquidity_usd, Some(150_000.0));
        assert_eq!(c.pool_age_days, Some(3.0));
        assert_eq!(c.top10_percent, Some(62.5));
        assert_eq!(c.gt_score, Some(31.0));
        assert_eq!((c.honeypot, c.mint_authority, c.freeze_authority), (None, Some(true), Some(false)));
        assert_eq!(c.coingecko_price_usd, Some(0.0021));
        assert!(!c.passed);
        assert_eq!(c.reasons, verdict.reasons);
        let none = checks(&info, None, &Signals::default(), None, &verdict, now);
        assert_eq!((none.liquidity_usd, none.pool_age_days), (None, None));
    }

    fn pool(reserve_usd: i64, age_hours: i64, now: DateTime<Utc>) -> Pool {
        Pool {
            address: "POOL".into(),
            dex: "orca".into(),
            base_mint: "MINT".into(),
            quote_mint: "SOL".into(),
            reserve_usd: Decimal::from(reserve_usd),
            created_at: Some(now - Duration::hours(age_hours)),
            buys_24h: 10,
            sells_24h: 10,
        }
    }

    #[test]
    fn strict_allows_established_token() {
        let now = Utc::now();
        let verdict = evaluate(
            &info("40.36", "no", 54.3),
            Some(&pool(180_000, 24 * 200, now)),
            &Signals::default(),
            Preset::Strict,
            now,
        );
        assert_eq!(
            verdict,
            Verdict {
                is_allowed: true,
                reasons: vec![]
            }
        );
    }

    #[test]
    fn strict_blocks_fresh_rug() {
        let now = Utc::now();
        let verdict = evaluate(
            &info("92", "yes", 12.0),
            Some(&pool(8_000, 2, now)),
            &Signals::default(),
            Preset::Strict,
            now,
        );
        assert!(!verdict.is_allowed);
        assert_eq!(verdict.reasons.len(), 5);
        assert!(
            verdict
                .reasons
                .contains(&"the creator can still mint more tokens".to_string())
        );
    }

    #[test]
    fn degen_warns_but_allows() {
        let now = Utc::now();
        let verdict = evaluate(
            &info("92", "yes", 12.0),
            Some(&pool(8_000, 2, now)),
            &Signals::default(),
            Preset::Degen,
            now,
        );
        assert!(verdict.is_allowed);
        assert!(!verdict.reasons.is_empty());
    }

    #[test]
    fn blocks_tokens_without_pools() {
        let now = Utc::now();
        assert!(!evaluate(&info("10", "no", 90.0), None, &Signals::default(), Preset::Balanced, now).is_allowed);
    }

    #[test]
    fn holder_signals_block_per_preset_and_unknown_never_blocks() {
        use crate::clients::coingecko_onchain::{TopHolder, TopTrader};
        let holder = |label: Option<&str>, pct: f64| TopHolder { address: "A".into(), label: label.map(Into::into), percentage: Some(pct) };
        let holders = [holder(Some("Raydium Authority V4"), 60.0), holder(Some("Wallet 3"), 20.0), holder(None, 12.0)];
        assert_eq!(largest_holder_pct(&holders), Some(20.0), "program accounts are skipped");
        assert_eq!(holders_change_pct(&[1000, 950, 800]), Some(-20.0));
        assert_eq!(holders_change_pct(&[]), None);
        let trader = |balance: Option<f64>| TopTrader { address: "T".into(), realized_pnl_usd: None, unrealized_pnl_usd: None, token_balance: balance, label: None };
        assert_eq!(traders_exited(&[trader(Some(0.0)), trader(Some(5.0)), trader(None)]), Some((1, 2)));

        let signals = Signals { largest_holder_pct: Some(20.0), holders_change_7d_pct: Some(-20.0), top_traders_exited: Some((9, 10)) };
        let t = |p: Preset| signal_findings(&signals, &p.thresholds());
        assert_eq!(t(Preset::Strict), ["one wallet holds 20% of supply", "holders down 20% in 7 days"]);
        assert!(t(Preset::Balanced).is_empty(), "20% and -20% are within balanced limits");
        assert!(signal_findings(&Signals::default(), &Preset::Strict.thresholds()).is_empty());
    }
}
