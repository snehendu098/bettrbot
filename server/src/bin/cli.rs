use anyhow::{Context, Result, bail};
use bettr::clients::x::{MENTION_EVENTS, XClient};
use bettr::config::{Config, required};
use bettr::repo::bot_state;
use sqlx::PgPool;

const USAGE: &str = "usage: cli setup-webhook <public-url>";
const TOKEN_REFRESH_HELP: &str = "bot token refresh failed. Generate new tokens in the X console, \
    set REFRESH_TOKEN in main/.env, then delete the 'bot_refresh_token' row in bot_state";

#[tokio::main]
async fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [command, url] = args.as_slice() else {
        bail!(USAGE)
    };
    if command != "setup-webhook" {
        bail!(USAGE);
    }

    let config = Config::load()?;
    let db = PgPool::connect(&config.database_url).await?;
    sqlx::migrate!("./migrations").run(&db).await?;
    register_webhook(&db, &XClient::new(&config.x), url).await
}

async fn register_webhook(db: &PgPool, x: &XClient, public_url: &str) -> Result<()> {
    let bearer = required("BOT_BEARER_TOKEN")?;
    let bot_token = refresh_bot_token(db, x).await?;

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

/// X rotates the refresh token on every use, so .env only seeds it; the live token lives in Postgres.
async fn refresh_bot_token(db: &PgPool, x: &XClient) -> Result<String> {
    let refresh_token = match bot_state::get(db, bot_state::BOT_REFRESH_TOKEN).await? {
        Some(token) => token,
        None => required("REFRESH_TOKEN")?,
    };
    let token = x
        .refresh(&refresh_token)
        .await
        .context(TOKEN_REFRESH_HELP)?;
    if let Some(rotated) = &token.refresh_token {
        bot_state::set(db, bot_state::BOT_REFRESH_TOKEN, rotated).await?;
    }
    Ok(token.access_token)
}
