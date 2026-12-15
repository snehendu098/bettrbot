//! Commands from the extension and the web app, through the bot's own pipeline: `preview` shows
//! what the bot would reply without trading; `execute` trades (behind the app's confirm step).

use serde::Serialize;
use uuid::Uuid;

use crate::services::intent::{self, Intent, Side};
use crate::services::perps::{self, PerpError, PerpRequest};
use crate::services::replies;
use crate::services::spot::{self, SpotError, SpotRequest};
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    /// Every check passed: tweeting this would trade.
    Ok,
    /// A rule, cap, safety check or market fact would stop it.
    Blocked,
    /// Not a command the bot understands.
    Invalid,
    /// The user must finish setup in the app first.
    NotSetUp,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Product {
    Spot,
    Perp,
}

#[derive(Debug, Serialize)]
pub struct Preview {
    pub status: Status,
    pub product: Option<Product>,
    /// Exactly what the bot would reply.
    pub reply: String,
    /// CoinGecko's safety checks on the token, spot only.
    pub coingecko: Option<crate::services::spot::safety::Checks>,
}

/// Runs the real trade pipeline with `dry_run`, so the preview can't drift from the bot.
pub async fn preview(state: &AppState, user_id: Uuid, text: &str) -> Preview {
    run(state, user_id, text, true).await
}

/// Trades `text` for the user, exactly as a tweet would (same rules, caps and checks).
pub async fn execute(state: &AppState, user_id: Uuid, text: &str) -> Preview {
    run(state, user_id, text, false).await
}

async fn run(state: &AppState, user_id: Uuid, text: &str, dry_run: bool) -> Preview {
    let intent = match intent::parse(text) {
        Ok(intent) => intent,
        Err(error) => {
            return Preview {
                status: Status::Invalid,
                product: None,
                reply: replies::invalid_command(&error),
                coingecko: None,
            };
        }
    };
    let mut coingecko = None;
    let (status, product, reply) = match intent {
        Intent::Spot(intent) => {
            // Alongside the pipeline, so the safety card adds no latency. Buy previews only:
            // sells are never blocked, so the card would only slow them down.
            let checks = async {
                match dry_run && intent.side == Side::Buy {
                    true => spot::coingecko_checks(state, user_id, &intent.token).await,
                    false => None,
                }
            };
            let request = SpotRequest { user_id, post_id: None, intent: intent.clone(), dry_run };
            let (result, checks) = tokio::join!(spot::execute(state, &request), checks);
            coingecko = checks;
            match result {
                Ok(receipt) => (Status::Ok, Product::Spot, replies::receipt(&receipt)),
                Err(SpotError::DryRun(preview)) if intent.options.waits() => {
                    let wait = match (intent.options.limit, intent.options.market_cap) {
                        (Some(price), _) => format!("price ≤${}", price.normalize()),
                        (_, cap) => format!("market cap ≥${}", cap.unwrap_or_default().normalize()),
                    };
                    (Status::Ok, Product::Spot, format!("Would wait until {wait} (up to 7d), then {}.", preview.trim_start_matches("would ")))
                }
                Err(error) => (spot_status(&error), Product::Spot, replies::spot_error(&error)),
            }
        }
        Intent::Account(query) => {
            return match crate::services::account_replies::reply(state, user_id, query).await {
                Ok(reply) => Preview { status: Status::Ok, product: None, reply, coingecko: None },
                Err(error) => Preview { status: Status::NotSetUp, product: None, reply: format!("{error}"), coingecko: None },
            };
        }
        // Need the X thread (copy, this) or run on a schedule: only from a tweet.
        Intent::SpotCancel(_) | Intent::Dca(_) | Intent::Copy(_) => {
            let reply = match dry_run {
                true => format!("Tweet this to run it: {}.", intent::to_command(&intent)),
                false => "Tweet this command; the app runs spot and perp trades only.".into(),
            };
            let status = if dry_run { Status::Ok } else { Status::Invalid };
            return Preview { status, product: Some(Product::Spot), reply, coingecko: None };
        }
        Intent::Perp(intent) => {
            let request = PerpRequest { user_id, post_id: None, intent, dry_run };
            match perps::execute(state, &request).await {
                Ok(receipt) => (Status::Ok, Product::Perp, replies::perp_receipt(&receipt)),
                Err(error) => (perp_status(&error), Product::Perp, replies::perp_error(&error)),
            }
        }
    };
    Preview { status, product: Some(product), reply, coingecko }
}

fn spot_status(error: &SpotError) -> Status {
    match error {
        SpotError::DryRun(_) => Status::Ok,
        SpotError::NotSetUp(_) => Status::NotSetUp,
        _ => Status::Blocked,
    }
}

fn perp_status(error: &PerpError) -> Status {
    match error {
        PerpError::Account(error) => spot_status(error),
        PerpError::NoVenue => Status::NotSetUp,
        _ => Status::Blocked,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dry_run_means_the_trade_would_go_through() {
        assert_eq!(spot_status(&SpotError::DryRun("would buy".into())), Status::Ok);
        let perp = PerpError::Account(SpotError::DryRun("would open".into()));
        assert_eq!(perp_status(&perp), Status::Ok);
    }

    #[test]
    fn missing_setup_is_not_a_block() {
        assert_eq!(spot_status(&SpotError::NotSetUp("trading is turned off in the app")), Status::NotSetUp);
        assert_eq!(perp_status(&PerpError::NoVenue), Status::NotSetUp);
    }

    #[test]
    fn everything_else_blocks() {
        assert_eq!(spot_status(&SpotError::NoRoute), Status::Blocked);
        assert_eq!(perp_status(&PerpError::TooSmall), Status::Blocked);
    }
}
