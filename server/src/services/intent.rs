use rust_decimal::Decimal;
use std::str::FromStr;

const MAX_TOKEN_LEN: usize = 44;
const MAX_PERP_SYMBOL_LEN: usize = 12;
const MAX_LEVERAGE: u32 = 100;

/// Spot: `s b <token> <sol>|$<usd>` buys, `s s <token> <qty>|<n>%|all` sells. `<token>` may be
/// `this` (the token named in the post replied to). Buys take `lim<price>` / `mc<cap>` (wait for a
/// price or market cap), `tp<price>` / `sl<price>` (exits on the bought amount); any spot trade
/// takes `slip<n>%`. `s x <token>` cancels waiting spot orders.
/// DCA: `d b <token> <sol total> <buys> <every>` (e.g. `1h`), `d x <token>` stops.
/// Account (read-only): `bal`, `pos`, `pnl`, `orders`, `help`.
/// Copy (as a reply to a bettr trade): `copy`, `copy 0.5x`, `copy $5`.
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
    /// Cancels the user's waiting spot orders for the token.
    SpotCancel(TokenRef),
    Dca(DcaIntent),
    Account(AccountQuery),
    Copy(CopySize),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DcaIntent {
    Start { token: TokenRef, sol_total: Decimal, buys: u32, interval_secs: u64 },
    Stop { token: TokenRef },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AccountQuery {
    Balance,
    Positions,
    Pnl,
    Orders,
    Help,
}

/// How big a copied trade is relative to the original.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CopySize {
    Same,
    Factor(Decimal),
    Usd(Decimal),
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
        /// Trailing stop: close once the mark retraces this percent from its best.
        trail_pct: Option<Decimal>,
    },
    /// Reduce-only market close of `percent` (0, 100] of the position.
    Close { percent: Decimal },
    Cancel,
    SetExits(Exits),
}

/// TP/SL triggers on the whole position.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Exits {
    pub take_profit: Option<ExitPrice>,
    pub stop_loss: Option<ExitPrice>,
}

/// A trigger price, or a move from entry in percent (always in the exit's own direction: a
/// take-profit is a gain, a stop-loss a loss, whatever the side).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExitPrice {
    At(Decimal),
    Pct(Decimal),
}

impl ExitPrice {
    /// The trigger price once resolved; `None` for an unresolved percent.
    pub fn at(self) -> Option<Decimal> {
        match self {
            Self::At(price) => Some(price),
            Self::Pct(_) => None,
        }
    }
}

impl Exits {
    pub fn is_empty(&self) -> bool {
        self.take_profit.is_none() && self.stop_loss.is_none()
    }

    /// Percent exits turned into prices from `entry`.
    pub fn resolve(self, entry: Decimal, side: PerpSide) -> Self {
        let sign = |gain: bool| if gain == (side == PerpSide::Long) { Decimal::ONE } else { -Decimal::ONE };
        let at = |exit: Option<ExitPrice>, gain: bool| {
            exit.map(|e| match e {
                ExitPrice::Pct(pct) => {
                    ExitPrice::At((entry * (Decimal::ONE + sign(gain) * pct / Decimal::ONE_HUNDRED)).round_dp(6))
                }
                at => at,
            })
        };
        Self { take_profit: at(self.take_profit, true), stop_loss: at(self.stop_loss, false) }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, sqlx::Type)]
#[sqlx(type_name = "perp_side", rename_all = "lowercase")]
#[serde(rename_all = "lowercase")]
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
    pub options: SpotOptions,
}

/// SOL to spend on a buy, USD to spend on a buy, token units to sell, or a share of the holding
/// (sells only).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SpotAmount {
    Units(Decimal),
    Usd(Decimal),
    Percent(Decimal),
}

/// Optional words after a spot amount. Waiting (`limit`, `market_cap`) and exits are buys only.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct SpotOptions {
    pub slippage_bps: Option<u16>,
    /// Buy once the CoinGecko price is at or below this.
    pub limit: Option<Decimal>,
    /// Buy once the CoinGecko market cap is at or above this (USD).
    pub market_cap: Option<Decimal>,
    pub take_profit: Option<Decimal>,
    pub stop_loss: Option<Decimal>,
}

impl SpotOptions {
    pub fn waits(&self) -> bool {
        self.limit.is_some() || self.market_cap.is_some()
    }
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
    /// `this`: the single token named in the post being replied to.
    Parent,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ParseError {
    #[error("unknown command")]
    UnknownCommand,
    #[error("use: s b <token> <sol>|$<usd> [lim<price>|mc<cap>] [tp<price>] [sl<price>] [slip<n>%], s s <token> <amount>|<n>%|all, or s x <token>")]
    BadSpotSyntax,
    #[error("use: d b <token> <sol total> <buys> <every, e.g. 1h>, or d x <token>")]
    BadDcaSyntax,
    #[error("DCA takes 2 to 48 buys, 5m to 7d apart")]
    BadDcaRange,
    #[error("use: copy, copy 0.5x or copy $5 (0.1x to 10x)")]
    BadCopy,
    #[error("slippage must be above 0% and at most 50%")]
    BadSlippage,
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
    #[error("percent must be above 0% and at most 100%")]
    BadPercent,
    #[error("trailing stop must look like ts3% (above 0%, below 50%)")]
    BadTrail,
}

/// Leading @mentions (X adds them to replies) are skipped.
pub fn parse(text: &str) -> Result<Intent, ParseError> {
    let words: Vec<&str> = text.split_whitespace().skip_while(|w| w.starts_with('@')).collect();
    match words.as_slice() {
        [product, action, token] if product.eq_ignore_ascii_case("s") && action.eq_ignore_ascii_case("x") => {
            parse_token(token).map(Intent::SpotCancel)
        }
        [product, rest @ ..] if product.eq_ignore_ascii_case("s") => {
            parse_spot(rest).map(Intent::Spot)
        }
        [product, rest @ ..] if product.eq_ignore_ascii_case("p") => {
            parse_perp(rest).map(Intent::Perp)
        }
        [product, rest @ ..] if product.eq_ignore_ascii_case("d") => parse_dca(rest).map(Intent::Dca),
        [command, rest @ ..] if command.eq_ignore_ascii_case("copy") => parse_copy(rest).map(Intent::Copy),
        [word] => parse_account(word).map(Intent::Account),
        _ => Err(ParseError::UnknownCommand),
    }
}

fn parse_spot(words: &[&str]) -> Result<SpotIntent, ParseError> {
    let [side, token, amount, options @ ..] = words else {
        return Err(ParseError::BadSpotSyntax);
    };
    let side = match side.to_ascii_lowercase().as_str() {
        "b" => Side::Buy,
        "s" => Side::Sell,
        _ => return Err(ParseError::BadSpotSyntax),
    };
    let amount = match (side, amount.strip_suffix('%'), amount.strip_prefix('$')) {
        (Side::Sell, Some(percent), _) => SpotAmount::Percent(parse_percent(percent)?),
        (Side::Sell, None, _) if amount.eq_ignore_ascii_case("all") => SpotAmount::Percent(Decimal::ONE_HUNDRED),
        (Side::Buy, Some(_), _) | (Side::Sell, _, Some(_)) => return Err(ParseError::BadAmount),
        (Side::Buy, None, Some(usd)) => SpotAmount::Usd(parse_amount(usd)?),
        (_, None, None) => SpotAmount::Units(parse_amount(amount)?),
    };
    let options = parse_spot_options(options)?;
    let buy_only = options.waits() || options.take_profit.is_some() || options.stop_loss.is_some();
    if (side == Side::Sell && buy_only) || (options.limit.is_some() && options.market_cap.is_some()) {
        return Err(ParseError::BadSpotSyntax);
    }
    Ok(SpotIntent { side, token: parse_token(token)?, amount, options })
}

fn parse_spot_options(words: &[&str]) -> Result<SpotOptions, ParseError> {
    let mut options = SpotOptions::default();
    for word in words {
        let lower = word.to_ascii_lowercase();
        // `slip` before `sl`: both start with "sl".
        if let Some(percent) = lower.strip_prefix("slip") {
            let percent = percent.strip_suffix('%').ok_or(ParseError::BadSlippage)?;
            let bps = parse_amount(percent).map_err(|_| ParseError::BadSlippage)? * Decimal::ONE_HUNDRED;
            let bps = u16::try_from(bps.round().mantissa()).ok().filter(|b| (1..=5_000).contains(b));
            set_once(&mut options.slippage_bps, bps.ok_or(ParseError::BadSlippage)?).map_err(|_| ParseError::BadSpotSyntax)?;
        } else if let Some(price) = lower.strip_prefix("lim") {
            set_once(&mut options.limit, parse_amount(price)?).map_err(|_| ParseError::BadSpotSyntax)?;
        } else if let Some(cap) = lower.strip_prefix("mc") {
            set_once(&mut options.market_cap, parse_compact(cap)?).map_err(|_| ParseError::BadSpotSyntax)?;
        } else if let Some(price) = lower.strip_prefix("tp") {
            set_once(&mut options.take_profit, parse_amount(price)?).map_err(|_| ParseError::BadSpotSyntax)?;
        } else if let Some(price) = lower.strip_prefix("sl") {
            set_once(&mut options.stop_loss, parse_amount(price)?).map_err(|_| ParseError::BadSpotSyntax)?;
        } else {
            return Err(ParseError::BadSpotSyntax);
        }
    }
    Ok(options)
}

/// `1m`, `500k`, `2.5b` or a plain number.
fn parse_compact(raw: &str) -> Result<Decimal, ParseError> {
    let (digits, scale) = match raw.chars().last() {
        Some('k') => (&raw[..raw.len() - 1], 1_000u64),
        Some('m') => (&raw[..raw.len() - 1], 1_000_000),
        Some('b') => (&raw[..raw.len() - 1], 1_000_000_000),
        _ => (raw, 1),
    };
    Ok(parse_amount(digits)? * Decimal::from(scale))
}

fn parse_dca(words: &[&str]) -> Result<DcaIntent, ParseError> {
    match words {
        [action, token] if action.eq_ignore_ascii_case("x") => Ok(DcaIntent::Stop { token: parse_token(token)? }),
        [action, token, sol_total, buys, every] if action.eq_ignore_ascii_case("b") => {
            let buys: u32 = buys.parse().map_err(|_| ParseError::BadDcaSyntax)?;
            let interval_secs = parse_interval(every)?;
            if !(2..=48).contains(&buys) || !(5 * 60..=7 * 24 * 3600).contains(&interval_secs) {
                return Err(ParseError::BadDcaRange);
            }
            Ok(DcaIntent::Start { token: parse_token(token)?, sol_total: parse_amount(sol_total)?, buys, interval_secs })
        }
        _ => Err(ParseError::BadDcaSyntax),
    }
}

/// `30m`, `1h`, `2d`.
fn parse_interval(raw: &str) -> Result<u64, ParseError> {
    let lower = raw.to_ascii_lowercase();
    let unit = match lower.chars().last() {
        Some('m') => 60,
        Some('h') => 3600,
        Some('d') => 86_400,
        _ => return Err(ParseError::BadDcaSyntax),
    };
    let count: u64 = lower[..lower.len() - 1].parse().map_err(|_| ParseError::BadDcaSyntax)?;
    Ok(count * unit)
}

fn parse_copy(words: &[&str]) -> Result<CopySize, ParseError> {
    match words {
        [] => Ok(CopySize::Same),
        [size] => {
            if let Some(usd) = size.strip_prefix('$') {
                return Ok(CopySize::Usd(parse_amount(usd).map_err(|_| ParseError::BadCopy)?));
            }
            let factor = size.strip_suffix(['x', 'X']).ok_or(ParseError::BadCopy)?;
            let factor = parse_amount(factor).map_err(|_| ParseError::BadCopy)?;
            let range = Decimal::new(1, 1)..=Decimal::TEN;
            range.contains(&factor).then_some(CopySize::Factor(factor)).ok_or(ParseError::BadCopy)
        }
        _ => Err(ParseError::BadCopy),
    }
}

fn parse_account(word: &str) -> Result<AccountQuery, ParseError> {
    match word.to_ascii_lowercase().as_str() {
        "bal" | "balance" => Ok(AccountQuery::Balance),
        "pos" | "positions" => Ok(AccountQuery::Positions),
        "pnl" => Ok(AccountQuery::Pnl),
        "orders" => Ok(AccountQuery::Orders),
        "help" => Ok(AccountQuery::Help),
        _ => Err(ParseError::UnknownCommand),
    }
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
                trail_pct: options.trail_pct,
            };
            (open, Options { limit: None, exits: Exits::default(), trail_pct: None, ..options })
        }
        _ => return Err(ParseError::BadPerpSyntax),
    };
    if options.limit.is_some() || !options.exits.is_empty() || options.trail_pct.is_some() {
        return Err(ParseError::BadPerpSyntax);
    }
    Ok(PerpIntent { action, symbol: parse_perp_symbol(symbol)?, venue: options.venue })
}

/// The optional trailing words of a perp command, each given at most once.
#[derive(Default)]
struct Options {
    limit: Option<Decimal>,
    exits: Exits,
    trail_pct: Option<Decimal>,
    venue: Option<PerpVenue>,
}

impl Options {
    fn parse(words: &[&str]) -> Result<Self, ParseError> {
        let mut options = Self::default();
        for word in words {
            let lower = word.to_ascii_lowercase();
            let slot = if let Some(price) = lower.strip_prefix("lim") {
                set_once(&mut options.limit, parse_amount(price)?)
            } else if let Some(trail) = lower.strip_prefix("ts") {
                set_once(&mut options.trail_pct, parse_trail(trail)?)
            } else if let Some(price) = lower.strip_prefix("tp") {
                set_once(&mut options.exits.take_profit, parse_exit(price)?)
            } else if let Some(price) = lower.strip_prefix("sl") {
                set_once(&mut options.exits.stop_loss, parse_exit(price)?)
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

/// `60` (a price) or `+20%` / `20%` / `-10%` (a move from entry; the sign is optional).
fn parse_exit(raw: &str) -> Result<ExitPrice, ParseError> {
    let Some(percent) = raw.strip_suffix('%') else {
        return Ok(ExitPrice::At(parse_amount(raw)?));
    };
    let magnitude = percent.trim_start_matches(['+', '-']);
    let pct = parse_amount(magnitude).map_err(|_| ParseError::BadPercent)?;
    (pct < Decimal::ONE_HUNDRED).then_some(ExitPrice::Pct(pct)).ok_or(ParseError::BadPercent)
}

fn parse_trail(raw: &str) -> Result<Decimal, ParseError> {
    let pct = raw.strip_suffix('%').ok_or(ParseError::BadTrail)?;
    let pct = parse_amount(pct).map_err(|_| ParseError::BadTrail)?;
    (pct < Decimal::from(50)).then_some(pct).ok_or(ParseError::BadTrail)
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
            let amount = match spot.amount {
                SpotAmount::Units(units) => units.normalize().to_string(),
                SpotAmount::Usd(usd) => format!("${}", usd.normalize()),
                SpotAmount::Percent(percent) => format!("{}%", percent.normalize()),
            };
            format!("s {side} {} {amount}{}", token_word(&spot.token), spot_option_words(spot.options))
        }
        Intent::SpotCancel(token) => format!("s x {}", token_word(token)),
        Intent::Dca(DcaIntent::Start { token, sol_total, buys, interval_secs }) => {
            format!("d b {} {} {buys} {}", token_word(token), sol_total.normalize(), interval_word(*interval_secs))
        }
        Intent::Dca(DcaIntent::Stop { token }) => format!("d x {}", token_word(token)),
        Intent::Account(query) => match query {
            AccountQuery::Balance => "bal",
            AccountQuery::Positions => "pos",
            AccountQuery::Pnl => "pnl",
            AccountQuery::Orders => "orders",
            AccountQuery::Help => "help",
        }
        .to_owned(),
        Intent::Copy(CopySize::Same) => "copy".to_owned(),
        Intent::Copy(CopySize::Factor(factor)) => format!("copy {}x", factor.normalize()),
        Intent::Copy(CopySize::Usd(usd)) => format!("copy ${}", usd.normalize()),
        Intent::Perp(perp) => {
            let symbol = &perp.symbol;
            let action = match perp.action {
                PerpAction::Open { side, margin_usd, leverage, limit, exits, trail_pct } => {
                    let side = if side == PerpSide::Long { "l" } else { "s" };
                    let limit = limit.map(|p| format!(" lim{}", p.normalize())).unwrap_or_default();
                    let trail = trail_pct.map(|p| format!(" ts{}%", p.normalize())).unwrap_or_default();
                    format!("{side} {symbol} {} {leverage}x{limit}{}{trail}", margin_usd.normalize(), exits_words(exits))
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
    }
}

fn exits_words(exits: Exits) -> String {
    let word = |prefix: &str, sign: &str, exit: Option<ExitPrice>| match exit {
        Some(ExitPrice::At(price)) => format!(" {prefix}{}", price.normalize()),
        Some(ExitPrice::Pct(pct)) => format!(" {prefix}{sign}{}%", pct.normalize()),
        None => String::new(),
    };
    format!("{}{}", word("tp", "+", exits.take_profit), word("sl", "-", exits.stop_loss))
}

fn token_word(token: &TokenRef) -> &str {
    match token {
        TokenRef::Symbol(symbol) => symbol,
        TokenRef::Mint(mint) => mint,
        TokenRef::Parent => "this",
    }
}

fn spot_option_words(options: SpotOptions) -> String {
    let price = |prefix: &str, value: Option<Decimal>| value.map(|v| format!(" {prefix}{}", v.normalize())).unwrap_or_default();
    let slip = options
        .slippage_bps
        .map(|bps| format!(" slip{}%", (Decimal::from(bps) / Decimal::ONE_HUNDRED).normalize()))
        .unwrap_or_default();
    format!(
        "{}{}{}{}{slip}",
        price("lim", options.limit),
        price("mc", options.market_cap),
        price("tp", options.take_profit),
        price("sl", options.stop_loss)
    )
}

fn interval_word(secs: u64) -> String {
    match secs {
        s if s % 86_400 == 0 => format!("{}d", s / 86_400),
        s if s % 3600 == 0 => format!("{}h", s / 3600),
        s => format!("{}m", s / 60),
    }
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
    if raw.eq_ignore_ascii_case("this") {
        return Ok(TokenRef::Parent);
    }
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

/// Tokens a post names: `$cashtags` (not `$10`) and mint addresses, deduplicated in order.
pub fn tokens_in(text: &str) -> Vec<TokenRef> {
    let mut found: Vec<TokenRef> = Vec::new();
    for word in text.split(|c: char| c.is_whitespace() || ",.;:!?()\"'".contains(c)) {
        let token = if let Some(tag) = word.strip_prefix('$') {
            let valid = tag.chars().next().is_some_and(|c| c.is_ascii_alphabetic())
                && tag.len() <= MAX_PERP_SYMBOL_LEN
                && tag.chars().all(|c| c.is_ascii_alphanumeric());
            valid.then(|| TokenRef::Symbol(tag.to_ascii_uppercase()))
        } else {
            is_mint_address(word).then(|| TokenRef::Mint(word.to_owned()))
        };
        if let Some(token) = token.filter(|t| !found.contains(t)) {
            found.push(token);
        }
    }
    found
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
            options: Default::default(),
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
            trail_pct: None,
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
            exits: Exits { take_profit: Some(ExitPrice::At(dec("60"))), stop_loss: Some(ExitPrice::At(dec("52"))) },
            trail_pct: None,
        };
        assert_eq!(parse("p l SOL $5 3x lim56.2 tp60 sl52").unwrap(), perp(expected));
        assert_eq!(parse("p l SOL 5 3x SL52 TP60 LIM56.2").unwrap(), perp(expected));
        let with_venue = parse("p l SOL 5 3x tp60 phx").unwrap();
        let Intent::Perp(PerpIntent { venue, action: PerpAction::Open { exits, limit, .. }, .. }) = with_venue else {
            panic!()
        };
        assert_eq!((venue, limit, exits.take_profit, exits.stop_loss), (Some(PerpVenue::Phoenix), None, Some(ExitPrice::At(dec("60"))), None));
    }

    #[test]
    fn parses_partial_close_cancel_and_exits_on_a_position() {
        assert_eq!(parse("p c SOL 50%").unwrap(), perp(PerpAction::Close { percent: dec("50") }));
        assert_eq!(parse("p c SOL").unwrap(), perp(PerpAction::Close { percent: Decimal::ONE_HUNDRED }));
        assert_eq!(parse("p x SOL").unwrap(), perp(PerpAction::Cancel));
        let exits = Exits { take_profit: None, stop_loss: Some(ExitPrice::At(dec("50"))) };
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
            options: Default::default(),
        });
        assert_eq!(parse("s s BONK 25%").unwrap(), sell);
        assert_eq!(parse("s b BONK 25%"), Err(ParseError::BadAmount));
        assert_eq!(parse("s s BONK 150%"), Err(ParseError::BadPercent));
    }

    #[test]
    fn leading_mentions_are_ignored() {
        let plain = parse("p c SOL").unwrap();
        assert_eq!(parse("@bettrbot0 p c SOL").unwrap(), plain);
        assert_eq!(parse("@bettrbot0 @alice p c SOL").unwrap(), plain);
        assert!(parse("p c @alice").is_err());
        assert_eq!(parse("m y K7Q2 $5"), Err(ParseError::UnknownCommand));
    }

    #[test]
    fn commands_render_canonically_and_round_trip() {
        let cases = [
            ("S B bonk 0.10", "s b bonk 0.1"),
            ("s s EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v 5", "s s EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v 5"),
            ("p l sol $20 3x phoenix", "p l SOL 20 3x phx"),
            ("P C btc", "p c BTC"),
            ("s s bonk 50.0%", "s s bonk 50%"),
            ("p l sol 5 3x sl52 lim56.20 tp60", "p l SOL 5 3x lim56.2 tp60 sl52"),
            ("p c sol 25%", "p c SOL 25%"),
            ("p c sol 100%", "p c SOL"),
            ("p x sol phx", "p x SOL phx"),
            ("p t sol sl50 tp70", "p t SOL tp70 sl50"),
            ("s b bonk $10", "s b bonk $10"),
            ("s s bonk ALL", "s s bonk 100%"),
            ("s b bonk 0.1 slip2% sl0.00001 tp0.00004 lim0.00002", "s b bonk 0.1 lim0.00002 tp0.00004 sl0.00001 slip2%"),
            ("s b wif 0.5 mc1.5m", "s b wif 0.5 mc1500000"),
            ("s s bonk 50% slip0.5%", "s s bonk 50% slip0.5%"),
            ("s b this 0.1", "s b this 0.1"),
            ("S X bonk", "s x bonk"),
            ("p l sol 10 5x tp20% sl-10% ts3%", "p l SOL 10 5x tp+20% sl-10% ts3%"),
            ("p t sol tp+15%", "p t SOL tp+15%"),
            ("d b bonk 1 4 1h", "d b bonk 1 4 1h"),
            ("D B bonk 2 10 90m", "d b bonk 2 10 90m"),
            ("d x bonk", "d x bonk"),
            ("BAL", "bal"),
            ("positions", "pos"),
            ("Copy", "copy"),
            ("copy 0.5X", "copy 0.5x"),
            ("copy $5", "copy $5"),
        ];
        for (input, canonical) in cases {
            let intent = parse(input).unwrap();
            assert_eq!(to_command(&intent), canonical, "{input}");
            assert_eq!(parse(canonical).unwrap(), intent, "round trip {input}");
        }
    }

    #[test]
    fn new_forms_reject_what_they_should() {
        use ParseError::*;
        let cases = [
            ("s b bonk 5%", BadAmount),
            ("s s bonk $5", BadAmount),
            ("s s bonk 1 lim2", BadSpotSyntax),
            ("s s bonk 1 tp2", BadSpotSyntax),
            ("s b bonk 1 lim2 mc1m", BadSpotSyntax),
            ("s b bonk 1 lim2 lim3", BadSpotSyntax),
            ("s b bonk 1 slip60%", BadSlippage),
            ("s b bonk 1 slip2", BadSlippage),
            ("s b bonk 1 wat", BadSpotSyntax),
            ("p l sol 10 5x ts60%", BadTrail),
            ("p l sol 10 5x ts3", BadTrail),
            ("p l sol 10 5x tp+100%", BadPercent),
            ("p t sol ts3%", BadPerpSyntax),
            ("d b bonk 1 100 1h", BadDcaRange),
            ("d b bonk 1 4 1m", BadDcaRange),
            ("d b bonk 1 4 30d", BadDcaRange),
            ("d b bonk 1 4 1w", BadDcaSyntax),
            ("d b bonk 1", BadDcaSyntax),
            ("copy 20x", BadCopy),
            ("copy 0.05x", BadCopy),
            ("copy half", BadCopy),
            ("copy 1x 2x", BadCopy),
            ("hello", UnknownCommand),
        ];
        for (input, expected) in cases {
            assert_eq!(parse(input), Err(expected), "{input}");
        }
    }

    #[test]
    fn relative_exits_resolve_in_the_exit_direction_for_each_side() {
        let exits = Exits { take_profit: Some(ExitPrice::Pct(Decimal::from(20))), stop_loss: Some(ExitPrice::Pct(Decimal::from(10))) };
        let long = exits.resolve(Decimal::from(100), PerpSide::Long);
        assert_eq!((long.take_profit, long.stop_loss), (Some(ExitPrice::At(Decimal::from(120))), Some(ExitPrice::At(Decimal::from(90)))));
        let short = exits.resolve(Decimal::from(100), PerpSide::Short);
        assert_eq!((short.take_profit, short.stop_loss), (Some(ExitPrice::At(Decimal::from(80))), Some(ExitPrice::At(Decimal::from(110)))));
        let fixed = Exits { take_profit: Some(ExitPrice::At(Decimal::from(70))), stop_loss: None };
        assert_eq!(fixed.resolve(Decimal::from(100), PerpSide::Short), fixed);
    }

    #[test]
    fn tokens_in_a_post_are_cashtags_and_mints_not_dollar_amounts() {
        let mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
        assert_eq!(tokens_in("aping $bonk, up $10 already"), vec![TokenRef::Symbol("BONK".into())]);
        assert_eq!(tokens_in(&format!("CA: {mint}. $WIF $wif")), vec![TokenRef::Mint(mint.into()), TokenRef::Symbol("WIF".into())]);
        assert!(tokens_in("gm @bettrbot0, nothing here").is_empty());
    }
}
