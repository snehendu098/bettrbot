//! Reply texts for X. No URLs: X bills posts with links far higher.

use rust_decimal::Decimal;

use crate::services::intent::{ParseError, PerpAction, PerpSide, Side};
use crate::services::perps::venues::VenueError;
use crate::services::perps::{self, PerpError};
use crate::services::spot::{Receipt, SpotError};

const MAX_CHARS: usize = 280;
/// Explorer link for a confirmed transaction; X counts any link as 23 characters.
const TX_URL: &str = "https://solscan.io/tx/";
const LINK_CHARS: usize = 24; // newline + t.co length
const MAX_REASONS: usize = 3;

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
    with_tx(format!("{trade} via {}{pool}.", quote.route.provider.name()), &receipt.signature)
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
        SpotError::DryRun(preview) => clip(format!("{}.", capitalize(preview))),
        SpotError::Blocked { symbol, reasons } => {
            let shown: Vec<&str> = reasons
                .iter()
                .take(MAX_REASONS)
                .map(String::as_str)
                .collect();
            clip(format!(
                "Didn't trade ${symbol}: {}.",
                shown.join("; ")
            ))
        }
        SpotError::Internal(_) => {
            "Didn't trade: something went wrong on our side. Try again in a minute.".into()
        }
        _ => clip(format!("Didn't trade: {error}.")),
    }
}

/// What a check-only run would do, as a sentence: "would close…" -> "Would close…".
fn capitalize(text: &str) -> String {
    let mut chars = text.chars();
    chars.next().map(|first| first.to_uppercase().chain(chars).collect()).unwrap_or_default()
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
    let (size, symbol, venue) = (receipt.size.round_dp(4).normalize(), &receipt.symbol, receipt.venue.name());
    let trade = match (receipt.action, &receipt.quote) {
        (PerpAction::Open { margin_usd, leverage, limit: Some(price), exits, .. }, _) if receipt.resting => format!(
            "Placed a limit {side} for {size} ${symbol} at ${} on {venue}, {leverage}x on ${} margin.{}",
            price.normalize(),
            margin_usd.normalize(),
            exits_sentence(exits)
        ),
        (PerpAction::Open { margin_usd, leverage, exits, .. }, Some(quote)) => {
            let price = receipt.fill_price.unwrap_or(quote.venue_price);
            let liq = perps::rough_liquidation_price(receipt.side, price, leverage)
                .map(|p| format!(" Liq ~${}.", p.round_dp(2).normalize()))
                .unwrap_or_default();
            let risk = quote.verdict.reasons.first().cloned().or_else(|| {
                quote.daily_volatility.map(|v| format!("{symbol} moves ~{:.1}%/day", v * 100.0))
            });
            let risk = risk.map(|r| format!(" {r}.")).unwrap_or_default();
            format!(
                "Opened {size} ${symbol} {side}{at} on {venue}, {leverage}x on ${} margin.{}{liq}{risk}",
                margin_usd.normalize(),
                exits_sentence(exits)
            )
        }
        (PerpAction::Close { percent }, _) if percent < Decimal::ONE_HUNDRED => {
            format!("Closed {}% ({size} ${symbol} {side}){at} on {venue}.", percent.normalize())
        }
        (PerpAction::Cancel, _) => format!("Cancelled your ${symbol} orders on {venue}."),
        (PerpAction::SetExits(exits), _) => {
            format!("Set{} on your ${symbol} {side} on {venue}.", perps::exits_text(exits))
        }
        _ => format!("Closed {size} ${symbol} {side}{at} on {venue}."),
    };
    match &receipt.signature {
        Some(signature) => with_tx(trade, signature),
        None => clip(trade),
    }
}

fn exits_sentence(exits: crate::services::intent::Exits) -> String {
    let text = perps::exits_text(exits);
    if text.is_empty() { text } else { format!("{text}.") }
}

pub fn perp_error(error: &PerpError) -> String {
    match error {
        PerpError::Account(error) => spot_error(error),
        PerpError::Blocked { symbol, reasons } => {
            let shown: Vec<&str> = reasons.iter().take(MAX_REASONS).map(String::as_str).collect();
            clip(format!("Didn't open ${symbol}: {}.", shown.join("; ")))
        }
        PerpError::Internal(_) | PerpError::Venue(VenueError::Venue(_)) => {
            "Didn't trade: the venue didn't take the order. Try again in a minute.".into()
        }
        _ => clip(format!("Didn't trade: {error}.")),
    }
}

pub fn invalid_command(error: &ParseError) -> String {
    clip(format!(
        "{error}. Try: s b BONK 0.1 (buy with 0.1 SOL), s s BONK 1000 (sell), \
         p l SOL 20 3x (long $20 at 3x), p c SOL 50% (close half)"
    ))
}

fn to_units(raw: Decimal, decimals: u8) -> Decimal {
    (raw / Decimal::from(10u64.pow(decimals.into()))).normalize()
}

/// `body`, clipped to leave room for the tx link on its own line.
fn with_tx(body: String, signature: &str) -> String {
    format!("{}\n{TX_URL}{signature}", clip_to(body, MAX_CHARS - LINK_CHARS))
}

/// Adds a sentence after the body, keeping a trailing tx link last.
pub fn with_note(reply: &str, note: &str) -> String {
    match reply.rsplit_once('\n') {
        Some((body, link)) if link.starts_with(TX_URL) => {
            format!("{}\n{link}", clip_to(format!("{body} {note}"), MAX_CHARS - LINK_CHARS))
        }
        _ => clip(format!("{reply} {note}")),
    }
}

pub fn clip(text: String) -> String {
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

    #[test]
    fn dry_run_reply_says_nothing_was_sent() {
        let text = spot_error(&SpotError::DryRun("would buy 27.45 $WIF for 0.05 SOL via Orca".into()));
        assert_eq!(text, "Would buy 27.45 $WIF for 0.05 SOL via Orca.");
    }

    fn perp_receipt_for(action: PerpAction, resting: bool) -> perps::Receipt {
        perps::Receipt {
            venue: crate::services::intent::PerpVenue::Phoenix,
            symbol: "SOL".into(),
            action,
            side: PerpSide::Long,
            size: Decimal::new(9, 2),
            fill_price: None,
            resting,
            quote: None,
            signature: Some("5xKqAbcdefgh".into()),
        }
    }

    #[test]
    fn perp_management_replies_say_what_happened() {
        use crate::services::intent::Exits;
        let exits = Exits { take_profit: Some(crate::services::intent::ExitPrice::At(Decimal::from(60))), stop_loss: Some(crate::services::intent::ExitPrice::At(Decimal::from(52))) };
        let cases = [
            (PerpAction::Close { percent: Decimal::from(50) }, "Closed 50% (0.09 $SOL long) on Phoenix."),
            (PerpAction::Close { percent: Decimal::ONE_HUNDRED }, "Closed 0.09 $SOL long on Phoenix."),
            (PerpAction::Cancel, "Cancelled your $SOL orders on Phoenix."),
            (PerpAction::SetExits(exits), "Set TP $60, SL $52 on your $SOL long on Phoenix."),
        ];
        for (action, expected) in cases {
            let text = perp_receipt(&perp_receipt_for(action, false));
            assert!(text.starts_with(expected), "{text}");
            assert!(text.ends_with("\nhttps://solscan.io/tx/5xKqAbcdefgh"), "{text}");
        }
    }

    #[test]
    fn note_goes_before_tx_link_and_long_text_keeps_link_whole() {
        let sig = "5".repeat(88);
        let reply = with_tx("Bought 1 $X for 0.1 SOL.".into(), &sig);
        let noted = with_note(&reply, "DCA 1/5.");
        assert_eq!(noted, format!("Bought 1 $X for 0.1 SOL. DCA 1/5.\n{TX_URL}{sig}"));
        let long = with_note(&reply, &"y".repeat(400));
        assert!(long.ends_with(&format!("\n{TX_URL}{sig}")));
        assert_eq!(long.split('\n').next().unwrap().chars().count(), MAX_CHARS - LINK_CHARS);
    }

    #[test]
    fn resting_limit_reply_says_placed_not_opened() {
        let action = PerpAction::Open {
            side: PerpSide::Long,
            margin_usd: Decimal::from(5),
            leverage: 3,
            limit: Some(Decimal::from(50)),
            exits: Default::default(),
            trail_pct: None,
        };
        let text = perp_receipt(&perp_receipt_for(action, true));
        assert!(text.starts_with("Placed a limit long for 0.09 $SOL at $50 on Phoenix, 3x on $5 margin."), "{text}");
    }
}
