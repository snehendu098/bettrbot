# bettr

**Trade Solana from your X timeline.** Tag [@bettrbot0](https://x.com/bettrbot0) with a short command. bettr trades from your own wallet, inside limits you set, and replies in the thread with the result.

```
@bettrbot0 s b BONK 0.1        buy BONK with 0.1 SOL
@bettrbot0 p l SOL $10 5x      long SOL, $10 margin, 5x
@bettrbot0 m y K7Q2 $5         $5 on Yes in prediction market K7Q2
```

Built for **Long Tail: a CoinGecko API hackathon on Solana** (Superteam × CoinGecko), **Trading & Financial Markets** track. Built from scratch during the hackathon: the first commit is from 14 Dec. Every trade goes through CoinGecko data before anything is signed. That covers the long tail of fresh Solana memecoins as well as majors and perps.

| | |
|---|---|
| **Live app** | <!-- TODO --> `https://<your-deployment-url>` |
| **Demo video (≤ 3 min)** | <!-- TODO --> `https://<youtube-loom-or-x-link>` |
| **Bot on X** | [@bettrbot0](https://x.com/bettrbot0) |
| **Repo** | [github.com/snehendu098/bettrbot](https://github.com/snehendu098/bettrbot) |
| **Track** | Trading & Financial Markets |

<sub>Market data by <a href="https://www.coingecko.com/en/api">CoinGecko API</a>.</sub>

---

## Why

Markets move on the timeline, but trading happens in another app. You see a ticker in a post, copy the address, open a wallet, find a DEX, set slippage and sign. By the time you're done the moment is gone, and you never checked whether the token was a rug.

bettr closes that gap. The post *is* the order. A safety layer built on CoinGecko onchain data decides whether the trade should happen at all.

## What it does

| | Command | Venues |
|---|---|---|
| **Spot** | `s b <token> <sol>` buy · `s s <token> <qty>` sell | Best route across Jupiter, Meteora, Orca, Raydium, PumpSwap |
| **Perps** | `p l\|s <coin> $<margin> <lev>x [pac\|phx]` open · `p c <coin>` close | Phoenix, Pacifica (best price picked automatically) |
| **Predictions** | `m y\|n <code> $<usd>` buy · `m c <code>` close | Jupiter prediction markets |
| **Copy** | Reply to any bettr trade with the same command, or one click in the extension | — |

- **Self custody.** Each user gets their own embedded Solana wallet (Privy). The bot signs only through a scoped key-quorum signer, and only within the user's rules.
- **Spending limits.** Caps per trade and per day, in SOL.
- **Safety presets.** `strict` / `balanced` / `degen` set the token checks, slippage, max leverage and liquidation buffer in one choice.
- **Web app.** Sign in with X, set limits, fund the wallet, and track your portfolio, trades, positions and every bot invocation.
- **Browser extension for X.** Builds commands inline in the composer, autocompletes tokens and estimates the trade. It also adds a one-click "copy this trade" on bettr posts.

## Screenshots

<!-- TODO: add real captures to docs/screenshots/ (2 to 4 required), then delete this comment. -->

| | |
|---|---|
| ![A trade on X: a post tagging @bettrbot0 and the bot's reply with the fill](docs/screenshots/x-trade.png) | ![A blocked trade: the bot's reply listing the CoinGecko safety findings](docs/screenshots/x-blocked.png) |
| **Trade from a post.** `@bettrbot0 s b BONK 0.1` and the bot's reply with the result. | **Safety check.** A risky token is blocked, and the reply says why. |
| ![Web app portfolio: balance chart, holdings and recent activity](docs/screenshots/portfolio.png) | ![Onboarding: spending limits and safety preset](docs/screenshots/rules.png) |
| **Portfolio.** Balance, holdings priced by CoinGecko, positions and activity. | **Your rules.** Per-trade and per-day limits, plus the strict / balanced / degen preset. |

![Extension: command composer and token autocomplete inside X](docs/screenshots/extension.gif)

**Extension (optional GIF).** Build a command in the X composer with token autocomplete and a trade estimate.

## How Coingecko API is used

CoinGecko is the data layer for every decision bettr makes. All calls go through one client, [`server/src/clients/coingecko.rs`](server/src/clients/coingecko.rs) (Pro API, `x-cg-pro-api-key`).

| Purpose | Endpoint | Used in |
|---|---|---|
| Resolve `$TICKER` to a mint, preferring the real listed token over copycats | `/onchain/search/pools` | [`services/spot/mod.rs`](server/src/services/spot/mod.rs), [`routes/extension.rs`](server/src/routes/extension.rs) |
| Rug checks: honeypot flag, mint/freeze authority, launchpad status, top-10 holder share, GeckoTerminal score | `/onchain/networks/solana/tokens/{mint}/info` | [`services/spot/safety.rs`](server/src/services/spot/safety.rs) |
| Liquidity and pool age; the deepest pool seeds routing | `/onchain/networks/solana/tokens/{mint}/pools` | [`services/spot/safety.rs`](server/src/services/spot/safety.rs), [`services/spot/routing.rs`](server/src/services/spot/routing.rs) |
| Fair price: reject a fill that strays too far from CoinGecko's price | `/onchain/simple/networks/solana/token_price/{mint}` | [`services/spot/routing.rs`](server/src/services/spot/routing.rs) |
| Portfolio and extension quotes, names, logos, in batches | `/onchain/simple/.../token_price`, `/onchain/networks/solana/tokens/multi/{mints}` | [`services/holdings.rs`](server/src/services/holdings.rs), [`routes/extension.rs`](server/src/routes/extension.rs) |
| Perp venue tickers, to map a symbol to markets on Phoenix and Pacifica | `/derivatives` (perp tickers) | [`services/perps/mod.rs`](server/src/services/perps/mod.rs) |
| Mark-price sanity: the venue price must sit close to CoinGecko's | `/simple/price` | [`services/perps/risk.rs`](server/src/services/perps/risk.rs) |
| Volatility: the liquidation distance must cover N typical daily moves | `/coins/{id}/market_chart` (daily closes) | [`services/perps/risk.rs`](server/src/services/perps/risk.rs) |
| SOL/USD for fees, USD margins and portfolio value | `/simple/price` | [`services/fees.rs`](server/src/services/fees.rs), [`services/predict`](server/src/services/predict), [`services/holdings.rs`](server/src/services/holdings.rs) |

### Safety presets

| | Strict | Balanced | Degen |
|---|---|---|---|
| Min pool liquidity | $100k | $20k | warn only |
| Min pool age | 7 days | 1 day | warn only |
| Max top-10 holder share | 50% | 80% | warn only |
| Mint / freeze authority | blocked | blocked | warn only |
| Launchpad bonding curve | blocked | allowed | allowed |
| Min GeckoTerminal score | 50 | — | — |
| Slippage | 1% | 3% | 10% |
| Max deviation from CoinGecko price | 2% | 5% | 15% |
| Max perp leverage | 2x | 5x | venue max |
| Liquidation buffer (daily moves) | 3× | 1.5× | — |

A blocked trade never reaches the signer. Instead the bot replies in plain English with the findings, for example *"the creator can still mint more tokens"* or *"pool is only 3h old"*.

## How Solana is used

- **Wallets.** Every user gets a self-custodial embedded Solana wallet (Privy). All trades settle from that wallet on mainnet.
- **Scoped signing.** The bot never holds user keys. It signs through a Privy key-quorum signer that the user adds during onboarding, and only for trades within that user's limits.
- **Spot swaps.** Swaps are built and sent as Solana transactions. Routes are quoted across Jupiter, Meteora, Orca, Raydium and PumpSwap, starting from the deepest pool CoinGecko reports ([`server/src/services/spot/`](server/src/services/spot/)).
- **Perps.** Orders go to Phoenix (onchain, through a per-user delegate key and a fee relayer) and Pacifica ([`server/src/services/perps/`](server/src/services/perps/), [`server/crates/`](server/crates/)).
- **Predictions.** Positions on Jupiter prediction markets, with automatic claiming of winnings ([`server/src/services/predict/`](server/src/services/predict/)).
- **Fees and funding.** A flat per-trade SOL fee goes to a treasury. In the web app, deposits and withdrawals are SOL and SPL token transfers built with `@solana/kit`.
- **Portfolio.** Balances and token accounts come from Solana RPC (Helius) and are priced with CoinGecko.

## Architecture

```mermaid
flowchart TD
    X["X<br/>mentions of @bettrbot0"] -- Account Activity webhook --> API
    Web["Web app<br/>Next.js"] -- REST + SSE --> API
    Ext["Extension<br/>on X"] -- REST --> API

    API["api · Rust, axum<br/>Privy auth · rules · portfolio · token search · /webhooks/x"]
    API -- parsed intents --> Q[("Redis Streams")]
    Q --> Trader

    subgraph Trader["trader · Rust"]
        direction LR
        T1["rules +<br/>limits"] --> T2["CoinGecko<br/>safety checks"] --> T3["route +<br/>quote"] --> T4["Privy<br/>signer"] --> T5["send +<br/>reply on X"]
    end

    CG["CoinGecko API"] -.-> T2
    CG -.-> T3
    T5 --> SOL["Solana<br/>Jupiter · Phoenix · Pacifica"]
    API --- DB[("Postgres")]
    Trader --- DB
    Trader -. every 5 / 10 / 15 min .-> Jobs["market sync · claim winnings · portfolio snapshots"]
```

| Path | What |
|---|---|
| [`server/`](server/) | Rust workspace. Binaries are `api` (HTTP + X webhook), `trader` (executes trades from the queue) and `cli` (ops and dry runs). Venue crates live in [`server/crates/`](server/crates/) (Phoenix, Pacifica, Jupiter Predict). |
| [`client/`](client/) | Next.js 16 web app: X sign-in through Privy, onboarding (rules, signer, funding), portfolio, trades, history and invocations. |
| [`extension/`](extension/) | Chrome extension (Bun + React): command composer, token autocomplete and copy-trade on X. |
| [`docker-compose.yml`](docker-compose.yml) | Postgres 17 and Redis 8 for local development. |

## Run it locally

**Needs:** Rust (stable, 1.97+), Node 20+ or Bun, Docker. You also need keys for X, Privy, CoinGecko (Pro/Analyst) and a Solana RPC.

```bash
# 1. infra
docker compose up -d                      # Postgres on 5433, Redis on 6379

# 2. config
cp .env.example .env                      # fill in the keys below

# 3. server (runs migrations on start)
cd server
cargo run --bin api                       # http://127.0.0.1:4000
cargo run --bin trader                    # in a second shell: executes queued trades

# 4. web app
cd client && npm install && npm run dev   # http://localhost:3000

# 5. extension (optional)
cd extension && bun install && bun run build   # load extension/dist unpacked in Chrome
```

Key environment variables (see [`.env.example`](.env.example) for the full list):

| Var | For |
|---|---|
| `COINGECKO_API_KEY` | CoinGecko Pro/Analyst key, required |
| `X_CLIENT_ID`, `X_CLIENT_SECRET`, `BOT_BEARER_TOKEN`, `ACCESS_TOKEN`, `REFRESH_TOKEN` | X app and bot account |
| `PRIVY_APP_ID`, `PRIVY_APP_SECRET`, `PRIVY_SIGNER_ID`, `PRIVY_SIGNER_PRIVATE_KEY` | Embedded wallets and the scoped bot signer |
| `SOLANA_RPC_URL` | Mainnet RPC (for example Helius) |
| `DATABASE_URL`, `REDIS_URL` | Defaults match [`docker-compose.yml`](docker-compose.yml) |
| `DELEGATE_KEYS_SECRET`, `RELAYER_PRIVATE_KEY` | Perps delegate keys and the Phoenix fee relayer |
| `DRY_RUN` | Defaults to `true`: every check runs and the bot replies "Dry run" without signing. Set it to `false` for real trades. |

To receive mentions, expose the API publicly (for example with a tunnel) and register the webhook:

```bash
cargo run --bin cli -- setup-webhook https://<public-url>
```

### Try it without X

The CLI runs the same pipeline (parsing, CoinGecko safety, routing) without posting anything:

```bash
cargo run --bin cli -- spot-quote "s b BONK 0.01" strict      # safety verdict + best route, sends nothing
cargo run --bin cli -- perp-quote "p l SOL 20 3x" balanced    # venue pick, leverage and volatility checks
cargo run --bin cli -- preview <x_username> "s b BONK 0.1"    # the exact reply the bot would post
cargo run --bin cli -- predict-search "bitcoin 100k"          # prediction markets with their short codes
```

## Tests

```bash
cd server && cargo test          # intent parser, safety presets, routing, CoinGecko parsing
cd extension && bun test         # command parser and trade estimates
cd client && npm run lint
```

## Stack

Rust (axum, sqlx, tokio) · Postgres · Redis Streams · Next.js 16 · Tailwind v4 · Privy (embedded wallets and key-quorum signer) · Solana Kit · CoinGecko Pro API · Jupiter · Phoenix · Pacifica · X API v2
