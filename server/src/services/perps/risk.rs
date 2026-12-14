use rust_decimal::Decimal;

use crate::services::spot::safety::{Preset, Verdict};

/// What the risk check needs to judge one perp open.
pub struct Exposure {
    pub symbol: String,
    pub leverage: u32,
    pub venue_max_leverage: u32,
    /// Typical daily move as a fraction (0.04 = 4%), from Coingecko closes.
    pub daily_volatility: Option<f64>,
    pub venue_price: Decimal,
    pub coingecko_price: Decimal,
}

pub fn evaluate(exposure: &Exposure, preset: Preset) -> Verdict {
    let mut blocking = Vec::new();
    let mut warnings = Vec::new();
    let e = exposure;

    if e.leverage > e.venue_max_leverage {
        blocking.push(format!("{}x is above the venue maximum of {}x", e.leverage, e.venue_max_leverage));
    }
    if let Some(cap) = preset.max_leverage().filter(|cap| e.leverage > *cap) {
        blocking.push(format!("{}x is above your limit of {cap}x", e.leverage));
    }
    if let Some(reason) = liquidation_reason(e) {
        match preset.min_daily_moves_to_liquidation() {
            Some(min) if daily_moves_to_liquidation(e).is_some_and(|moves| moves < min) => blocking.push(reason),
            _ => warnings.push(reason),
        }
    }
    let deviation = price_deviation(e.venue_price, e.coingecko_price);
    if deviation.is_none_or(|d| d > preset.max_mark_deviation()) {
        let percent = deviation.map_or("?".into(), |d| (d * Decimal::ONE_HUNDRED).round_dp(1).to_string());
        blocking.push(format!("venue price is {percent}% away from Coingecko"));
    }

    let is_allowed = blocking.is_empty();
    blocking.extend(warnings);
    Verdict { is_allowed, reasons: blocking }
}

/// Plain-English liquidation risk, shown when a couple of typical days could liquidate.
fn liquidation_reason(e: &Exposure) -> Option<String> {
    let moves = daily_moves_to_liquidation(e)?;
    let volatility = e.daily_volatility?;
    (moves < WARN_BELOW_DAILY_MOVES).then(|| {
        format!(
            "{} moves ~{:.1}%/day; at {}x a {:.0}% move liquidates you",
            e.symbol,
            volatility * 100.0,
            e.leverage,
            liquidation_distance(e.leverage) * 100.0
        )
    })
}

const WARN_BELOW_DAILY_MOVES: f64 = 3.0;

/// ponytail: ignores maintenance margin and fees, so real liquidation comes a bit sooner;
/// the venue's own liquidation price is shown on the receipt.
pub fn liquidation_distance(leverage: u32) -> f64 {
    1.0 / f64::from(leverage.max(1))
}

fn daily_moves_to_liquidation(e: &Exposure) -> Option<f64> {
    let volatility = e.daily_volatility.filter(|v| *v > 0.0)?;
    Some(liquidation_distance(e.leverage) / volatility)
}

/// Standard deviation of daily log returns.
pub fn daily_volatility(closes: &[f64]) -> Option<f64> {
    let prices: Vec<f64> = closes.iter().copied().filter(|p| *p > 0.0).collect();
    let returns: Vec<f64> = prices.windows(2).map(|w| (w[1] / w[0]).ln()).collect();
    if returns.len() < 2 {
        return None;
    }
    let mean = returns.iter().sum::<f64>() / returns.len() as f64;
    let variance = returns.iter().map(|r| (r - mean).powi(2)).sum::<f64>() / (returns.len() - 1) as f64;
    Some(variance.sqrt())
}

fn price_deviation(venue: Decimal, reference: Decimal) -> Option<Decimal> {
    (!reference.is_zero()).then(|| (venue - reference).abs() / reference)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exposure(leverage: u32, volatility: f64, venue_price: i64) -> Exposure {
        Exposure {
            symbol: "SOL".into(),
            leverage,
            venue_max_leverage: 25,
            daily_volatility: Some(volatility),
            venue_price: Decimal::from(venue_price),
            coingecko_price: Decimal::from(100),
        }
    }

    #[test]
    fn strict_allows_low_leverage_on_calm_market() {
        let verdict = evaluate(&exposure(2, 0.04, 100), Preset::Strict);
        assert_eq!(verdict, Verdict { is_allowed: true, reasons: vec![] });
    }

    #[test]
    fn strict_blocks_high_leverage_and_explains_liquidation() {
        let verdict = evaluate(&exposure(20, 0.04, 100), Preset::Strict);
        assert!(!verdict.is_allowed);
        assert!(verdict.reasons.contains(&"20x is above your limit of 2x".to_string()));
        assert!(verdict.reasons.iter().any(|r| r == "SOL moves ~4.0%/day; at 20x a 5% move liquidates you"));
    }

    #[test]
    fn degen_warns_on_liquidation_risk_but_blocks_venue_max_and_bad_price() {
        let risky = evaluate(&exposure(20, 0.04, 100), Preset::Degen);
        assert!(risky.is_allowed);
        assert_eq!(risky.reasons.len(), 1);

        assert!(!evaluate(&exposure(30, 0.04, 100), Preset::Degen).is_allowed);
        assert!(!evaluate(&exposure(2, 0.04, 110), Preset::Degen).is_allowed);
    }

    #[test]
    fn computes_daily_volatility() {
        assert_eq!(daily_volatility(&[100.0, 100.0, 100.0]), Some(0.0));
        let vol = daily_volatility(&[100.0, 110.0, 100.0, 110.0]).unwrap();
        assert!((vol - 0.1101).abs() < 0.001, "{vol}");
        assert_eq!(daily_volatility(&[1.0]), None);
    }
}
