// Docs content: one source for the rendered page, "Copy Markdown" and search.
// Live grammar mirrors server/src/services/intent.rs; `soon` rows are not parsed by the bot yet.
import { APP_URL, BOT_HANDLE } from "@/lib/site";

// Inline markup in strings: `code`, **bold**, *em*, [text](href). Markdown/search: ./markdown.ts.

export type Cmd = { cmd: string; does: string; soon?: boolean };
export type Block =
  { h: string } | { p: string } | { code: string } | { table: string[][] } | { cmds: Cmd[] } | { note: string; soon?: boolean };

export type DocPage = { slug: string; title: string; lead: string; group: string; soon?: boolean; body: Block[] };

const BOT = `@${BOT_HANDLE}`;

export const PAGES: DocPage[] = [
  {
    slug: "",
    group: "",
    title: "Overview",
    lead: "Trade Solana from your X timeline.",
    body: [
      {
        p: `Tag **${BOT}** in a post or reply with a short command. bettr trades from your own wallet, inside limits you set, and replies in the thread with the result.`,
      },
      {
        code: `${BOT} s b BONK 0.1        # buy BONK with 0.1 SOL\n${BOT} p l SOL $10 5x      # long SOL, $10 margin, 5x`,
      },
      { h: "How a command reads" },
      { p: "Every command is a **product**, a **verb**, then its arguments, separated by spaces. Letters are case-insensitive." },
      {
        table: [
          ["Product", "Verbs", "Trades on"],
          ["`s` spot", "`b` buy · `s` sell", "Best route across Jupiter, Meteora, Orca, Raydium, PumpSwap"],
          ["`p` perps", "`l` long · `s` short · `c` close · `x` cancel · `t` TP/SL", "Phoenix and Pacifica, best price picked"],
        ],
      },
      { h: "What happens after you post" },
      {
        p: "1. The bot reads the command after the mention.\n2. Your **rules** are checked: per-trade and per-day caps, and your safety preset.\n3. **CoinGecko** onchain data decides if the trade is safe: liquidity, pool age, holders and smart-money signals, mint and freeze authority, honeypot flags, fair price.\n4. The trade is signed by your scoped signer and sent on Solana.\n5. The bot replies in the thread with the fill, or with the reasons it said no.",
      },
      { note: "bettr never holds your keys. The bot signs only through a key-quorum signer you add, and only within your rules." },
      { h: "Where to go next" },
      {
        p: "New here? Start with the [Quickstart](/quickstart). Looking for exact syntax? See the [Grammar](/grammar) cheat sheet. Order types we are building next are on [Coming soon](/coming-soon).",
      },
    ],
  },
  {
    slug: "quickstart",
    group: "",
    title: "Quickstart",
    lead: "Your first trade from a post, in five steps.",
    body: [
      { p: "You need an X account and a little SOL. Everything else happens in the web app." },
      { h: "1. Sign in with X" },
      {
        p: `Open the [web app](${APP_URL}) and sign in with X. bettr creates an embedded Solana wallet for you. It is yours: self-custodial, settled on mainnet.`,
      },
      { h: "2. Set your rules" },
      {
        p: "Pick a per-trade cap and a per-day cap in SOL, and a safety preset: `strict`, `balanced` or `degen`. The bot can never trade past these. See [Safety & limits](/safety).",
      },
      { h: "3. Add the bot signer" },
      { p: "Approve the scoped signer. It lets the bot sign trades for you, only within your rules. You can remove it any time." },
      { h: "4. Fund your wallet" },
      { p: "Send SOL to your bettr wallet address, shown on the funding step and in the account menu." },
      { h: "5. Post a command" },
      { p: "Post or reply on X with a mention and a command:" },
      { code: `${BOT} s b BONK 0.01` },
      {
        p: "The bot replies in the thread with the fill and a Solscan link. Every invocation, even a rejected one, shows up under **Invocations** in the web app.",
      },
      {
        note: "Tip: the bettr extension builds commands in the X composer, autocompletes tokens, and estimates the trade before you post.",
      },
    ],
  },
  {
    slug: "safety",
    group: "",
    title: "Safety & limits",
    lead: "The rules the bot checks before it signs anything.",
    body: [
      { h: "Spending limits" },
      {
        p: "Two caps, both in SOL: **per trade** and **per day**. Perp margin is converted to SOL and counts against the same caps. A trade that would cross a cap is refused.",
      },
      { h: "Safety presets" },
      { p: "One choice sets the token checks, slippage, max leverage and liquidation buffer." },
      {
        table: [
          ["", "Strict", "Balanced", "Degen"],
          ["Min pool liquidity", "$100k", "$20k", "warn only"],
          ["Min pool age", "7 days", "1 day", "warn only"],
          ["Max top-10 holder share", "50%", "80%", "warn only"],
          ["Max largest single holder", "15%", "30%", "warn only"],
          ["Max holder-count drop, 7 days", "10%", "25%", "warn only"],
          ["Mint / freeze authority", "blocked", "blocked", "warn only"],
          ["Launchpad bonding curve", "blocked", "allowed", "allowed"],
          ["Min GeckoTerminal score", "50", "—", "—"],
          ["Slippage", "1%", "3%", "10%"],
          ["Max deviation from CoinGecko price", "2%", "5%", "15%"],
          ["Max perp leverage", "2x", "5x", "venue max"],
          ["Liquidation buffer (daily moves)", "3×", "1.5×", "—"],
        ],
      },
      { h: "Smart-money signals" },
      {
        p: "Every buy also reads who holds and trades the token, from CoinGecko onchain data. The **largest single holder** excludes pools and exchanges. The **holder-count drop** compares today with 7 days ago. **Top traders sold out N/10** is shown for context and never blocks. Missing data never blocks a trade. See [CoinGecko data](/coingecko).",
      },
      { h: "When a trade is blocked" },
      {
        p: "A blocked trade never reaches the signer. The bot replies in plain English with what it found, for example *the creator can still mint more tokens* or *pool is only 3h old*.",
      },
    ],
  },
  {
    slug: "spot",
    group: "Commands",
    title: "Spot",
    lead: "Buy and sell any Solana token, majors to the long tail.",
    body: [
      { h: "Buy" },
      { code: `${BOT} s b <token> <sol>` },
      { p: "Spends `<sol>` SOL on `<token>`." },
      { code: `${BOT} s b BONK 0.1\n${BOT} s b $WIF 0.25\n${BOT} s b DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 0.1` },
      { h: "Sell" },
      { code: `${BOT} s s <token> <amount>\n${BOT} s s <token> <n>%` },
      { p: "Sells a number of token units, or a share of your holding. A percent must be above 0% and at most 100%." },
      { code: `${BOT} s s BONK 1000000\n${BOT} s s BONK 50%\n${BOT} s s BONK 100%` },
      { h: "Naming a token" },
      {
        p: "Use a symbol (`BONK`), a cashtag (`$BONK`) or the mint address. Symbols resolve through CoinGecko, which prefers the real listed token over copycats. For fresh launches the mint is the safest choice.",
      },
      { h: "All spot commands" },
      {
        cmds: [
          { cmd: "s b <token> <sol>", does: "Buy with SOL" },
          { cmd: "s s <token> <amount>", does: "Sell token units" },
          { cmd: "s s <token> <n>%", does: "Sell a share of the holding" },
          { cmd: "s b <token> $<usd>", does: "Buy a dollar amount", soon: true },
          { cmd: "s b <token> <sol> lim<price>", does: "Limit buy, rests until the price is hit", soon: true },
          { cmd: "s b <token> <sol> tp<price> sl<price>", does: "Buy with take profit and stop loss attached", soon: true },
          { cmd: "s b <token> <sol> mc<cap>", does: "Buy when market cap reaches a level, e.g. `mc1m`", soon: true },
          { cmd: "s b <token> <sol> slip<n>%", does: "Tighter slippage than your preset", soon: true },
          { cmd: "s b this <sol>", does: "Buy the token in the post you reply to", soon: true },
          { cmd: "s s <token> all", does: "Sell everything, same as `100%`", soon: true },
        ],
      },
    ],
  },
  {
    slug: "perps",
    group: "Commands",
    title: "Perps",
    lead: "Leveraged longs and shorts on Phoenix and Pacifica.",
    body: [
      { h: "Open a position" },
      { code: `${BOT} p l|s <coin> <usd margin> <lev>x [options]` },
      { p: "`l` opens a long, `s` a short. Margin is in USD (the `$` is optional). Leverage is `1x` to `100x`, capped by your preset." },
      { code: `${BOT} p l SOL $10 5x\n${BOT} p s BTC 25 3x phx` },
      { h: "Options" },
      {
        p: "Options are words added after the leverage, in any order, each at most once. They are prefixed words, not `@price`: X turns `@56` into a mention.",
      },
      {
        table: [
          ["Option", "Means"],
          ["`lim<price>`", "Rest as a limit order at `<price>` instead of buying at market"],
          ["`tp<price>`", "Take profit on the whole position"],
          ["`sl<price>`", "Stop loss on the whole position"],
          ["`pac` · `phx`", "Force Pacifica or Phoenix. Left out, the bot picks the best price"],
        ],
      },
      { code: `${BOT} p l SOL $10 5x lim120\n${BOT} p l SOL $10 5x tp180 sl140\n${BOT} p s ETH $20 2x lim4200 tp3800 sl4400 pac` },
      { h: "Manage a position" },
      {
        code: `${BOT} p c SOL            # close all\n${BOT} p c SOL 50%        # close half\n${BOT} p t SOL tp190 sl150 # set or move TP/SL\n${BOT} p x SOL            # cancel resting orders`,
      },
      {
        p: "Closing is reduce-only at market. `p t` needs at least one of `tp` or `sl`. `p x` cancels resting orders on the first venue that has any. Cancels and TP/SL changes are free.",
      },
      {
        p: "In the web app, the perp panel also shows each market's **funding rate**, **open interest** and **24h volume** from CoinGecko.",
      },
      { h: "All perp commands" },
      {
        cmds: [
          { cmd: "p l|s <coin> <margin> <lev>x", does: "Open at market" },
          { cmd: "… lim<price>", does: "Open as a resting limit order" },
          { cmd: "… tp<price> sl<price>", does: "Attach take profit / stop loss" },
          { cmd: "p c <coin> [<n>%]", does: "Close all or part" },
          { cmd: "p t <coin> tp<price> sl<price>", does: "Set TP/SL on an open position" },
          { cmd: "p x <coin>", does: "Cancel resting orders" },
          { cmd: "… tp+<n>% sl-<n>%", does: "TP/SL relative to entry", soon: true },
          { cmd: "… ts<n>%", does: "Trailing stop", soon: true },
          { cmd: "p m <coin> $<usd>", does: "Add margin to an open position", soon: true },
          { cmd: "p o", does: "List open positions and orders", soon: true },
        ],
      },
    ],
  },
  {
    slug: "copy-trading",
    group: "Commands",
    title: "Copy trading",
    lead: "Repeat a trade you see on the timeline.",
    body: [
      { h: "Reply with the same command" },
      {
        p: `Reply to any bettr trade post with the same command and a mention. It runs on **your** wallet with **your** rules and checks.`,
      },
      { h: "One click in the extension" },
      {
        p: "With the bettr extension, bettr receipts on X get a **Copy this trade** button. It fills the composer with the exact command.",
      },
      { h: "Follow a wallet" },
      {
        p: "In the web app, paste any Solana wallet, or open a token and click one of its top traders. You see the wallet's latest swaps and its PnL, from CoinGecko. **Copy** on a swap opens the usual confirm with the same buy:",
      },
      { code: "s b <mint> <sol>" },
      { p: "It runs on your wallet with your limits and safety checks, like any other trade." },
      { h: "Coming soon" },
      {
        cmds: [
          { cmd: "copy", does: "Reply `copy` to repeat a trade at the same size", soon: true },
          { cmd: "copy 0.5x · copy $5", does: "Copy at a scaled size", soon: true },
          { cmd: "follow @user $5", does: "Auto-copy an X user's bettr trades, inside your daily cap", soon: true },
        ],
      },
    ],
  },
  {
    slug: "coingecko",
    group: "Web app",
    title: "CoinGecko data",
    lead: "What CoinGecko powers in bettr, and where you see it.",
    body: [
      {
        p: "Every decision bettr makes runs on CoinGecko data: resolving a ticker, checking a token, pricing a fill, and showing your portfolio.",
      },
      { h: "Safety checks on every buy" },
      {
        p: "Liquidity, pool age, holder concentration, mint and freeze authority, honeypot flags and fair price, plus smart-money signals:",
      },
      {
        table: [
          ["Signal", "Strict", "Balanced", "Degen"],
          ["Largest single holder (excludes pools and exchanges)", "blocks above 15%", "blocks above 30%", "warns"],
          ["Holder-count drop over 7 days", "blocks above 10%", "blocks above 25%", "warns"],
          ["Top traders sold out N/10", "shown only", "shown only", "shown only"],
        ],
      },
      { p: "Missing data never blocks a trade. Thresholds for every check are on [Safety & limits](/safety)." },
      { h: "Cost-basis PnL" },
      { p: "**Positions** shows realized and unrealized PnL per token, plus totals, worked out from your wallet's trade history." },
      { h: "Follow a wallet" },
      {
        p: "Paste any Solana wallet, or click a token's top trader, to see its latest swaps and PnL. **Copy** opens the usual confirm with `s b <mint> <sol>`. See [Copy trading](/copy-trading).",
      },
      { h: "Perp market stats" },
      {
        p: "The perp panel shows funding rate, open interest and 24h volume for each market. Funding is shown as a plain percent, because CoinGecko doesn't state its period.",
      },
      { h: "Endpoints" },
      {
        table: [
          ["Feature", "CoinGecko endpoint"],
          ["Largest holder", "`/onchain/networks/solana/tokens/{mint}/top_holders`"],
          ["Holder-count trend", "`/onchain/networks/solana/tokens/{mint}/holders_chart`"],
          ["Top traders", "`/onchain/networks/solana/tokens/{mint}/top_traders`"],
          ["Cost-basis PnL", "`/onchain/wallets/{address}/pnl`"],
          ["Wallet swaps", "`/onchain/networks/solana/wallets/{address}/trades`"],
          ["Funding, open interest, volume", "`/derivatives`"],
        ],
      },
    ],
  },
  {
    slug: "coming-soon",
    group: "Roadmap",
    title: "Coming soon",
    lead: "Order types and commands we are building next.",
    soon: true,
    body: [
      { note: "Nothing on this page works yet. The syntax is a proposal and may change before launch.", soon: true },
      { h: "Conditional orders" },
      {
        cmds: [
          { cmd: "s b BONK 0.1 lim0.00002", does: "Spot limit buy", soon: true },
          { cmd: "s b BONK 0.1 tp0.00004 sl0.00001", does: "Spot buy with take profit and stop loss", soon: true },
          { cmd: "s b WIF 0.5 mc1m", does: "Buy when market cap reaches $1M, priced by CoinGecko", soon: true },
          { cmd: "p l SOL $10 5x tp+20% sl-10%", does: "Perp exits relative to entry", soon: true },
          { cmd: "p l SOL $10 5x ts3%", does: "Perp trailing stop", soon: true },
        ],
      },
      { h: "DCA" },
      {
        cmds: [
          { cmd: "d b BONK 1 4 1h", does: "Spend 1 SOL in 4 buys, 1 hour apart", soon: true },
          { cmd: "d x BONK", does: "Stop a DCA", soon: true },
        ],
      },
      { h: "Sizing" },
      {
        cmds: [
          { cmd: "s b BONK $10", does: "Buy in USD", soon: true },
          { cmd: "s s BONK all", does: "Sell everything", soon: true },
          { cmd: "s b BONK 0.1 slip2%", does: "Per-trade slippage, within your preset", soon: true },
        ],
      },
      { h: "From the timeline" },
      {
        cmds: [
          { cmd: "s b this 0.1", does: "Buy the token in the post you reply to", soon: true },
          { cmd: "copy 0.5x", does: "Scaled copy of a bettr trade", soon: true },
          { cmd: "follow @user $5", does: "Auto-copy an X user's bettr trades", soon: true },
          { cmd: "t @user 0.1", does: "Tip SOL to another bettr user", soon: true },
        ],
      },
      { h: "Account" },
      { p: "Read-only commands. Nothing is signed; the bot replies in the thread." },
      {
        cmds: [
          { cmd: "bal", does: "Wallet balance", soon: true },
          { cmd: "pos", does: "Open perp positions", soon: true },
          { cmd: "pnl", does: "Your PnL as a reply (already in the web app)", soon: true },
          { cmd: "orders", does: "Resting orders, with ids to cancel", soon: true },
          { cmd: "help", does: "Command cheat sheet", soon: true },
        ],
      },
    ],
  },
  {
    slug: "grammar",
    group: "Reference",
    title: "Grammar",
    lead: "Every command the bot reads today, on one page.",
    body: [
      {
        code: `s b <token> <sol>\ns s <token> <amount>|<n>%\n\np l|s <coin> <usd> <lev>x [lim<price>] [tp<price>] [sl<price>] [pac|phx]\np c <coin> [<n>%] [pac|phx]\np t <coin> [tp<price>] [sl<price>] [pac|phx]\np x <coin> [pac|phx]`,
      },
      { h: "Rules" },
      {
        table: [
          ["Rule", "Detail"],
          ["Case", "Ignored. `S B bonk 0.1` works"],
          ["Mentions", "Leading `@mentions` are skipped, so replies work"],
          ["`$` prefix", "Optional on tokens, coins and margins"],
          ["Token", "Symbol or mint, letters and digits, up to 44 characters"],
          ["Coin", "Perp symbol, up to 12 characters"],
          ["Leverage", "`1x` to `100x`, then capped by your preset"],
          ["Percent", "Above `0%`, at most `100%`"],
          ["Options", "Prefixed words, any order, each at most once"],
          ["Venue", "`pac` / `pacifica` or `phx` / `phoenix`"],
        ],
      },
    ],
  },
  {
    slug: "errors",
    group: "Reference",
    title: "Errors",
    lead: "What the bot replies when it can't read a command.",
    body: [
      { p: "A command the bot can't read is never traded. It replies with the reason, then a reminder of the basics:" },
      {
        code: "<reason>. Try: s b BONK 0.1 (buy with 0.1 SOL), s s BONK 1000 (sell), p l SOL 20 3x (long $20 at 3x), p c SOL 50% (close half)",
      },
      {
        table: [
          ["Reply", "Fix"],
          ["unknown command", "Start with `s` (spot) or `p` (perps)"],
          ["use: s b <token> <sol> or s s <token> <amount>", "Spot needs a verb, a token and an amount"],
          ["amount must be a positive number", "Use digits, like `0.1`. Buys can't use `%`"],
          ["token must be a symbol or a mint address", "Letters and digits only"],
          ["use: p l|s <coin> <usd margin> <leverage>x …", "Check the perp shape and options"],
          ["leverage must look like 3x (1x to 100x)", "Add the `x`"],
          ["venue must be pac or phx", "Or leave the venue out"],
          ["percent must be above 0% and at most 100%", "Use `1%` to `100%`"],
        ],
      },
      {
        p: "A command that parses can still be refused by your limits or the safety checks. Those replies list the reasons. See [Safety & limits](/safety).",
      },
    ],
  },
];
