//! Reply texts for X. No URLs: X bills posts with links far higher.

use rust_decimal::Decimal;

use crate::services::intent::{Outcome, ParseError, PerpAction, PerpSide, PredictAction, Side};
use crate::services::perps::venues::VenueError;
use crate::services::perps::{self, PerpError};
use crate::repo::predict::CachedMarket;
use crate::services::predict::{self, PredictError};
use crate::services::spot::{Receipt, SpotError};

const MAX_CHARS: usize = 280;
const ATTRIBUTION: &str = "Data: CoinGecko";
const MAX_REASONS: usize = 3;
const PREDICT_ATTRIBUTION: &str = "Data: Jupiter";
const MAX_TITLE_CHARS: usize = 120;

pub fn receipt(receipt: &Receipt) -> String {
    let quote = &receipt.quote;
    let info = &quote.market.info;
    let sol = to_units(quote.sol_lamports.into(), 9);
    let tokens = to_units(quote.token_raw.into(), info.decimals);
    let usd = (sol * quote.market.sol_usd).round_dp(2);
    let verb = match (quote.side, receipt.is_confirmed) {
        (Side::Buy, true) => "Bought",
        (Side::Sell, true) => "Sold",
        (Side::Buy, false) => "Buy sent:",
        (Side::Sell, false) => "Sell sent:",
    };
    let trade = format!(
        "{verb} {} ${} for {sol} SOL (~${usd})",
        tokens.round_dp(4),
        info.symbol
    );
    let pool = if quote.route.pinned { ", top pool" } else { "" };
    let signature: String = receipt.signature.chars().take(8).collect();
    clip(format!(
        "{trade} via {}{pool}. Tx {signature}…\n{ATTRIBUTION}",
        quote.route.provider.name()
    ))
}

/// What a spot trade would do, for dry runs.
pub fn spot_preview(quote: &crate::services::spot::Quote) -> String {
    let info = &quote.market.info;
    let sol = to_units(quote.sol_lamports.into(), 9);
    let tokens = to_units(quote.token_raw.into(), info.decimals).round_dp(4);
    let verb = match quote.side {
        Side::Buy => "buy",
        Side::Sell => "sell",
    };
    format!("would {verb} {tokens} ${} for {sol} SOL via {}", info.symbol, quote.route.provider.name())
}

pub fn spot_error(error: &SpotError) -> String {
    match error {
        SpotError::DryRun(preview) => clip(format!("Dry run, nothing sent: {preview}.")),
        SpotError::Blocked { symbol, reasons } => {
            let shown: Vec<&str> = reasons
                .iter()
                .take(MAX_REASONS)
                .map(String::as_str)
                .collect();
            clip(format!(
                "Didn't trade ${symbol}: {}.\n{ATTRIBUTION}",
                shown.join("; ")
            ))
        }
        SpotError::Internal(_) => {
            "Didn't trade: something went wrong on our side. Try again in a minute.".into()
        }
        _ => clip(format!("Didn't trade: {error}.")),
    }
}

pub fn perp_receipt(receipt: &perps::Receipt) -> String {
    let side = match receipt.side {
        PerpSide::Long => "long",
        PerpSide::Short => "short",
    };
    let at = receipt
        .fill_price
        .map(|p| format!(" at ${}", p.round_dp(4).normalize()))
        .unwrap_or_default();
    let size = receipt.size.round_dp(4).normalize();
    let venue = receipt.venue.name();
    let tx: String = receipt.signature.iter().flat_map(|s| s.chars().take(8)).collect();
    let trade = match (receipt.action, &receipt.quote) {
        (PerpAction::Open { margin_usd, leverage, .. }, Some(quote)) => {
            let price = receipt.fill_price.unwrap_or(quote.venue_price);
            let liq = perps::rough_liquidation_price(receipt.side, price, leverage)
                .map(|p| format!(" Liq ~${}.", p.round_dp(2).normalize()))
                .unwrap_or_default();
            let risk = quote.verdict.reasons.first().cloned().or_else(|| {
                quote.daily_volatility.map(|v| format!("{} moves ~{:.1}%/day", receipt.symbol, v * 100.0))
            });
            let risk = risk.map(|r| format!(" {r}.")).unwrap_or_default();
            format!(
                "Opened {size} ${} {side}{at} on {venue}, {leverage}x on ${} margin.{liq}{risk}",
                receipt.symbol,
                margin_usd.normalize()
            )
        }
        _ => format!("Closed {size} ${} {side}{at} on {venue}.", receipt.symbol),
    };
    clip(format!("{trade} Tx {tx}…\n{ATTRIBUTION}"))
}

pub fn perp_error(error: &PerpError) -> String {
    match error {
        PerpError::Account(error) => spot_error(error),
        PerpError::Blocked { symbol, reasons } => {
            let shown: Vec<&str> = reasons.iter().take(MAX_REASONS).map(String::as_str).collect();
            clip(format!("Didn't open ${symbol}: {}.\n{ATTRIBUTION}", shown.join("; ")))
        }
        PerpError::Internal(_) | PerpError::Venue(VenueError::Venue(_)) => {
            "Didn't trade: the venue didn't take the order. Try again in a minute.".into()
        }
        _ => clip(format!("Didn't trade: {error}.")),
    }
}

pub fn predict_receipt(receipt: &predict::Receipt) -> String {
    let title = shorten(&receipt.market.title, MAX_TITLE_CHARS);
    let tx: String = receipt.signature.chars().take(8).collect();
    let code = &receipt.code;
    let trade = match receipt.action {
        PredictAction::Buy { outcome, usd } => {
            let (label, cents) = outcome_price(&receipt.market, outcome);
            format!("Bought {label} for ${} on \"{title}\" at {cents:.0}¢ ({code}). Fills shortly.", usd.normalize())
        }
        PredictAction::Close => format!("Sold your position on \"{title}\" ({code})."),
    };
    format!("{trade} Tx {tx}…\n{PREDICT_ATTRIBUTION}")
}

/// What a prediction order would do, for dry runs.
pub fn predict_preview(market: &CachedMarket, code: &str, action: PredictAction) -> String {
    let title = shorten(&market.title, MAX_TITLE_CHARS);
    match action {
        PredictAction::Buy { outcome, usd } => {
            let (label, cents) = outcome_price(market, outcome);
            format!("would buy {label} for ${} on \"{title}\" at {cents:.0}¢ ({code})", usd.normalize())
        }
        PredictAction::Close => format!("would sell your position on \"{title}\" ({code})"),
    }
}

fn outcome_price(market: &CachedMarket, outcome: Outcome) -> (&'static str, f64) {
    match outcome {
        Outcome::Yes => ("Yes", market.yes_price * 100.0),
        Outcome::No => ("No", market.no_price * 100.0),
    }
}

pub fn predict_error(error: &PredictError) -> String {
    match error {
        PredictError::Account(error) => spot_error(error),
        PredictError::Internal(_) => "Didn't trade: the market didn't take the order. Try again in a minute.".into(),
        _ => clip(format!("Didn't trade: {error}.")),
    }
}

pub fn invalid_command(error: &ParseError) -> String {
    clip(format!(
        "{error}. Try: s b BONK 0.1 (buy with 0.1 SOL), s s BONK 1000 (sell), \
         p l SOL 20 3x (long $20 at 3x), p c SOL, m y K7Q2 $5 (bet Yes)"
    ))
}

fn to_units(raw: Decimal, decimals: u8) -> Decimal {
    (raw / Decimal::from(10u64.pow(decimals.into()))).normalize()
}

fn shorten(text: &str, max_chars: usize) -> String {
    clip_to(text.to_owned(), max_chars)
}

fn clip(text: String) -> String {
    clip_to(text, MAX_CHARS)
}

fn clip_to(text: String, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text;
    }
    let mut clipped: String = text.chars().take(max_chars - 1).collect();
    clipped.push('…');
    clipped
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocked_reply_lists_reasons_without_links() {
        let error = SpotError::Blocked {
            symbol: "RUG".into(),
            reasons: vec![
                "the creator can still mint more tokens".into(),
                "only $8000 of liquidity".into(),
            ],
        };
        let text = spot_error(&error);
        assert!(text.starts_with("Didn't trade $RUG: the creator can still mint"));
        assert!(!text.contains("http"));
        assert!(text.chars().count() <= MAX_CHARS);
    }

    #[test]
    fn clips_long_text() {
        assert_eq!(clip("x".repeat(400)).chars().count(), MAX_CHARS);
    }

    fn market(title: &str) -> crate::repo::predict::CachedMarket {
        crate::repo::predict::CachedMarket {
            id: 1,
            market_id: "POLY-1".into(),
            title: title.into(),
            event_title: "Event".into(),
            yes_price: 0.38,
            no_price: 0.63,
            closes_at: chrono::Utc::now(),
            is_open: true,
        }
    }

    #[test]
    fn predict_buy_receipt_names_market_price_and_source() {
        let receipt = crate::services::predict::Receipt {
            market: market("BTC above $100k Dec 31?"),
            code: "K7Q2".into(),
            action: PredictAction::Buy { outcome: Outcome::Yes, usd: Decimal::TEN },
            orders: 1,
            signature: "5xKqAbcdefgh".into(),
        };
        let text = predict_receipt(&receipt);
        assert_eq!(
            text,
            "Bought Yes for $10 on \"BTC above $100k Dec 31?\" at 38¢ (K7Q2). Fills shortly. Tx 5xKqAbcd…\nData: Jupiter"
        );
    }

    #[test]
    fn predict_close_receipt_and_long_titles_stay_short() {
        let receipt = crate::services::predict::Receipt {
            market: market(&"very long market title ".repeat(20)),
            code: "K7Q2".into(),
            action: PredictAction::Close,
            orders: 2,
            signature: "5xKqAbcdefgh".into(),
        };
        let text = predict_receipt(&receipt);
        assert!(text.starts_with("Sold your position on"));
        assert!(text.chars().count() <= MAX_CHARS);
        assert!(text.ends_with("Data: Jupiter"), "{text}");
        assert!(!text.contains("http"));
    }

    #[test]
    fn dry_run_reply_says_nothing_was_sent() {
        let text = spot_error(&SpotError::DryRun("would buy Yes for $5 on \"Fed\" at 78¢ (TD14)".into()));
        assert_eq!(text, "Dry run, nothing sent: would buy Yes for $5 on \"Fed\" at 78¢ (TD14).");
    }

    #[test]
    fn predict_preview_matches_receipt_wording() {
        let buy = PredictAction::Buy { outcome: Outcome::No, usd: Decimal::from(5) };
        assert_eq!(
            predict_preview(&market("Fed cut?"), "TD14", buy),
            "would buy No for $5 on \"Fed cut?\" at 63¢ (TD14)"
        );
        assert_eq!(
            predict_preview(&market("Fed cut?"), "TD14", PredictAction::Close),
            "would sell your position on \"Fed cut?\" (TD14)"
        );
    }
}
