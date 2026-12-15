use anyhow::{Context, Result, bail};
use bettr::clients::x::{MENTION_EVENTS, XClient};
use bettr::config::{Config, required};
use bettr::repo::{bot_state, users};
use bettr::services::bot;
use bettr::services::intent::{self, Intent, PerpIntent, PerpVenue, PredictIntent, SpotIntent};
use bettr::services::perps::{self, PerpRequest};
use bettr::services::predict::{self, PredictRequest};
use bettr::services::replies;
use bettr::services::spot::safety::Preset;
use bettr::services::spot::{self, Quote, SpotError, SpotRequest};
use bettr::state::AppState;
use sqlx::PgPool;

const USAGE: &str = "usage:
  cli setup-webhook <public-url>
  cli spot-quote \"s b BONK 0.01\" [strict|balanced|degen]   (dry run, sends nothing)
  cli spot-trade <x_username> \"s b BONK 0.01\"              (real trade from the user's wallet)
  cli perp-quote \"p l SOL 20 3x\" [strict|balanced|degen]    (dry run, sends nothing)
  cli perp-trade <x_username> \"p l SOL 20 3x\"              (real order through the user's delegate)
  cli perp-setup-dry <wallet_address>                       (builds the Phoenix setup tx, sends nothing)
  cli relayer                                               (relayer address and SOL balance)
  cli preview <x_username> \"s b BONK 0.1\"                   (what the bot would reply; never trades)
  cli live-view <x_username>                                (holdings + latest activity JSON, as the app sees them)
  cli predict-sync                                          (refresh the prediction market cache)
  cli predict-search \"bitcoin 100k\"                        (cached markets with codes)
  cli predict-quote <wallet_address> \"m y K7Q2 $5\"          (builds + simulates the order, sends nothing)
  cli predict-trade <x_username> \"m y K7Q2 $5\"             (real order from the user's wallet)";

#[tokio::main]
async fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let config = Config::load()?;
    match args.as_slice() {
        ["setup-webhook", url] => {
            let db = PgPool::connect(&config.database_url).await?;
            sqlx::migrate!("./migrations").run(&db).await?;
            register_webhook(&db, &XClient::new(&config.x), url).await
        }
        ["spot-quote", command, rest @ ..] => {
            let preset = parse_preset(rest.first().copied().unwrap_or("strict"))?;
            spot_quote(&connect(config).await?, command, preset).await
        }
        ["spot-trade", username, command] => {
            spot_trade(&connect(config).await?, username, command).await
        }
        ["perp-quote", command, rest @ ..] => {
            let preset = parse_preset(rest.first().copied().unwrap_or("strict"))?;
            perp_quote(&connect(config).await?, command, preset).await
        }
        ["perp-trade", username, command] => {
            perp_trade(&connect(config).await?, username, command).await
        }
        ["perp-setup-dry", address] => perp_setup_dry(&connect(config).await?, address).await,
        ["relayer"] => {
            let state = connect(config).await?;
            let address = state.venues.relayer.address();
            println!("relayer {address}, {} lamports", state.rpc.balance(&address).await?);
            Ok(())
        }
        ["predict-sync"] => {
            let (seen, closed) = predict::sync::sync_markets(&connect(config).await?).await?;
            println!("{seen} open markets cached, {closed} closed");
            Ok(())
        }
        ["predict-search", text] => {
            let state = connect(config).await?;
            for m in predict::search::search_markets(&state, text).await? {
                println!("{}  yes {:.2} no {:.2}  {} | {}", m.code, m.yes_price, m.no_price, m.event_title, m.title);
            }
            Ok(())
        }
        ["predict-quote", address, command] => {
            let state = connect(config).await?;
            let owner = desk_model::Pubkey::from_base58(address)?;
            match predict::dry_run_buy(&state, &parse_predict(command)?, &owner).await {
                Ok((market, prepared)) => println!(
                    "ok: {} | order {:?}, tx {} bytes (verified + simulated, not sent)",
                    market.title,
                    prepared.order_pubkey,
                    prepared.tx_b64.len() * 3 / 4
                ),
                Err(error) => println!("{error:?}\nreply: {}", replies::predict_error(&error)),
            }
            Ok(())
        }
        ["predict-trade", username, command] => {
            let state = connect(config).await?;
            let user_id = users::find_id_by_x_username(&state.db, username.trim_start_matches('@'))
                .await?
                .context("no user with that X username has logged in")?;
            let request = PredictRequest { user_id, post_id: None, intent: parse_predict(command)?, dry_run: false };
            match predict::execute(&state, &request).await {
                Ok(receipt) => println!("reply: {}", replies::predict_receipt(&receipt)),
                Err(error) => println!("{error:?}\nreply: {}", replies::predict_error(&error)),
            }
            Ok(())
        }
        ["perp-markets"] => {
            use desk_model::Venue as _;
            let state = connect(config).await?;
            for m in state.venues.phoenix.markets().await? {
                println!("{} max {:?}x", m.symbol, m.max_leverage);
            }
            Ok(())
        }
        ["swap-quote", username, from, to, amount] => {
            let state = connect(config).await?;
            let user_id = users::find_id_by_x_username(&state.db, username.trim_start_matches('@'))
                .await?
                .context("no user with that X username has logged in")?;
            let wallet = bettr::repo::wallets::find_by_user(&state.db, user_id).await?.context("no wallet")?;
            match bettr::services::swap::build(&state, &wallet.address, from, to, amount.parse()?).await {
                Ok(q) => println!("{} {} -> {} {} (min {}), tx {} bytes, unsigned", q.in_amount, q.from_mint, q.out_amount, q.to_mint, q.min_out, q.transaction.len()),
                Err(e) => println!("refused: {e}"),
            }
            Ok(())
        }
        ["token-details", mint] => {
            let state = connect(config).await?;
            let d = bettr::services::token_details::load(&state, mint, serde_json::from_value(serde_json::json!("1W"))?).await?;
            let mut v = serde_json::to_value(&d)?;
            let points = v["chart"].as_array().map_or(0, Vec::len);
            v["chart"] = serde_json::json!(points);
            v["description"] = serde_json::json!(d.description.as_deref().map(|t| t.chars().take(40).collect::<String>()));
            println!("{v}");
            Ok(())
        }
        ["perp-confirm", username, signature] => {
            let state = connect(config).await?;
            let name = username.trim_start_matches('@');
            let user = users::all(&state.db).await?.into_iter().find(|u| u.x_username.eq_ignore_ascii_case(name)).context("no such user")?;
            match bettr::services::perps::setup::confirm(&state, &user, signature).await {
                Ok(_) => println!("phoenix active"),
                Err(e) => println!("not confirmed: {e}"),
            }
            Ok(())
        }
        ["perp-setup-sim", username] => {
            let state = connect(config).await?;
            let name = username.trim_start_matches('@');
            let user = users::all(&state.db).await?.into_iter().find(|u| u.x_username.eq_ignore_ascii_case(name)).context("no such user")?;
            let step = bettr::services::perps::setup::next_step(&state, &user, bettr::services::intent::PerpVenue::Phoenix, Some("1".parse()?)).await?;
            let (kind, tx) = match step {
                bettr::services::perps::setup::SetupStep::Register { transaction } => ("register", transaction),
                bettr::services::perps::setup::SetupStep::Delegate { transaction } => ("delegate", transaction),
                bettr::services::perps::setup::SetupStep::Done => ("done", String::new()),
            };
            println!("next step: {kind}");
            println!("TX {tx}");
            if !tx.is_empty() {
                match state.rpc.simulate_units(&tx).await {
                    Ok(units) => println!("simulation ok: {units} units"),
                    Err(e) => println!("{e:#}"),
                }
            }
            Ok(())
        }
        ["predict-chart", market_id, interval] => {
            use desk_model::Venue;
            let state = connect(config).await?;
            let to = chrono::Utc::now().timestamp();
            let step = bettr::services::perps::candles::interval_secs(interval).context("bad interval")?;
            let bars = state.predict.candles(market_id, interval, to - 300 * step, to).await?;
            println!("{} bars, first {:?}, last {:?}", bars.len(), bars.first(), bars.last());
            Ok(())
        }
        ["chart", symbol, interval] => chart(&connect(config).await?, symbol, interval).await,
        ["perp-accounts", username] => {
            let state = connect(config).await?;
            let name = username.trim_start_matches('@');
            let user = users::all(&state.db).await?.into_iter().find(|u| u.x_username.eq_ignore_ascii_case(name)).context("no such user")?;
            let accounts = bettr::services::perps::setup::accounts(&state, &user).await.map_err(|e| anyhow::anyhow!("{e}"))?;
            println!("{}", serde_json::to_string_pretty(&accounts)?);
            Ok(())
        }
        ["preview", username, command] => {
            let state = connect(config).await?;
            let user_id = users::find_id_by_x_username(&state.db, username.trim_start_matches('@'))
                .await?
                .context("no user with that X username has logged in")?;
            let preview = bettr::services::preview::preview(&state, user_id, command).await;
            println!("{}", serde_json::to_string_pretty(&preview)?);
            Ok(())
        }
        ["live-view", username] => {
            let state = connect(config).await?;
            let user_id = users::find_id_by_x_username(&state.db, username.trim_start_matches('@'))
                .await?
                .context("no user with that X username has logged in")?;
            let user = users::all(&state.db).await?.into_iter().find(|u| u.id == user_id).context("user vanished")?;
            let wallet = bettr::repo::wallets::find_by_user(&state.db, user_id).await?.context("no wallet")?;
            let holdings = bettr::services::holdings::load(&state, &user, &wallet).await?;
            println!("{}", serde_json::to_string_pretty(&holdings)?);
            let feed = bettr::services::activity::list(&state, &wallet, chrono::Utc::now(), 5).await?;
            println!("{}", serde_json::to_string_pretty(&feed)?);
            Ok(())
        }
        _ => bail!(USAGE),
    }
}

async fn connect(config: Config) -> Result<AppState> {
    let state = AppState::connect(config).await?;
    state.migrate().await?;
    Ok(state)
}

async fn spot_quote(state: &AppState, command: &str, preset: Preset) -> Result<()> {
    let intent = parse_spot(command)?;
    let taker = &state.config.treasury_address;
    let quote = match spot::quote(state, &intent, preset, taker).await {
        Ok(quote) => quote,
        Err(error) => {
            println!("{}", replies::spot_error(&error));
            return Ok(());
        }
    };
    print_quote(&quote);
    match spot::build_transaction(state, &quote, taker).await {
        Ok(tx) => println!("simulated ok as treasury, tx {} bytes (base64)", tx.len()),
        Err(error) => println!("simulation as treasury: {error:#}"),
    }
    Ok(())
}

async fn perp_quote(state: &AppState, command: &str, preset: Preset) -> Result<()> {
    let intent = parse_perp(command)?;
    let candidates = intent.venue.map_or(PerpVenue::ALL.to_vec(), |venue| vec![venue]);
    let quote = match perps::quote(state, &intent, &candidates, preset).await {
        Ok(quote) => quote,
        Err(error) => {
            println!("{error:?}\nreply: {}", replies::perp_error(&error));
            return Ok(());
        }
    };
    println!(
        "{} {:?} {}x on {}: size {} at venue ${} vs Coingecko ${}",
        quote.symbol,
        quote.side,
        quote.leverage,
        quote.venue.name(),
        quote.size,
        quote.venue_price,
        quote.coingecko_price
    );
    println!(
        "funding {:?}, daily vol {:?}, liq ~{:?}",
        quote.funding_rate,
        quote.daily_volatility,
        perps::rough_liquidation_price(quote.side, quote.venue_price, quote.leverage)
    );
    println!("allowed: {}, reasons: {:?}", quote.verdict.is_allowed, quote.verdict.reasons);
    Ok(())
}

async fn perp_setup_dry(state: &AppState, address: &str) -> Result<()> {
    use desk_model::{Pubkey, Venue};
    let owner = Pubkey::from_base58(address)?;
    let phoenix = &state.venues.phoenix;
    match phoenix.account(&owner).await {
        Err(desk_model::Error::NotOnboarded) => {
            let register = phoenix.prepare_register(&owner).await?;
            println!("not registered: register tx ok, trader pda {}", register.trader_pda);
        }
        Err(error) => bail!(error),
        Ok(account) => {
            let delegate = state.venues.relayer.address();
            let wire = phoenix.delegate_tx(&owner, &Pubkey::from_base58(&delegate)?, None).await?;
            println!("registered (equity ${}): delegate tx ok, {} bytes", account.equity_usd, wire.len());
        }
    }
    Ok(())
}

async fn perp_trade(state: &AppState, username: &str, command: &str) -> Result<()> {
    let user_id = users::find_id_by_x_username(&state.db, username.trim_start_matches('@'))
        .await?
        .context("no user with that X username has logged in")?;
    let request = PerpRequest { user_id, post_id: None, intent: parse_perp(command)?, dry_run: false };
    match perps::execute(state, &request).await {
        Ok(receipt) => println!("reply: {}", replies::perp_receipt(&receipt)),
        Err(error) => println!("{error:?}\nreply: {}", replies::perp_error(&error)),
    }
    Ok(())
}

fn parse_predict(command: &str) -> Result<PredictIntent> {
    match intent::parse(command) {
        Ok(Intent::Predict(intent)) => Ok(intent),
        Ok(_) => bail!("not a prediction command"),
        Err(error) => bail!(replies::invalid_command(&error)),
    }
}

fn parse_perp(command: &str) -> Result<PerpIntent> {
    match intent::parse(command) {
        Ok(Intent::Perp(intent)) => Ok(intent),
        Ok(_) => bail!("not a perp command"),
        Err(error) => bail!(replies::invalid_command(&error)),
    }
}

async fn spot_trade(state: &AppState, username: &str, command: &str) -> Result<()> {
    let user_id = users::find_id_by_x_username(&state.db, username.trim_start_matches('@'))
        .await?
        .context("no user with that X username has logged in")?;
    let request = SpotRequest {
        user_id,
        post_id: None,
        intent: parse_spot(command)?,
        dry_run: false,
    };
    match spot::execute(state, &request).await {
        Ok(receipt) => {
            print_quote(&receipt.quote);
            println!(
                "signature: {} (confirmed: {})",
                receipt.signature, receipt.is_confirmed
            );
            println!("reply: {}", replies::receipt(&receipt));
        }
        Err(SpotError::Internal(error)) => return Err(error),
        Err(error) => println!("{}", replies::spot_error(&error)),
    }
    Ok(())
}

fn print_quote(quote: &Quote) {
    let market = &quote.market;
    println!(
        "token: {} {} (decimals {})",
        market.info.symbol, market.info.address, market.info.decimals
    );
    println!("price: ${} | SOL ${}", market.token_usd, market.sol_usd);
    if let Some(pool) = &market.pool {
        println!(
            "deepest pool: {} on {} (${} liquidity)",
            pool.address,
            pool.dex,
            pool.reserve_usd.round()
        );
    }
    println!(
        "safety: allowed={} {:?}",
        market.verdict.is_allowed, market.verdict.reasons
    );
    for provider_quote in &quote.quotes {
        match &provider_quote.build {
            Ok(build) => {
                let hops: Vec<&str> = build
                    .route_plan
                    .iter()
                    .map(|s| s.swap_info.label.as_str())
                    .collect();
                println!(
                    "  {:<8} out={} via {:?}",
                    provider_quote.provider.name(),
                    build.out_amount,
                    hops
                );
            }
            Err(error) => println!("  {:<8} error: {}", provider_quote.provider.name(), error),
        }
    }
    let route = &quote.route;
    println!(
        "chosen: {} (pinned to CG pool: {})",
        route.provider.name(),
        route.pinned
    );
    println!(
        "sol leg: {} lamports | token leg: {} raw",
        quote.sol_lamports, quote.token_raw
    );
    println!(
        "deviation vs CG: {}% | fee: {} lamports",
        (quote.deviation * rust_decimal::Decimal::ONE_HUNDRED).round_dp(2),
        quote.fee_lamports
    );
}

fn parse_spot(command: &str) -> Result<SpotIntent> {
    match intent::parse(command) {
        Ok(Intent::Spot(intent)) => Ok(intent),
        Ok(_) => bail!("not a spot command"),
        Err(error) => bail!(replies::invalid_command(&error)),
    }
}

fn parse_preset(value: &str) -> Result<Preset> {
    serde_json::from_value(serde_json::Value::String(value.to_owned()))
        .context("preset must be strict, balanced or degen")
}

async fn register_webhook(db: &PgPool, x: &XClient, public_url: &str) -> Result<()> {
    let bearer = required("BOT_BEARER_TOKEN")?;
    let bot_token = bot::access_token(db, x).await?;

    let bot = x.me(&bot_token).await?;
    bot_state::set(db, bot_state::BOT_ID, &bot.id).await?;
    bot_state::set(db, bot_state::BOT_USERNAME, &bot.username).await?;
    println!("bot: @{} ({})", bot.username, bot.id);

    for old in x.list_webhooks(&bearer).await? {
        println!(
            "deleting old webhook {} {}",
            old.id,
            old.url.unwrap_or_default()
        );
        x.delete_webhook(&bearer, &old.id).await?;
    }

    let url = format!("{}/webhooks/x", public_url.trim_end_matches('/'));
    let webhook_id = x
        .create_webhook(&bearer, &url)
        .await
        .context("create webhook failed (is the api running and reachable at that URL?)")?;
    println!("webhook {webhook_id} -> {url}");

    for event_type in MENTION_EVENTS {
        match x
            .subscribe(&bot_token, event_type, &bot.id, &webhook_id)
            .await
        {
            Ok(_) => println!("subscribed {event_type}"),
            Err(error) => eprintln!("subscribe {event_type} failed: {error:#}"),
        }
    }
    Ok(())
}


/// Cached Phoenix history for a chart, then its first live ticks from the shared feed.
async fn chart(state: &AppState, symbol: &str, interval: &str) -> Result<()> {
    use bettr::services::perps::{candles, feed::Key};
    let now = chrono::Utc::now().timestamp() + 1;
    let started = std::time::Instant::now();
    let history = candles::history(state, PerpVenue::Phoenix, symbol, interval, now).await?;
    let cold = started.elapsed();
    let started = std::time::Instant::now();
    candles::history(state, PerpVenue::Phoenix, symbol, interval, now).await?;
    println!("{} bars, first {:?}, last {:?}", history.len(), history.first().map(|c| c.time), history.last());
    println!("cold {cold:?}, cached {:?}", started.elapsed());
    let (mut viewer, _) = state.feed.watch(Key { symbol: symbol.into(), interval: interval.into() });
    for _ in 0..4 {
        let tick = tokio::time::timeout(std::time::Duration::from_secs(20), viewer.ticks.recv()).await??;
        println!("tick {}", serde_json::to_string(&*tick)?);
    }
    Ok(())
}
