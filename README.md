# bettr

![bettr: trade on Solana from your X timeline, powered by CoinGecko](assets/landing.png)

**Trade Solana from your X timeline.** Tag [@bettrbot0](https://x.com/bettrbot0) with a short command. bettr checks the token with CoinGecko data, trades from your own wallet inside limits you set, and replies in the thread with the result and the Solscan link.

```
@bettrbot0 s b BONK 0.1        buy BONK with 0.1 SOL
@bettrbot0 s s BONK 50%        sell half your BONK
@bettrbot0 p l SOL $10 5x      long SOL on Phoenix, $10 margin, 5x
@bettrbot0 d b BONK 1 4 1h     DCA 1 SOL into BONK, 4 buys, one per hour
```

> **Beta.** bettr is in beta and trades real funds on Solana mainnet. Start small and set tight limits.

Built for **Long Tail: a CoinGecko API hackathon on Solana** (Superteam × CoinGecko), **Trading & Financial Markets** track.

| | |
|---|---|
| **Live app** | [app.bettrbot.xyz](https://app.bettrbot.xyz) |
| **Landing** | [bettrbot.xyz](https://bettrbot.xyz) |
| **Docs** | [docs.bettrbot.xyz](https://docs.bettrbot.xyz) |
| **Demo video** | [youtube.com/watch?v=_8N9NJtL0AQ](https://www.youtube.com/watch?v=_8N9NJtL0AQ) |
| **Bot on X** | [@bettrbot0](https://x.com/bettrbot0) |
| **Extension** | [docs.bettrbot.xyz/extension](https://docs.bettrbot.xyz/extension) |
| **Track** | Trading & Financial Markets |

<sub>Market data by <a href="https://www.coingecko.com/en/api">CoinGecko API</a>.</sub>

---

## Why

Markets move on the timeline, but trading happens in another app. You see a ticker in a post, copy the address, open a wallet, find a DEX, set slippage and sign. By the time you're done the moment is gone, and you never checked whether the token was a rug.

bettr closes that gap. The post *is* the order, and CoinGecko onchain data decides whether the trade should happen at all.

## What it does

| | Command | Venues |
|---|---|---|
| **Spot** | `s b <token> <sol>\|$<usd>` buy · `s s <token> <qty>\|<n>%\|all` sell · options `slip<n>%`, and on buys `lim<price>` / `mc<cap>` (wait for a price or market cap), `tp<price>` `sl<price>` (exits on what you bought) · `s x <token>` cancel waiting orders · `this` as the token = the one named in the post you reply to | Best route across Jupiter, Raydium, Orca, Meteora and PumpSwap |
| **Perps** | `p l\|s <coin> $<margin> <lev>x [lim<price>] [tp<price>\|tp+<n>%] [sl<price>\|sl-<n>%] [ts<n>%]` open (`ts` = trailing stop) · `p c <coin> [<n>%]` close · `p x <coin>` cancel orders · `p t <coin> tp… sl…` set TP/SL | Phoenix |
| **DCA** | `d b <token> <sol total> <buys> <every>` (first buy now) · `d x <token>` stop | Spot routing |
| **Account** | `bal` · `pos` · `pnl` · `orders` · `help` (read-only replies) | — |
| **Copy** | Reply `copy`, `copy 0.5x` or `copy $5` to any bettr trade, click "Copy this trade" in the extension, or copy a swap from any wallet in the web app | Same as the original |

- **Self custody.** Each user gets their own embedded Solana wallet (Privy). bettr never holds user keys.
- **Scoped bot signer.** Trades from X are signed by a Privy key-quorum signer the user adds. Its policy allows only sign-and-send, caps SOL per trade, and only allows Compute Budget, Jupiter, Associated Token, Token and Token-2022. The System program is never allowed, so the bot cannot move SOL out.
- **Your rules.** Caps per trade and per day in SOL, an optional token allowlist, and a safety preset.
- **Safety presets.** `strict` / `balanced` / `degen` set the token checks, slippage, price tolerance, max leverage and liquidation buffer in one choice.
- **Receipts.** Every trade gets a reply on X with what filled, the route and the Solscan link. Blocked trades get a reply that says why.
- **Web app.** Sign in with X, set rules, fund the wallet, trade manually with the same CoinGecko checks, and track holdings, PnL, positions, orders, activity and every bot invocation. Look up any wallet's swaps and PnL and copy its trades.
- **Browser extension for X.** Builds commands in the composer, autocompletes tokens, shows a CoinGecko safety and trade estimate, and adds "Copy this trade" to bettr receipts.

## Screenshots

| | |
|---|---|
| [![A post tagging @bettrbot0 with "s b NVDA 0.02" and the bot's reply with the fill and the Solscan link](assets/x-trade.png)](https://x.com/brawlerarena/status/2132965354578288727) | [![A post tagging @bettrbot0 with "p l BTC $5 3x" and the bot's reply with the Phoenix fill, liquidation price and Solscan link](assets/x-perp.png)](https://x.com/brawlerarena/status/2132965254351224849) |
| **Buy NVDA from a post.** `@bettrbot0 s b NVDA 0.02` and the bot's reply with the fill, the route and the Solscan link. [See the post](https://x.com/brawlerarena/status/2132965354578288727). | **Long BTC perps from a post.** `@bettrbot0 p l BTC $5 3x` opens a 3x long on Phoenix. The reply shows the entry, the liquidation price and BTC's typical daily move from CoinGecko. [See the post](https://x.com/brawlerarena/status/2132965254351224849). |

## How CoinGecko API is used

CoinGecko is behind every decision bettr makes: which token you mean, whether it is safe, whether the price is fair, whether the leverage is sane, and what your portfolio is worth. All calls go through [`server/src/clients/coingecko.rs`](server/src/clients/coingecko.rs) and [`coingecko_onchain.rs`](server/src/clients/coingecko_onchain.rs) (Pro API, `x-cg-pro-api-key`), cached in Redis.

| Purpose | Endpoint | Used in |
|---|---|---|
| Resolve `$TICKER` to a mint, preferring the real token over copycats | `/onchain/search/pools`, `/onchain/networks/solana/tokens/{mint}?include=top_pools` | [`services/spot/mod.rs`](server/src/services/spot/mod.rs), [`routes/extension.rs`](server/src/routes/extension.rs) |
| Rug checks: honeypot flag, mint/freeze authority, launchpad status, top-10 share, GeckoTerminal score | `/onchain/networks/solana/tokens/{mint}/info` | [`services/spot/safety.rs`](server/src/services/spot/safety.rs) |
| Holder checks: largest single holder, 7-day holder trend, top traders who sold out (buys only) | `/top_holders`, `/holders_chart`, `/top_traders` | [`services/spot/safety.rs`](server/src/services/spot/safety.rs) |
| Liquidity and pool age; the deepest pool is flagged in routing | `/onchain/networks/solana/tokens/{mint}/pools` | [`services/spot/safety.rs`](server/src/services/spot/safety.rs), [`services/spot/routing.rs`](server/src/services/spot/routing.rs) |
| Fair price: refuse a fill too far from CoinGecko's price | `/onchain/simple/networks/solana/token_price/{mint}` | [`services/spot/routing.rs`](server/src/services/spot/routing.rs) |
| Holdings prices, 24h change, names and logos in batches | `/onchain/simple/networks/solana/token_price/…`, `/onchain/networks/solana/tokens/multi/{mints}`, `/simple/token_price/solana` | [`services/holdings.rs`](server/src/services/holdings.rs), [`services/activity.rs`](server/src/services/activity.rs) |
| Token charts | `/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}` | [`services/token_details.rs`](server/src/services/token_details.rs) |
| Perp listing and venue mark price; funding, open interest and volume | `/derivatives` | [`services/perps/mod.rs`](server/src/services/perps/mod.rs), [`routes/market.rs`](server/src/routes/market.rs) |
| Mark sanity: the venue price must sit close to CoinGecko's | `/simple/price`, `/coins/markets` | [`services/perps/mod.rs`](server/src/services/perps/mod.rs) |
| Volatility: the liquidation distance must cover N typical daily moves | `/coins/{id}/market_chart` (daily closes) | [`services/perps/risk.rs`](server/src/services/perps/risk.rs) |
| SOL/USD for fees, USD sizes and portfolio value | `/simple/price` | [`services/fees.rs`](server/src/services/fees.rs), [`services/holdings.rs`](server/src/services/holdings.rs) |
| Cost-basis PnL (realized and unrealized) for your wallet and any wallet you look up | `/onchain/wallets/{address}/pnl` | [`services/holdings.rs`](server/src/services/holdings.rs), [`services/wallets.rs`](server/src/services/wallets.rs) |
| Waiting orders: limit and market-cap buys, take-profit, stop-loss, perp trailing stops, checked every 15s | `/onchain/simple/…/token_price`, `/onchain/networks/solana/tokens/{mint}` | [`services/orders.rs`](server/src/services/orders.rs) |
| A wallet's latest swaps, to look up and copy | `/onchain/networks/solana/wallets/{address}/trades` | [`services/wallets.rs`](server/src/services/wallets.rs) |

### Safety presets

| | Strict | Balanced | Degen |
|---|---|---|---|
| Min pool liquidity | $100k | $20k | warn only |
| Min pool age | 7 days | 1 day | warn only |
| Max top-10 holder share | 50% | 80% | warn only |
| Max single-wallet share (labelled pools and exchanges excluded) | 15% | 30% | warn only |
| Max holder drop over 7 days | 10% | 25% | warn only |
| Mint / freeze authority | blocked | blocked | warn only |
| Launchpad bonding curve | blocked | allowed | allowed |
| Min GeckoTerminal score | 50 | — | — |
| Slippage | 1% | 3% | 10% |
| Max gap from CoinGecko price | 2% | 5% | 15% |
| Max perp mark gap from CoinGecko | 1% | 2% | 5% |
| Max perp leverage | 2x | 5x | venue max |
| Liquidation buffer (daily moves) | 3× | 1.5× | — |

A blocked trade never reaches the signer. The bot replies in plain English with the findings, for example *"the creator can still mint more tokens"* or *"pool is only 3h old"*. Sells skip the holder checks so you can always exit.

## How Solana is used

- **Wallets.** Every user gets a self-custodial embedded Solana wallet (Privy). All trades settle from that wallet on mainnet.
- **Spot swaps.** Built with the Jupiter Swap API. bettr quotes five routes in parallel (Jupiter, and Jupiter restricted to Raydium, Orca, Meteora or PumpSwap pools), takes the most output, adds priority fees, signs with the scoped signer and sends to mainnet ([`server/src/services/spot/`](server/src/services/spot/)).
- **Perps.** Orders go to Phoenix onchain through a per-user, trade-only delegate key (encrypted at rest) and a fee relayer ([`server/src/services/perps/`](server/src/services/perps/), [`server/crates/phoenix`](server/crates/phoenix)).
- **Fees.** A flat $0.05 per trade (capped at 0.002 SOL) goes to a treasury.
- **Web app and extension.** Every transaction is confirmed and signed by the user's own wallet. Deposits and withdrawals are SOL and SPL transfers built with `@solana/kit`.
- **Reading the chain.** Balances and token accounts come from Solana RPC, proxied through the API and priced with CoinGecko.

## Architecture

```mermaid
flowchart TD
    X["X<br/>posts tagging @bettrbot0"] -- "X Activity API webhook<br/>(signed, deduped by post id)" --> API
    Web["Web app<br/>app.bettrbot.xyz"] -- REST + SSE --> API
    Ext["Chrome extension<br/>on x.com"] -- REST --> API

    API["api · Rust, axum<br/>auth · rules · portfolio · token search · RPC proxy"]
    API -- posts --> Q[("Redis Streams")]
    Q --> Trader

    subgraph Trader["trader · Rust"]
        direction LR
        T1["parse +<br/>user rules"] --> T2["CoinGecko<br/>safety checks"] --> T3["route +<br/>fair price"] --> T4["Privy<br/>signer"] --> T5["send +<br/>reply on X"]
    end

    CG["CoinGecko API"] -.-> T2
    CG -.-> T3
    CG -.-> API
    T5 --> SOL["Solana mainnet<br/>Jupiter · Raydium · Orca · Meteora · PumpSwap · Phoenix"]
    API --- DB[("Postgres")]
    Trader --- DB
    Trader -. "every 15s / 15 min" .-> Jobs["waiting orders + DCA · stale post sweep · portfolio snapshots"]
```

| Path | What |
|---|---|
| [`server/`](server/) | Rust workspace. Binaries: `api` (HTTP, X webhook, migrations on start), `trader` (executes trades from the queue, runs orders and DCA) and `cli` (ops, quotes and dry runs). Venue code in [`server/crates/`](server/crates/). |
| [`client/`](client/) | Next.js web app: X sign-in through Privy, onboarding (rules, signer, funding), holdings, trades, orders, activity, wallet lookup and invocations. |
| [`extension/`](extension/) | Chrome extension (Bun + React): command composer, token autocomplete, safety estimate and copy-trade on X. |
| [`docs/`](docs/) | Next.js docs site: commands, rules, safety, extension install. |
| [`landing/`](landing/) | Next.js landing page. |
| [`docker-compose.yml`](docker-compose.yml) | Postgres 17 and Redis 8 for local development. |

**Production.** `api`, `trader`, Postgres, Redis and Caddy (auto TLS) run in Docker Compose on one AWS EC2 instance (`api.bettrbot.xyz`). The web app, docs and landing page are on Vercel.

## Run it locally

**Needs:** Rust (stable, edition 2024), Node 20+, Bun, Docker. Keys for X, Privy, CoinGecko (Analyst or above), Jupiter and a Solana RPC.

```bash
# 1. infra
docker compose up -d                      # Postgres on 5433, Redis on 6379

# 2. config
cp .env.example .env                      # fill in the keys below

# 3. server (runs migrations on start)
cd server
cargo run --bin api                       # http://127.0.0.1:4000
cargo run --bin trader                    # second shell: executes queued trades and orders

# 4. web app
cd client && npm install && npm run dev   # http://localhost:3000

# 5. extension (optional)
cd extension && bun install && bun run build   # load extension/dist unpacked in Chrome
```

Key environment variables (full list in [`.env.example`](.env.example)):

| Var | For |
|---|---|
| `COINGECKO_API_KEY` | CoinGecko Pro key (Analyst or above), required |
| `X_CLIENT_ID`, `X_CLIENT_SECRET`, `BOT_BEARER_TOKEN`, `ACCESS_TOKEN`, `REFRESH_TOKEN` | X app and bot account |
| `PRIVY_APP_ID`, `PRIVY_APP_SECRET`, `PRIVY_VERIFICATION_KEY`, `PRIVY_SIGNER_ID`, `PRIVY_SIGNER_PRIVATE_KEY` | Embedded wallets and the scoped bot signer |
| `JUPITER_API_KEY` | Jupiter Swap API |
| `SOLANA_RPC_URL` | Mainnet RPC |
| `TREASURY_ADDRESS` | Receives the per-trade fee |
| `DATABASE_URL`, `REDIS_URL` | Defaults match [`docker-compose.yml`](docker-compose.yml) |
| `DELEGATE_KEYS_SECRET`, `RELAYER_PRIVATE_KEY` | Encrypts perps delegate keys; pays Phoenix network fees |
| `CLIENT_URL`, `EXTENSION_ORIGIN` | Allowed CORS origins |
| `DRY_RUN` | Defaults to `true`: every check runs and the bot replies "Dry run" without signing. Set `false` for real trades. |

To receive mentions, expose the API publicly and register the webhook. This removes old subscriptions, re-creates the webhook and subscribes to mentions and replies:

```bash
cargo run --bin cli -- setup-webhook https://<public-url>
```

### Try it without X

The CLI runs the same pipeline (parsing, CoinGecko safety, routing) without posting anything:

```bash
cargo run --bin cli -- spot-quote "s b BONK 0.01" strict      # safety verdict + best route, sends nothing
cargo run --bin cli -- perp-quote "p l SOL 20 3x" balanced    # leverage, mark and volatility checks
cargo run --bin cli -- preview <x_username> "s b BONK 0.1"    # the exact reply the bot would post
cargo run --bin cli -- wallet <address>                       # any wallet's CoinGecko PnL and latest swaps
cargo run --bin cli -- token-details <mint>                   # CoinGecko token data, pools and chart
```

## Tests

```bash
cd server && cargo test          # intent parser, safety presets, routing, replies, CoinGecko parsing
cd extension && bun test         # command parser, safety and trade estimates
cd client && npm run lint
```

## Stack

Rust (axum, sqlx, tokio) · Postgres · Redis Streams · Next.js · Tailwind v4 · Privy (embedded wallets and key-quorum signer) · Solana Kit · CoinGecko Pro API · Jupiter · Phoenix · X API v2 · Docker · AWS · Vercel
