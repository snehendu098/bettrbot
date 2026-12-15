// Docs content: one source for the rendered page, "Copy Markdown" and search.
// Live grammar mirrors server/src/services/intent.rs; `soon` rows are not parsed by the bot yet.
import { APP_URL, BOT_HANDLE } from "@/lib/site";

// Inline markup in strings: `code`, **bold**, *em*, [text](href). Markdown/search: ./markdown.ts.

export type Cmd = { cmd: string; does: string; soon?: boolean };
export type Block =
  | { h: string }
  | { p: string }
  | { code: string }
  | { table: string[][] }
  | { cmds: Cmd[] }
  | { note: string; soon?: boolean };

export type DocPage = {
  slug: string;
  title: string;
  lead: string;
  group: string;
  soon?: boolean;
  body: Block[];
};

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
      {
        p: "Every command is a **product**, a **verb**, then its arguments, separated by spaces. Letters are case-insensitive.",
      },
      {
        table: [
          ["Product", "Verbs", "Trades on"],
          [
            "`s` spot",
            "`b` buy · `s` sell · `x` cancel",
            "Best route across Jupiter, Meteora, Orca, Raydium, PumpSwap",
          ],
          [
            "`p` perps",
            "`l` long · `s` short · `c` close · `x` cancel · `t` TP/SL",
            "Phoenix and Pacifica, best price picked",
          ],
          ["`d` DCA", "`b` start · `x` stop", "Spot, split over time"],
          ["`copy`", "reply to a bettr trade", "Your wallet, your rules"],
          [
            "`bal` `pos` `pnl` `orders` `help`",
            "one word, read-only",
            "Nothing is signed",
          ],
        ],
      },
      { h: "What happens after you post" },
      {
        p: "1. The bot reads the command after the mention.\n2. Your **rules** are checked: per-trade and per-day caps, and your safety preset.\n3. On a buy, **CoinGecko** onchain data decides if the token is safe: liquidity, pool age, holders and smart-money signals, mint and freeze authority, honeypot flags, fair price. Sells only get the fair-price check, so you can always exit.\n4. The trade is signed by your scoped signer and sent on Solana.\n5. The bot replies in the thread with the fill, or with the reasons it said no.",
      },
      {
        note: "bettr never holds your keys. The bot signs only through a key-quorum signer you add, and only within your rules.",
      },
      { h: "Where to go next" },
      {
        p: "New here? Start with the [Quickstart](/quickstart). Looking for exact syntax? See the [Grammar](/grammar) cheat sheet. Limits, market-cap triggers and DCA are explained in [Waiting orders](/waiting-orders).",
      },
    ],
  },
  {
    slug: "quickstart",
    group: "",
    title: "Quickstart",
    lead: "Your first trade from a post, in five steps.",
    body: [
      {
        p: "You need an X account and a little SOL. Everything else happens in the web app.",
      },
      { h: "1. Sign in with X" },
      {
        p: `Open the [web app](${APP_URL}) and sign in with X. bettr creates an embedded Solana wallet for you. It is yours: self-custodial, settled on mainnet.`,
      },
      { h: "2. Set your rules" },
      {
        p: "Pick a per-trade cap and a per-day cap in SOL, and a safety preset: `strict`, `balanced` or `degen`. The bot can never trade past these. See [Safety & limits](/safety).",
      },
      { h: "3. Add the bot signer" },
      {
        p: "Approve the scoped signer. It lets the bot sign trades for you, only within your rules. You can remove it any time.",
      },
      { h: "4. Fund your wallet" },
      {
        p: "Send SOL to your bettr wallet address, shown on the funding step and in the account menu.",
      },
      { h: "5. Post a command" },
      { p: "Post or reply on X with a mention and a command:" },
      { code: `${BOT} s b BONK 0.01` },
      {
        p: "The bot replies in the thread with the fill and a Solscan link. Every invocation, even a rejected one, shows up under **Invocations** in the web app.",
      },
      {
        note: "Tip: the bettr extension builds commands in the X composer, autocompletes tokens, and estimates the trade before you post. [Install it](/extension).",
      },
    ],
  },
  {
    slug: "extension",
    group: "",
    title: "Browser extension",
    lead: "Autocomplete and live previews for bettr commands, right in the X composer.",
    body: [
      { p: "[Download bettr-extension.zip](/bettr-extension.zip)" },
      { h: "What it does" },
      {
        p: `While you write a post to ${BOT} on x.com, the extension autocompletes tokens and shows a live preview of the trade before you post. It only runs on x.com and talks only to \`api.bettrbot.xyz\`.`,
      },
      { h: "Install" },
      {
        p: "Works in Chrome, Brave, Arc and Edge. Firefox is not supported yet.",
      },
      {
        p: "1. Download `bettr-extension.zip` and unzip it.\n2. Open `chrome://extensions` (`brave://extensions` in Brave).\n3. Turn on **Developer mode**, top right.\n4. Click **Load unpacked** and pick the unzipped folder.\n5. Pin bettr, then open x.com.",
      },
      { h: "Updates" },
      {
        note: "The Chrome Web Store listing is pending. A manual install does not update itself: download the zip again for a new version.",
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
      {
        p: "One choice sets the token checks, slippage, max leverage and liquidation buffer.",
      },
      {
        note: "Token checks (liquidity, pool age, holders, mint and freeze authority, launchpad, score, smart-money signals, honeypot) block **buys only**. Sells are never blocked by them, so you can always exit a risky token.",
      },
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
          ["Slippage (tighten per trade with `slip<n>%`)", "1%", "3%", "10%"],
          [
            "Max deviation from CoinGecko price (buys and sells)",
            "2%",
            "5%",
            "15%",
          ],
          ["Max perp leverage", "2x", "5x", "venue max"],
          ["Liquidation buffer (daily moves)", "3×", "1.5×", "—"],
        ],
      },
      { h: "Smart-money signals" },
      {
        p: "Every buy also reads who holds and trades the token, from CoinGecko onchain data. The **largest single holder** excludes pools and exchanges. The **holder-count drop** compares today with 7 days ago. **Top traders sold out N/10** is shown for context and never blocks. Missing data never blocks a trade. See [CoinGecko data](/coingecko).",
      },
      { h: "What sells still check" },
      {
        p: "A sell is checked for a fair price against CoinGecko, your balance, and the minimum size: a trade worth less than the $0.05 fee is refused.",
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
      { code: `${BOT} s b <token> <sol>\n${BOT} s b <token> $<usd>` },
      { p: "Spends `<sol>` SOL, or a dollar amount, on `<token>`." },
      {
        code: `${BOT} s b BONK 0.1\n${BOT} s b $WIF $10\n${BOT} s b DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 0.1`,
      },
      { h: "Sell" },
      {
        code: `${BOT} s s <token> <amount>\n${BOT} s s <token> <n>%\n${BOT} s s <token> all`,
      },
      {
        p: "Sells a number of token units, a share of your holding, or all of it. A percent must be above 0% and at most 100%.",
      },
      {
        code: `${BOT} s s BONK 1000000\n${BOT} s s BONK 50%\n${BOT} s s BONK all`,
      },
      { h: "Naming a token" },
      {
        p: "Use a symbol (`BONK`), a cashtag (`$BONK`) or the mint address. Symbols resolve through CoinGecko, which prefers the real listed token over copycats. For fresh launches the mint is the safest choice.",
      },
      {
        p: "As a reply, `this` means the token named in the post you reply to. That post must name exactly one token, as a cashtag or a mint. If it names none or several, nothing is traded.",
      },
      { code: `${BOT} s b this 0.1` },
      {
        note: "`this` and `s x` work from X only. In the extension and the web app, the preview reads *Tweet this to run it*, followed by the command.",
      },
      { h: "Options" },
      { p: "Options go after the amount, in any order, each at most once." },
      {
        table: [
          ["Option", "On", "Means"],
          [
            "`slip<n>%`",
            "buys and sells",
            "Slippage for this trade. Looser than your preset is capped at the preset, without a mention",
          ],
          [
            "`lim<price>`",
            "buys",
            "Wait until the CoinGecko price is at or below `<price>`, then buy",
          ],
          [
            "`mc<cap>`",
            "buys",
            "Wait until market cap is at or above `<cap>`, then buy. Takes `k`, `m` or `b`, e.g. `mc1m`",
          ],
          ["`tp<price>`", "buys", "Take profit on the amount bought"],
          ["`sl<price>`", "buys", "Stop loss on the amount bought"],
        ],
      },
      {
        p: "`lim` and `mc` can't be combined. `tp` and `sl` form a pair: when one fires, the other is cancelled. They sell exactly the amount the buy got: if you sold part of it by hand, the exit fails instead of selling the rest. Waiting buys and exits are covered in [Waiting orders](/waiting-orders).",
      },
      {
        code: `${BOT} s b BONK 0.1 slip1%\n${BOT} s b BONK 0.1 lim0.00002\n${BOT} s b WIF 0.5 mc1m\n${BOT} s b BONK 0.1 tp0.00004 sl0.00001`,
      },
      { h: "Cancel waiting orders" },
      { code: `${BOT} s x BONK` },
      { p: "Cancels every waiting spot order for that token." },
      { h: "All spot commands" },
      {
        cmds: [
          {
            cmd: "s b <token> <sol>|$<usd>",
            does: "Buy with SOL or a dollar amount",
          },
          {
            cmd: "s s <token> <amount>|<n>%|all",
            does: "Sell units, a share, or everything",
          },
          {
            cmd: "s b this <sol>",
            does: "Buy the token in the post you reply to",
          },
          { cmd: "… slip<n>%", does: "Tighter slippage than your preset" },
          {
            cmd: "… lim<price> · mc<cap>",
            does: "Buy once the price or market cap is reached",
          },
          {
            cmd: "… tp<price> sl<price>",
            does: "Take profit / stop loss on the amount bought",
          },
          { cmd: "s x <token>", does: "Cancel waiting spot orders" },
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
      {
        p: "`l` opens a long, `s` a short. Margin is in USD (the `$` is optional). Leverage is `1x` to `100x`, capped by your preset.",
      },
      { code: `${BOT} p l SOL $10 5x\n${BOT} p s BTC 25 3x phx` },
      { h: "Options" },
      {
        p: "Options are words added after the leverage, in any order, each at most once. They are prefixed words, not `@price`: X turns `@56` into a mention.",
      },
      {
        table: [
          ["Option", "Means"],
          [
            "`lim<price>`",
            "Rest as a limit order at `<price>` instead of buying at market",
          ],
          [
            "`tp<price>` · `tp+<n>%`",
            "Take profit at a price, or a gain from entry",
          ],
          [
            "`sl<price>` · `sl-<n>%`",
            "Stop loss at a price, or a loss from entry",
          ],
          [
            "`ts<n>%`",
            "Trailing stop: close once the mark retraces `<n>%` from its best. Under 50%",
          ],
          [
            "`pac` · `phx`",
            "Force Pacifica or Phoenix. Left out, the bot picks the best price",
          ],
        ],
      },
      {
        p: "A percent exit is measured from entry: the limit price for a limit open, the position's entry for `p t`. The sign is optional, a take profit is always a gain and a stop loss always a loss. It must be under 100%.",
      },
      {
        code: `${BOT} p l SOL $10 5x lim120\n${BOT} p l SOL $10 5x tp180 sl140\n${BOT} p l SOL $10 5x tp+20% sl-10%\n${BOT} p l SOL $10 5x ts3%\n${BOT} p s ETH $20 2x lim4200 tp3800 sl4400 pac`,
      },
      {
        note: "Trailing stops are checked about every 15 seconds, so a fast move can slip a few percent past the trail.",
      },
      { h: "Manage a position" },
      {
        code: `${BOT} p c SOL            # close all\n${BOT} p c SOL 50%        # close half\n${BOT} p t SOL tp190 sl150 # set or move TP/SL\n${BOT} p t SOL tp+15%      # TP 15% above entry\n${BOT} p x SOL            # cancel resting orders`,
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
          {
            cmd: "… tp<price>|tp+<n>% sl<price>|sl-<n>%",
            does: "Attach take profit / stop loss",
          },
          { cmd: "… ts<n>%", does: "Trailing stop" },
          { cmd: "p c <coin> [<n>%]", does: "Close all or part" },
          { cmd: "p t <coin> tp… sl…", does: "Set TP/SL on an open position" },
          { cmd: "p x <coin>", does: "Cancel resting orders" },
        ],
      },
    ],
  },
  {
    slug: "dca",
    group: "Commands",
    title: "DCA",
    lead: "Split a buy into equal parts over time.",
    body: [
      { h: "Start a plan" },
      { code: `${BOT} d b <token> <sol total> <buys> <every>` },
      {
        p: "Spends `<sol total>` SOL in `<buys>` equal buys, `<every>` apart. The first buy happens right away.",
      },
      { code: `${BOT} d b BONK 1 4 1h     # 1 SOL in 4 buys, 1 hour apart` },
      {
        table: [
          ["Part", "Allowed"],
          ["`<buys>`", "2 to 48"],
          ["`<every>`", "5m to 7d, written as `30m`, `1h` or `2d`"],
        ],
      },
      { h: "Stop a plan" },
      { code: `${BOT} d x BONK` },
      {
        p: "Each buy runs through your rules and safety checks like any other trade, and replies in the thread. A failed buy is skipped; after 3 failed buys in a row the plan stops.",
      },
      {
        table: [
          ["When", "Reply ends with"],
          ["A buy fills", "DCA 2/4."],
          ["A buy is skipped", "DCA 3/4, buy skipped: <reason>"],
          [
            "Third failure in a row",
            "DCA 3/4 stopped after 3 failed buys: <reason>",
          ],
        ],
      },
      {
        note: "DCA works from X only. In the extension and the web app, the preview reads *Tweet this to run it*, followed by the command.",
      },
      { h: "All DCA commands" },
      {
        cmds: [
          { cmd: "d b <token> <sol> <buys> <every>", does: "Start a DCA plan" },
          { cmd: "d x <token>", does: "Stop it" },
        ],
      },
    ],
  },
  {
    slug: "waiting-orders",
    group: "Commands",
    title: "Waiting orders",
    lead: "How limit, market-cap, exit and DCA orders wait and fire.",
    body: [
      {
        p: "Spot `lim` and `mc` buys, spot `tp`/`sl` exits, perp trailing stops and DCA plans don't fill right away. They wait, and the bot checks them for you.",
      },
      { h: "Placing one" },
      {
        p: "A waiting buy runs every check first, as if you were buying now: rules, caps, CoinGecko safety, the route and your balance. If any fails, nothing is placed and the reply says why.",
      },
      {
        table: [
          ["Order", "Reply when placed"],
          [
            "`lim`",
            "Limit set: buy 0.1 SOL of $BONK at ≤$0.00002. Expires in 7d. Id 3F2A.",
          ],
          [
            "`mc`",
            "Limit set: buy 0.5 SOL of $WIF once market cap ≥$1M. Expires in 7d. Id 7KQ9.",
          ],
        ],
      },
      {
        p: "In the extension and the web app, the preview reads *Would wait until price ≤$0.00002 (up to 7d), then buy …*",
      },
      { h: "How they're checked" },
      {
        p: "1. Every 15 seconds or so, against CoinGecko prices (spot) or Phoenix marks (perps).\n2. When one fires, it re-runs your rules, daily caps, CoinGecko safety checks and wallet policy, as if you had just posted it.\n3. The bot replies in the original thread when it fires.",
      },
      {
        table: [
          ["Fired by", "Reply starts with"],
          ["`lim`", "Limit hit:"],
          ["`mc`", "Market cap hit:"],
          ["`tp`", "Take profit hit:"],
          ["`sl`", "Stop loss hit:"],
          ["`ts`", "Trailing stop hit:"],
        ],
      },
      {
        p: "Spot `tp` and `sl` sell exactly the amount the buy got. If you sold part of it by hand, that exit fails instead of selling the rest.",
      },
      { h: "Limits" },
      {
        table: [
          ["Limit", "Value"],
          ["Waiting orders per user", "20"],
          ["DCA plans per user", "5"],
          ["Expiry", "7 days, without a reply"],
        ],
      },
      { h: "Ids and cancelling" },
      {
        p: "Each reply shows a 4-character Id, like `3F2A`. Cancel from the **Orders** list in the web app, or post:",
      },
      {
        code: `${BOT} s x BONK     # waiting spot orders\n${BOT} d x BONK     # a DCA plan\n${BOT} p x SOL      # resting perp orders`,
      },
      {
        p: "If an order fired before you cancelled it, the app shows *Already triggered or gone*.",
      },
      {
        note: "Trailing stops poll rather than stream, so a fast move can slip a few percent before the close.",
      },
    ],
  },
  {
    slug: "copy-trading",
    group: "Commands",
    title: "Copy trading",
    lead: "Repeat a trade you see on the timeline.",
    body: [
      { h: "Reply copy" },
      { code: `${BOT} copy\n${BOT} copy 0.5x\n${BOT} copy $5` },
      {
        p: "Reply to any executed bettr trade, the command post or the bot's receipt. You make the same trade from **your** wallet, with **your** rules, caps and safety checks. Scale it with `0.1x` to `10x`, or set a dollar size. Percent sells and closes copy as they are.",
      },
      {
        p: "A copied perp keeps the original's options, like a limit price or exits. `copy $5` sets $5 of margin on an open, and works on buys and opens only. Copy the original trade, not another copy.",
      },
      {
        note: "Copy works from X only. In the extension and the web app, the preview reads *Tweet this to run it*, followed by the command.",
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
      {
        p: "It runs on your wallet with your limits and safety checks, like any other trade.",
      },
      { h: "All copy commands" },
      {
        cmds: [
          { cmd: "copy", does: "Same trade, same size" },
          { cmd: "copy <n>x", does: "Scaled, 0.1x to 10x" },
          { cmd: "copy $<usd>", does: "Same trade at a dollar size" },
          {
            cmd: "follow @user $5",
            does: "Auto-copy an X user's bettr trades, inside your daily cap",
            soon: true,
          },
        ],
      },
    ],
  },
  {
    slug: "account",
    group: "Commands",
    title: "Account replies",
    lead: "Ask the bot about your account. Nothing is signed.",
    body: [
      {
        code: `${BOT} bal\n${BOT} pos\n${BOT} pnl\n${BOT} orders\n${BOT} help`,
      },
      {
        p: "Post one word with the mention. The bot replies in the thread. These also preview in the web app and the extension.",
      },
      {
        cmds: [
          { cmd: "bal · balance", does: "Wallet balance" },
          { cmd: "pos · positions", does: "Your open positions" },
          { cmd: "pnl", does: "Your profit and loss" },
          { cmd: "orders", does: "Your waiting orders" },
          { cmd: "help", does: "A short command cheat sheet" },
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
        p: "Liquidity, pool age, holder concentration, mint and freeze authority, honeypot flags and fair price, plus smart-money signals. These block buys only; sells get the fair-price check, so you can always exit.",
      },
      {
        table: [
          ["Signal", "Strict", "Balanced", "Degen"],
          [
            "Largest single holder (excludes pools and exchanges)",
            "blocks above 15%",
            "blocks above 30%",
            "warns",
          ],
          [
            "Holder-count drop over 7 days",
            "blocks above 10%",
            "blocks above 25%",
            "warns",
          ],
          [
            "Top traders sold out N/10",
            "shown only",
            "shown only",
            "shown only",
          ],
        ],
      },
      {
        p: "Missing data never blocks a trade. Thresholds for every check are on [Safety & limits](/safety).",
      },
      { h: "Cost-basis PnL" },
      {
        p: "**Positions** shows realized and unrealized PnL per token, plus totals, worked out from your wallet's trade history.",
      },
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
          [
            "Largest holder",
            "`/onchain/networks/solana/tokens/{mint}/top_holders`",
          ],
          [
            "Holder-count trend",
            "`/onchain/networks/solana/tokens/{mint}/holders_chart`",
          ],
          [
            "Top traders",
            "`/onchain/networks/solana/tokens/{mint}/top_traders`",
          ],
          ["Cost-basis PnL", "`/onchain/wallets/{address}/pnl`"],
          [
            "Wallet swaps",
            "`/onchain/networks/solana/wallets/{address}/trades`",
          ],
          ["Funding, open interest, volume", "`/derivatives`"],
        ],
      },
    ],
  },
  {
    slug: "coming-soon",
    group: "Roadmap",
    title: "Coming soon",
    lead: "Commands we may add next.",
    soon: true,
    body: [
      {
        note: "Nothing on this page works yet. The syntax is a proposal and may change before launch.",
        soon: true,
      },
      {
        cmds: [
          {
            cmd: "follow @user $5",
            does: "Auto-copy an X user's bettr trades, inside your daily cap",
            soon: true,
          },
          {
            cmd: "t @user 0.1",
            does: "Tip SOL to another bettr user",
            soon: true,
          },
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
        code: `s b <token>|this <sol>|$<usd> [lim<price>|mc<cap>] [tp<price>] [sl<price>] [slip<n>%]\ns s <token>|this <amount>|<n>%|all [slip<n>%]\ns x <token>\n\np l|s <coin> <usd> <lev>x [lim<price>] [tp<exit>] [sl<exit>] [ts<n>%] [pac|phx]\np c <coin> [<n>%] [pac|phx]\np t <coin> [tp<exit>] [sl<exit>] [pac|phx]\np x <coin> [pac|phx]\n\nd b <token> <sol total> <buys> <every>\nd x <token>\n\ncopy [<n>x|$<usd>]\n\nbal · pos · pnl · orders · help`,
      },
      {
        note: "`this`, `s x`, `d b`, `d x` and `copy` run from X only. Spot and perp trades also run from the web app.",
      },
      { h: "Rules" },
      {
        table: [
          ["Rule", "Detail"],
          ["Case", "Ignored. `S B bonk 0.1` works"],
          ["Mentions", "Leading `@mentions` are skipped, so replies work"],
          [
            "`$` prefix",
            "Optional on tokens, coins and margins. On a spot buy amount, `$` means USD",
          ],
          [
            "Token",
            "Symbol or mint, letters and digits, up to 44 characters. `this` in a reply",
          ],
          ["Coin", "Perp symbol, up to 12 characters"],
          ["Leverage", "`1x` to `100x`, then capped by your preset"],
          ["Percent", "Above `0%`, at most `100%`"],
          ["`<exit>`", "A price, or `+<n>%` / `-<n>%` from entry, under 100%"],
          ["Trailing stop", "`ts<n>%`, above 0% and under 50%"],
          [
            "Slippage",
            "`slip<n>%`, above 0% and at most 50%; capped at your preset",
          ],
          ["Market cap", "`mc<cap>` with optional `k`, `m` or `b`"],
          ["DCA", "2 to 48 buys, every 5m to 7d"],
          ["Copy size", "`0.1x` to `10x`, or `$<usd>`"],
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
      {
        p: "A command the bot can't read is never traded. It replies with the reason, then a reminder of the basics:",
      },
      {
        code: "<reason>. Try: s b BONK 0.1 (buy with 0.1 SOL), s s BONK 1000 (sell), p l SOL 20 3x (long $20 at 3x), p c SOL 50% (close half)",
      },
      {
        table: [
          ["Reason", "Fix"],
          [
            "unknown command",
            "Start with `s`, `p`, `d` or `copy`, or post a word like `help`",
          ],
          [
            "use: s b <token> <sol>|$<usd> …",
            "Check the spot shape and options",
          ],
          [
            "use: p l|s <coin> <usd margin> <leverage>x …",
            "Check the perp shape and options",
          ],
          [
            "use: d b <token> <sol total> <buys> <every, e.g. 1h>, or d x <token>",
            "Check the DCA shape",
          ],
          [
            "DCA takes 2 to 48 buys, 5m to 7d apart",
            "Change the count or the interval",
          ],
          [
            "use: copy, copy 0.5x or copy $5 (0.1x to 10x)",
            "Check the copy size",
          ],
          [
            "amount must be a positive number",
            "Use digits, like `0.1`. Buys can't use `%`",
          ],
          [
            "token must be a symbol or a mint address",
            "Letters and digits only",
          ],
          ["leverage must look like 3x (1x to 100x)", "Add the `x`"],
          ["venue must be pac or phx", "Or leave the venue out"],
          ["percent must be above 0% and at most 100%", "Use `1%` to `100%`"],
          [
            "slippage must be above 0% and at most 50%",
            "Use something like `slip1%`",
          ],
          [
            "trailing stop must look like ts3% (above 0%, below 50%)",
            "Use something like `ts3%`",
          ],
        ],
      },
      {
        p: "A command that parses can still be refused by your limits or the safety checks. Those replies list the reasons. See [Safety & limits](/safety).",
      },
      { h: "Trade replies" },
      { p: "Other refusals, for commands that read fine:" },
      {
        table: [
          ["Reply", "Why"],
          [
            "`this` works only as a reply to a post that names one token",
            "`this` was posted outside a reply",
          ],
          [
            "found N tokens in that post, use s b <token> <amount>",
            "The post names no token, or several",
          ],
          [
            "you don't hold that many tokens",
            "Selling more than you hold, or `all` / `%` of a token you don't hold",
          ],
          [
            "you have 20 waiting orders, cancel some first",
            "Waiting order limit reached",
          ],
          [
            "you have 5 DCA plans running, stop one first",
            "DCA plan limit reached",
          ],
          [
            "Didn't copy: reply copy to a bettr trade",
            "`copy` was posted outside a reply",
          ],
          [
            "Didn't copy: that post isn't an executed bettr trade",
            "Nothing ran from that post",
          ],
          [
            "Didn't copy: that post is itself a copy. Reply copy to the original trade.",
            "Copies can't be copied",
          ],
          [
            "Didn't copy: copy $ works on buys and opens only",
            "`copy $5` on a sell or close",
          ],
          [
            "Didn't copy: only spot and perp trades can be copied",
            "DCA, cancels and account replies can't be copied",
          ],
        ],
      },
    ],
  },
];
