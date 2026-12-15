use rust_decimal::Decimal;
use std::str::FromStr;

const MAX_TOKEN_LEN: usize = 44;
const MAX_PERP_SYMBOL_LEN: usize = 12;
const MAX_LEVERAGE: u32 = 100;

/// Spot: `s b <token> <sol>` buys with SOL, `s s <token> <qty>|<n>%` sells token units or a
/// share of the holding.
/// Perps (each may end in `pac|phx`):
/// - `p l|s <coin> <usd margin> <lev>x [lim<price>] [tp<price>] [sl<price>]` opens, at market or
///   as a resting limit order, optionally with TP/SL on the position;
/// - `p c <coin> [<n>%]` closes all or part of the position;
/// - `p x <coin>` cancels resting orders;
/// - `p t <coin> [tp<price>] [sl<price>]` sets TP/SL on the open position.
///
/// Options are prefixed words, not `@price`: X turns `@56` into a mention.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Intent {
    Spot(SpotIntent),
    Perp(PerpIntent),
    Predict(PredictIntent),
}

/// Predictions: `m y|n <code> $<usd>` buys Yes/No, `m c <code>` sells the whole position.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PredictIntent {
    pub action: PredictAction,
    /// Normalized market code (see `predict::codes`).
    pub code: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PredictAction {
    Buy { outcome: Outcome, usd: Decimal },
    Close,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, sqlx::Type)]
#[sqlx(type_name = "predict_outcome", rename_all = "lowercase")]
pub enum Outcome {
    Yes,
    No,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PerpIntent {
    pub action: PerpAction,
    /// Upper-case coin, e.g. "SOL".
    pub symbol: String,
    /// Forced venue; `None` lets the bot pick.
    pub venue: Option<PerpVenue>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PerpAction {
    Open {
        side: PerpSide,
        margin_usd: Decimal,
        leverage: u32,
        /// Resting limit price; `None` is a market order.
        limit: Option<Decimal>,
        exits: Exits,
    },
    /// Reduce-only market close of `percent` (0, 100] of the position.
    Close { percent: Decimal },
    Cancel,
    SetExits(Exits),
}

/// TP/SL trigger prices on the whole position.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Exits {
    pub take_profit: Option<Decimal>,
    pub stop_loss: Option<Decimal>,
}

impl Exits {
    pub fn is_empty(&self) -> bool {
        self.take_profit.is_none() && self.stop_loss.is_none()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, sqlx::Type)]
#[sqlx(type_name = "perp_side", rename_all = "lowercase")]
pub enum PerpSide {
    Long,
    Short,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize, sqlx::Type)]
#[sqlx(type_name = "perp_venue", rename_all = "lowercase")]
#[serde(rename_all = "lowercase")]
pub enum PerpVenue {
    Pacifica,
    Phoenix,
}

impl PerpVenue {
    pub const ALL: [PerpVenue; 2] = [Self::Phoenix, Self::Pacifica];

    pub fn name(self) -> &'static str {
        match self {
            Self::Pacifica => "Pacifica",
            Self::Phoenix => "Phoenix",
        }
    }

    /// Coingecko derivatives exchange id.
    pub fn coingecko_id(self) -> &'static str {
        match self {
            Self::Pacifica => "pacifica",
            Self::Phoenix => "phoenix",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpotIntent {
    pub side: Side,
    pub token: TokenRef,
    pub amount: SpotAmount,
}

/// SOL to spend on a buy, token units to sell, or a share of the holding (sells only).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SpotAmount {
    Units(Decimal),
    Percent(Decimal),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Buy,
    Sell,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TokenRef {
    Symbol(String),
    Mint(String),
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ParseError {
    #[error("unknown command")]
    UnknownCommand,
    #[error("use: s b <token> <sol> or s s <token> <amount>")]
    BadSpotSyntax,
    #[error("amount must be a positive number")]
    BadAmount,
    #[error("token must be a symbol or a mint address")]
    BadToken,
    #[error("use: p l|s <coin> <usd margin> <leverage>x [lim<price>] [tp<price>] [sl<price>], p c <coin> [<n>%], p x <coin>, or p t <coin> tp<price> sl<price>")]
    BadPerpSyntax,
    #[error("leverage must look like 3x (1x to 100x)")]
    BadLeverage,
    #[error("venue must be pac or phx")]
    BadVenue,
    #[error("use: m y|n <code> $<usd>, or m c <code>")]
    BadPredictSyntax,
    #[error("market code must be 4 characters, find it with the bettr extension")]
    BadMarketCode,
    #[error("percent must be above 0% and at most 100%")]
    BadPercent,
}

/// Leading @mentions (X adds them to replies) are skipped.
pub fn parse(text: &str) -> Result<Intent, ParseError> {
    let words: Vec<&str> = text.split_whitespace().skip_while(|w| w.starts_with('@')).collect();
    match words.as_slice() {
        [product, rest @ ..] if product.eq_ignore_ascii_case("s") => {
            parse_spot(rest).map(Intent::Spot)
        }
        [product, rest @ ..] if product.eq_ignore_ascii_case("p") => {
            parse_perp(rest).map(Intent::Perp)
        }
        [product, rest @ ..] if product.eq_ignore_ascii_case("m") => {
            parse_predict(rest).map(Intent::Predict)
        }
        _ => Err(ParseError::UnknownCommand),
    }
}

fn parse_spot(words: &[&str]) -> Result<SpotIntent, ParseError> {
    let [side, token, amount] = words else {
        return Err(ParseError::BadSpotSyntax);
    };
    let side = match side.to_ascii_lowercase().as_str() {
        "b" => Side::Buy,
        "s" => Side::Sell,
        _ => return Err(ParseError::BadSpotSyntax),
    };
    let amount = match (side, amount.strip_suffix('%')) {
        (Side::Sell, Some(percent)) => SpotAmount::Percent(parse_percent(percent)?),
        (Side::Buy, Some(_)) => return Err(ParseError::BadAmount),
        (_, None) => SpotAmount::Units(parse_amount(amount)?),
    };
    Ok(SpotIntent { side, token: parse_token(token)?, amount })
}

fn parse_perp(words: &[&str]) -> Result<PerpIntent, ParseError> {
    let [action, symbol, rest @ ..] = words else {
        return Err(ParseError::BadPerpSyntax);
    };
    let (action, options) = match (action.to_ascii_lowercase().as_str(), rest) {
        ("c", [percent, options @ ..]) if percent.ends_with('%') => {
            let percent = parse_percent(&percent[..percent.len() - 1])?;
            (PerpAction::Close { percent }, Options::parse(options)?)
        }
        ("c", options) => (PerpAction::Close { percent: Decimal::ONE_HUNDRED }, Options::parse(options)?),
        ("x", options) => (PerpAction::Cancel, Options::parse(options)?),
        ("t", options) => {
            let options = Options::parse(options)?;
            if options.exits.is_empty() {
                return Err(ParseError::BadPerpSyntax);
            }
            (PerpAction::SetExits(options.exits), Options { exits: Exits::default(), ..options })
        }
        (side @ ("l" | "s"), [margin, leverage, options @ ..]) => {
            let options = Options::parse(options)?;
            let open = PerpAction::Open {
                side: if side == "l" { PerpSide::Long } else { PerpSide::Short },
                margin_usd: parse_amount(margin.strip_prefix('$').unwrap_or(margin))?,
                leverage: parse_leverage(leverage)?,
                limit: options.limit,
                exits: options.exits,
            };
            (open, Options { limit: None, exits: Exits::default(), ..options })
        }
        _ => return Err(ParseError::BadPerpSyntax),
    };
    if options.limit.is_some() || !options.exits.is_empty() {
        return Err(ParseError::BadPerpSyntax);
    }
    Ok(PerpIntent { action, symbol: parse_perp_symbol(symbol)?, venue: options.venue })
}

/// The optional trailing words of a perp command, each given at most once.
#[derive(Default)]
struct Options {
    limit: Option<Decimal>,
    exits: Exits,
    venue: Option<PerpVenue>,
}

impl Options {
    fn parse(words: &[&str]) -> Result<Self, ParseError> {
        let mut options = Self::default();
        for word in words {
            let lower = word.to_ascii_lowercase();
            let slot = if let Some(price) = lower.strip_prefix("lim") {
                set_once(&mut options.limit, parse_amount(price)?)
            } else if let Some(price) = lower.strip_prefix("tp") {
                set_once(&mut options.exits.take_profit, parse_amount(price)?)
            } else if let Some(price) = lower.strip_prefix("sl") {
                set_once(&mut options.exits.stop_loss, parse_amount(price)?)
            } else if word.chars().all(|c| c.is_ascii_alphabetic()) {
                set_once(&mut options.venue, parse_venue(word)?)
            } else {
                Err(ParseError::BadPerpSyntax)
            };
            slot?;
        }
        Ok(options)
    }
}

fn set_once<T>(slot: &mut Option<T>, value: T) -> Result<(), ParseError> {
    match slot.replace(value) {
        None => Ok(()),
        Some(_) => Err(ParseError::BadPerpSyntax),
    }
}

/// Canonical command text for `intent`; `parse(to_command(i)) == i`. Used to hand copy-trade
/// commands to the extension without echoing raw tweet text.
pub fn to_command(intent: &Intent) -> String {
    match intent {
        Intent::Spot(spot) => {
            let side = match spot.side {
                Side::Buy => "b",
                Side::Sell => "s",
            };
            let token = match &spot.token {
                TokenRef::Symbol(symbol) => symbol,
                TokenRef::Mint(mint) => mint,
            };
            let amount = match spot.amount {
                SpotAmount::Units(units) => units.normalize().to_string(),
                SpotAmount::Percent(percent) => format!("{}%", percent.normalize()),
            };
            format!("s {side} {token} {amount}")
        }
        Intent::Perp(perp) => {
            let symbol = &perp.symbol;
            let action = match perp.action {
                PerpAction::Open { side, margin_usd, leverage, limit, exits } => {
                    let side = if side == PerpSide::Long { "l" } else { "s" };
                    let limit = limit.map(|p| format!(" lim{}", p.normalize())).unwrap_or_default();
                    format!("{side} {symbol} {} {leverage}x{limit}{}", margin_usd.normalize(), exits_words(exits))
                }
                PerpAction::Close { percent } if percent == Decimal::ONE_HUNDRED => format!("c {symbol}"),
                PerpAction::Close { percent } => format!("c {symbol} {}%", percent.normalize()),
                PerpAction::Cancel => format!("x {symbol}"),
                PerpAction::SetExits(exits) => format!("t {symbol}{}", exits_words(exits)),
            };
            let venue = match perp.venue {
                Some(PerpVenue::Phoenix) => " phx",
                Some(PerpVenue::Pacifica) => " pac",
                None => "",
            };
            format!("p {action}{venue}")
        }
        Intent::Predict(bet) => match bet.action {
            PredictAction::Buy { outcome: Outcome::Yes, usd } => format!("m y {} {}", bet.code, usd.normalize()),
            PredictAction::Buy { outcome: Outcome::No, usd } => format!("m n {} {}", bet.code, usd.normalize()),
            PredictAction::Close => format!("m c {}", bet.code),
        },
    }
}

fn exits_words(exits: Exits) -> String {
    let tp = exits.take_profit.map(|p| format!(" tp{}", p.normalize())).unwrap_or_default();
    let sl = exits.stop_loss.map(|p| format!(" sl{}", p.normalize())).unwrap_or_default();
    format!("{tp}{sl}")
}

fn parse_predict(words: &[&str]) -> Result<PredictIntent, ParseError> {
    let (action, code) = match words {
        [action, code] if action.eq_ignore_ascii_case("c") => (PredictAction::Close, code),
        [action, code, usd] => {
            let outcome = match action.to_ascii_lowercase().as_str() {
                "y" => Outcome::Yes,
                "n" => Outcome::No,
                _ => return Err(ParseError::BadPredictSyntax),
            };
            let usd = parse_amount(usd.strip_prefix('$').unwrap_or(usd))?;
            (PredictAction::Buy { outcome, usd }, code)
        }
        _ => return Err(ParseError::BadPredictSyntax),
    };
    let code = crate::services::predict::codes::normalize(code).ok_or(ParseError::BadMarketCode)?;
    Ok(PredictIntent { action, code })
}

fn parse_perp_symbol(raw: &str) -> Result<String, ParseError> {
    let symbol = raw.strip_prefix('$').unwrap_or(raw);
    let is_valid = (1..=MAX_PERP_SYMBOL_LEN).contains(&symbol.len())
        && symbol.chars().all(|c| c.is_ascii_alphanumeric());
    is_valid.then(|| symbol.to_ascii_uppercase()).ok_or(ParseError::BadToken)
}

fn parse_leverage(raw: &str) -> Result<u32, ParseError> {
    let digits = raw.strip_suffix(['x', 'X']).ok_or(ParseError::BadLeverage)?;
    let is_digits = !digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit());
    let leverage: u32 = if is_digits { digits.parse().map_err(|_| ParseError::BadLeverage)? } else { 0 };
    (1..=MAX_LEVERAGE).contains(&leverage).then_some(leverage).ok_or(ParseError::BadLeverage)
}

fn parse_venue(raw: &str) -> Result<PerpVenue, ParseError> {
    match raw.to_ascii_lowercase().as_str() {
        "pac" | "pacifica" => Ok(PerpVenue::Pacifica),
        "phx" | "phoenix" => Ok(PerpVenue::Phoenix),
        _ => Err(ParseError::BadVenue),
    }
}

fn parse_token(raw: &str) -> Result<TokenRef, ParseError> {
    let token = raw.strip_prefix('$').unwrap_or(raw);
    let is_valid = (1..=MAX_TOKEN_LEN).contains(&token.len())
        && token.chars().all(|c| c.is_ascii_alphanumeric());
    if !is_valid {
        return Err(ParseError::BadToken);
    }
    Ok(if is_mint_address(token) {
        TokenRef::Mint(token.to_owned())
    } else {
        TokenRef::Symbol(token.to_owned())
    })
}

fn parse_amount(raw: &str) -> Result<Decimal, ParseError> {
    let is_plain_number = raw.chars().all(|c| c.is_ascii_digit() || c == '.');
    let amount = Decimal::from_str(raw).map_err(|_| ParseError::BadAmount)?;
    if !is_plain_number || amount <= Decimal::ZERO {
        return Err(ParseError::BadAmount);
    }
    Ok(amount)
}

fn parse_percent(raw: &str) -> Result<Decimal, ParseError> {
    let percent = parse_amount(raw).map_err(|_| ParseError::BadPercent)?;
    (percent <= Decimal::ONE_HUNDRED).then_some(percent).ok_or(ParseError::BadPercent)
}

fn is_mint_address(value: &str) -> bool {
    value.len() >= 32
        && bs58::decode(value)
            .into_vec()
            .is_ok_and(|bytes| bytes.len() == 32)
}

#[cfg(test)]
mod tests {
    use super::*;

    const BONK_MINT: &str = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

    fn spot(side: Side, token: TokenRef, amount: &str) -> Intent {
        Intent::Spot(SpotIntent {
            side,
            token,
            amount: SpotAmount::Units(Decimal::from_str(amount).unwrap()),
        })
    }

    #[test]
    fn parses_buy_with_symbol() {
        assert_eq!(
            parse("s b BONK 1").unwrap(),
            spot(Side::Buy, TokenRef::Symbol("BONK".into()), "1")
        );
        assert_eq!(
            parse("S B $wif 0.25").unwrap(),
            spot(Side::Buy, TokenRef::Symbol("wif".into()), "0.25")
        );
    }

    #[test]
    fn parses_sell_with_mint() {
        let text = format!("s s {BONK_MINT} 1000");
        assert_eq!(
            parse(&text).unwrap(),
            spot(Side::Sell, TokenRef::Mint(BONK_MINT.into()), "1000")
        );
    }

    #[test]
    fn rejects_malformed_commands() {
        assert_eq!(parse("buy BONK 1"), Err(ParseError::UnknownCommand));
        assert_eq!(parse("s b BONK"), Err(ParseError::BadSpotSyntax));
        assert_eq!(parse("s x BONK 1"), Err(ParseError::BadSpotSyntax));
        assert_eq!(parse("s b BONK -1"), Err(ParseError::BadAmount));
        assert_eq!(parse("s b BONK 0"), Err(ParseError::BadAmount));
        assert_eq!(parse("s b BONK 1e3"), Err(ParseError::BadAmount));
        assert_eq!(parse("s b BO-NK 1"), Err(ParseError::BadToken));
    }

    fn open(side: PerpSide, margin: &str, leverage: u32) -> PerpAction {
        PerpAction::Open {
            side,
            margin_usd: Decimal::from_str(margin).unwrap(),
            leverage,
            limit: None,
            exits: Exits::default(),
        }
    }

    #[test]
    fn parses_perp_open_and_close() {
        let long = PerpIntent { action: open(PerpSide::Long, "20", 3), symbol: "SOL".into(), venue: None };
        assert_eq!(parse("p l SOL 20 3x").unwrap(), Intent::Perp(long));
        let short = PerpIntent {
            action: open(PerpSide::Short, "5.5", 10),
            symbol: "BTC".into(),
            venue: Some(PerpVenue::Phoenix),
        };
        assert_eq!(parse("P S $btc $5.5 10X phx").unwrap(), Intent::Perp(short));
        let close = PerpIntent { action: PerpAction::Close { percent: Decimal::ONE_HUNDRED }, symbol: "SOL".into(), venue: Some(PerpVenue::Pacifica) };
        assert_eq!(parse("p c sol pac").unwrap(), Intent::Perp(close));
    }

    #[test]
    fn rejects_malformed_perps() {
        assert_eq!(parse("p l SOL 20"), Err(ParseError::BadPerpSyntax));
        assert_eq!(parse("p z SOL 20 3x"), Err(ParseError::BadPerpSyntax));
        assert_eq!(parse("p l SOL 20 3"), Err(ParseError::BadLeverage));
        assert_eq!(parse("p l SOL 20 0x"), Err(ParseError::BadLeverage));
        assert_eq!(parse("p l SOL 20 101x"), Err(ParseError::BadLeverage));
        assert_eq!(parse("p l SOL 20 3x dex"), Err(ParseError::BadVenue));
        assert_eq!(parse("p l SOL -5 3x"), Err(ParseError::BadAmount));
        assert_eq!(parse("p c SO-L"), Err(ParseError::BadToken));
    }

    fn dec(v: &str) -> Decimal {
        Decimal::from_str(v).unwrap()
    }

    fn perp(action: PerpAction) -> Intent {
        Intent::Perp(PerpIntent { action, symbol: "SOL".into(), venue: None })
    }

    #[test]
    fn parses_limit_opens_with_exits_in_any_order() {
        let expected = PerpAction::Open {
            side: PerpSide::Long,
            margin_usd: dec("5"),
            leverage: 3,
            limit: Some(dec("56.2")),
            exits: Exits { take_profit: Some(dec("60")), stop_loss: Some(dec("52")) },
        };
        assert_eq!(parse("p l SOL $5 3x lim56.2 tp60 sl52").unwrap(), perp(expected));
        assert_eq!(parse("p l SOL 5 3x SL52 TP60 LIM56.2").unwrap(), perp(expected));
        let with_venue = parse("p l SOL 5 3x tp60 phx").unwrap();
        let Intent::Perp(PerpIntent { venue, action: PerpAction::Open { exits, limit, .. }, .. }) = with_venue else {
            panic!()
        };
        assert_eq!((venue, limit, exits.take_profit, exits.stop_loss), (Some(PerpVenue::Phoenix), None, Some(dec("60")), None));
    }

    #[test]
    fn parses_partial_close_cancel_and_exits_on_a_position() {
        assert_eq!(parse("p c SOL 50%").unwrap(), perp(PerpAction::Close { percent: dec("50") }));
        assert_eq!(parse("p c SOL").unwrap(), perp(PerpAction::Close { percent: Decimal::ONE_HUNDRED }));
        assert_eq!(parse("p x SOL").unwrap(), perp(PerpAction::Cancel));
        let exits = Exits { take_profit: None, stop_loss: Some(dec("50")) };
        assert_eq!(parse("p t SOL sl50").unwrap(), perp(PerpAction::SetExits(exits)));
    }

    #[test]
    fn rejects_bad_perp_options() {
        assert_eq!(parse("p c SOL 0%"), Err(ParseError::BadPercent));
        assert_eq!(parse("p c SOL 101%"), Err(ParseError::BadPercent));
        assert_eq!(parse("p t SOL"), Err(ParseError::BadPerpSyntax));
        assert_eq!(parse("p t SOL lim50"), Err(ParseError::BadPerpSyntax));
        assert_eq!(parse("p l SOL 5 3x tp60 tp70"), Err(ParseError::BadPerpSyntax));
        assert_eq!(parse("p l SOL 5 3x tp-1"), Err(ParseError::BadAmount));
        assert_eq!(parse("p x SOL 50%"), Err(ParseError::BadPerpSyntax));
    }

    #[test]
    fn parses_percentage_sells_only() {
        let sell = Intent::Spot(SpotIntent {
            side: Side::Sell,
            token: TokenRef::Symbol("BONK".into()),
            amount: SpotAmount::Percent(dec("25")),
        });
        assert_eq!(parse("s s BONK 25%").unwrap(), sell);
        assert_eq!(parse("s b BONK 25%"), Err(ParseError::BadAmount));
        assert_eq!(parse("s s BONK 150%"), Err(ParseError::BadPercent));
    }

    #[test]
    fn parses_prediction_buys_and_close() {
        let buy_yes = PredictIntent {
            action: PredictAction::Buy { outcome: Outcome::Yes, usd: Decimal::TEN },
            code: "K7Q2".into(),
        };
        assert_eq!(parse("m y K7Q2 $10").unwrap(), Intent::Predict(buy_yes));
        let buy_no = PredictIntent {
            action: PredictAction::Buy { outcome: Outcome::No, usd: Decimal::from_str("5.5").unwrap() },
            code: "0111".into(),
        };
        assert_eq!(parse("M N o1li 5.5").unwrap(), Intent::Predict(buy_no));
        let close = PredictIntent { action: PredictAction::Close, code: "K7Q2".into() };
        assert_eq!(parse("m c k7q2").unwrap(), Intent::Predict(close));
    }

    #[test]
    fn rejects_malformed_predictions() {
        assert_eq!(parse("m y K7Q2"), Err(ParseError::BadPredictSyntax));
        assert_eq!(parse("m x K7Q2 $10"), Err(ParseError::BadPredictSyntax));
        assert_eq!(parse("m y bitcoin $10"), Err(ParseError::BadMarketCode));
        assert_eq!(parse("m y K7Q2 $0"), Err(ParseError::BadAmount));
        assert_eq!(parse("m c K7Q2 $10"), Err(ParseError::BadPredictSyntax));
    }

    #[test]
    fn leading_mentions_are_ignored() {
        let plain = parse("m c 6Q2M").unwrap();
        assert_eq!(parse("@bettrbot0 m c 6Q2M").unwrap(), plain);
        assert_eq!(parse("@bettrbot0 @alice m c 6Q2M").unwrap(), plain);
        assert!(parse("m c @alice").is_err());
    }

    #[test]
    fn commands_render_canonically_and_round_trip() {
        let cases = [
            ("S B bonk 0.10", "s b bonk 0.1"),
            ("s s EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v 5", "s s EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v 5"),
            ("p l sol $20 3x phoenix", "p l SOL 20 3x phx"),
            ("P C btc", "p c BTC"),
            ("m n o1li 5.50", "m n 0111 5.5"),
            ("m c K7Q2", "m c K7Q2"),
            ("s s bonk 50.0%", "s s bonk 50%"),
            ("p l sol 5 3x sl52 lim56.20 tp60", "p l SOL 5 3x lim56.2 tp60 sl52"),
            ("p c sol 25%", "p c SOL 25%"),
            ("p c sol 100%", "p c SOL"),
            ("p x sol phx", "p x SOL phx"),
            ("p t sol sl50 tp70", "p t SOL tp70 sl50"),
        ];
        for (input, canonical) in cases {
            let intent = parse(input).unwrap();
            assert_eq!(to_command(&intent), canonical, "{input}");
            assert_eq!(parse(canonical).unwrap(), intent, "round trip {input}");
        }
    }
}
