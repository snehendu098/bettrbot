import { SERVER_URL } from "@/lib/config";

export type Account = {
  x_username: string;
  wallet_address: string | null;
  bot_signer_enabled: boolean;
};

export type SafetyPreset = "strict" | "balanced" | "degen";

export type TradingRules = {
  enabled: boolean;
  max_sol_per_trade: string;
  max_sol_per_day: string;
  allowed_mints: string[];
  preset: SafetyPreset;
  privy_policy_id: string | null;
  bot_signer_id: string | null;
};

export type TradingRulesInput = Pick<
  TradingRules,
    "enabled" | "max_sol_per_trade" | "max_sol_per_day" | "allowed_mints" | "preset"
>;

export type PostStatus = "received" | "processing" | "executed" | "rejected" | "failed";

export type OrderKind = "swap" | "perp";
export type OrderStatus = "pending" | "confirmed" | "failed";

/** The order a post produced, if it got that far. */
export type PostOrder = {
  kind: OrderKind;
  status: OrderStatus;
  signature: string | null;
  venue: string | null;
  fee_sol: number | null;
};

export type Post = {
  id: string;
  tweet_id: string;
  text: string;
  tweeted_at: string | null;
  status: PostStatus;
  error: string | null;
  created_at: string;
  order: PostOrder | null;
};

export type PublicConfig = { dry_run: boolean };

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export type Holding = {
  mint: string;
  symbol: string;
  name: string;
  image: string | null;
  /** Whole tokens (already divided by 10^decimals). */
  balance: number;
  decimals: number;
  /** Token program owning the account; SOL uses the System program id. */
  token_program: string;
  price_usd: number;
  change_24h: number | null;
  value_usd: number;
  /** Cost basis from the wallet's trades (CoinGecko); null when unknown (usually SOL/USDC). */
  avg_buy_usd?: number | null;
  realized_pnl_usd?: number | null;
  unrealized_pnl_usd?: number | null;
};

export type Holdings = {
  /** Tokens + whichever venue totals loaded. */
  total_usd: number;
  /** null when the venue couldn't be read right now (never a guess). */
  perps_collateral_usd: number | null;
  /** Spot PnL by cost basis; null when unavailable. */
  pnl?: { realized_usd: number; unrealized_usd: number } | null;
  /** SOL first, then tokens by value. */
  tokens: Holding[];
};

export type ActivityKind = OrderKind | "send" | "receive";

export type ActivityItem = {
  id: string;
  kind: ActivityKind;
  summary: string;
  status: OrderStatus | null;
  date: string;
  signature: string | null;
  tweet_id: string | null;
  venue: string | null;
  tokens: string[];
  value_usd: number | null;
};

export type PortfolioRange = "1D" | "1W" | "1M" | "1Y";
export type PortfolioPoint = { t: number; v: number };

export type PerpVenue = "phoenix" | "pacifica";

/** Next setup step. `transaction` is a base64 unsigned transaction for the user's wallet. */
export type PerpSetupStep =
  | { step: "register"; transaction: string } // sign only, then registerPhoenix
  | { step: "delegate"; transaction: string } // sign and send, then confirmPhoenix
  | { step: "done" };

export type PerpPosition = {
  symbol: string;
  side: "long" | "short";
  size: number;
  entry: number;
  mark: number;
  uPnl: number;
  margin: number;
  liqPx?: number;
  takeProfit?: number;
  stopLoss?: number;
};

/** Resting order on a venue. TP/SL legs carry a trigger `orderType` (take_profit_*, stop_*). */
export type OpenOrder = {
  symbol: string;
  side: "buy" | "sell";
  price?: number;
  size: number;
  status: string;
  orderType: string;
  triggerPrice?: number;
  venueOrderId: string;
};

export type PerpAccount = {
  venue: PerpVenue;
  status: "pending" | "active";
  delegate: string;
  equity_usd: number | null;
  available_usd: number | null;
  positions: PerpPosition[];
  open_orders?: OpenOrder[];
  /** CoinGecko logo per base symbol, e.g. images.SOL. */
  images?: Record<string, string>;
};

/** OHLCV bar; `time` is the bar's open, unix seconds. Oldest first. */
export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
export type CandleInterval = "1m" | "5m" | "1h" | "1d";

/** CoinGecko/GeckoTerminal pre-trade screen for spot; numbers may be null. */
export type CoinGeckoCheck = {
  passed: boolean;
  reasons: string[];
  liquidity_usd: number | null;
  pool_age_days: number | null;
  top10_percent: number | null;
  gt_score: number | null;
  honeypot: boolean | null;
  mint_authority: boolean | null;
  freeze_authority: boolean | null;
  coingecko_price_usd: number | null;
  price_deviation_percent?: number | null;
  /** Smart-money signals (null when CoinGecko has no data). */
  largest_holder_pct?: number | null;
  holders_change_7d_pct?: number | null;
  /** [top traders who sold out, of how many]. */
  top_traders_exited?: [number, number] | null;
};

export type WalletTrade = {
  time: string;
  side: "buy" | "sell";
  mint: string;
  symbol: string | null;
  image: string | null;
  amount: number | null;
  usd: number | null;
  tx: string;
};

export type WalletPnl = {
  total_realized_pnl_usd: number | null;
  total_unrealized_pnl_usd: number | null;
  token_stats: { address: string; symbol: string | null; realized_pnl_usd: number | null; unrealized_pnl_usd: number | null; average_buy_price_usd: number | null }[];
};

export type Follow = {
  address: string;
  label: string | null;
  followed_at: string;
  realized_pnl_usd: number | null;
  unrealized_pnl_usd: number | null;
  last_trade_at: string | null;
};

export type TopTrader = { address: string; realized_pnl_usd: number | null; unrealized_pnl_usd: number | null; token_balance: number | null; label: string | null };

export type PerpStats = { price: string | null; index: number | null; funding_rate_pct: number | null; open_interest_usd: number | null; volume_24h_usd: number | null };
/** What the bot would reply to a command (/preview), or did reply after trading (/trade). */
export type TradePreview = {
  status: "ok" | "blocked" | "invalid" | "not_set_up";
  product: "spot" | "perp" | null;
  reply: string;
  coingecko?: CoinGeckoCheck | null;
};

export type TokenRange = "1D" | "1W" | "1M";
/** Token page data (CoinGecko + GeckoTerminal); every number may be null. */
export type TokenDetails = {
  mint: string;
  name: string | null;
  symbol: string | null;
  image: string | null;
  description: string | null;
  price_usd: number | null;
  /** Percent, e.g. -3.8. */
  change_24h: number | null;
  market_cap_usd: number | null;
  fdv_usd: number | null;
  liquidity_usd: number | null;
  volume_24h_usd: number | null;
  holders: number | null;
  top10_percent: number | null;
  /** GeckoTerminal trust score, 0–100. */
  gt_score: number | null;
  links: { website: string | null; twitter: string | null; telegram: string | null; discord: string | null };
  coingecko_url: string | null;
  geckoterminal_url: string | null;
  /** `t` is unix seconds. */
  chart: { t: number; price: number }[];
};

/** Jupiter quote for a token → token swap (UI units), as an unsigned base64 v0 tx for the user's wallet. */
export type SwapQuote = {
  from_mint: string;
  to_mint: string;
  in_amount: number;
  out_amount: number;
  /** Least received after 0.5% slippage. */
  min_out: number;
  to_decimals: number;
  transaction: string;
};

/** /tokens/search row (symbol match, CoinGecko meta). */
export type TokenMatch = {
  symbol: string;
  name: string | null;
  mint: string;
  image: string | null;
  liquidity_usd: number;
  price_usd: number | null;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type GetToken = () => Promise<string | null>;

/** A bot order waiting for its trigger (spot limit / market-cap buys, spot TP/SL sells, perp trailing stops). */
export type Order = {
  id: string;
  kind: "limit_buy" | "mcap_buy" | "take_profit" | "stop_loss" | "trailing_stop";
  symbol: string;
  asset: string;
  /** Perp trailing stops only. */
  venue: string | null;
  side: string | null;
  /** SOL for buys, token units for TP/SL/trailing. */
  amount: number | null;
  /** USD price (limit/TP/SL), USD market cap (mcap_buy) or trail percent (trailing_stop). */
  trigger: number;
  peak: number | null;
  /** On a waiting buy: the exits it sets once filled. */
  take_profit: number | null;
  stop_loss: number | null;
  status: string;
  expires_at: string | null;
  created_at: string;
};

export type DcaPlan = {
  id: string;
  symbol: string;
  mint: string;
  sol_per_buy: number;
  buys_total: number;
  buys_done: number;
  interval_secs: number;
  next_at: string | null;
  /** active, or running while a buy is in flight. */
  status: string;
  created_at: string;
};

export type Orders = { orders: Order[]; dca: DcaPlan[] };

type Wire<T, K extends keyof T> = Omit<T, K> & { [P in K]: string | number | null };
type OrderWire = Wire<Order, "amount" | "trigger" | "peak" | "take_profit" | "stop_loss">;
type DcaWire = Wire<DcaPlan, "sol_per_buy">;
/** Decimals arrive as JSON strings. */
const dec = (v: string | number | null) => (v === null || v === "" ? null : Number(v));

/** The id the bot's replies show: first 4 hex chars, uppercased (e.g. 3F2A). */
export const shortId = (id: string) => id.replace(/[^0-9a-f]/gi, "").slice(0, 4).toUpperCase();

export async function apiRequest<T>(getToken: GetToken, path: string, init?: RequestInit): Promise<T> {
  const token = await getToken();
  if (!token) throw new ApiError(401, "unauthorized", "not logged in");

  const res = await fetch(`${SERVER_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...init?.headers },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, body?.error?.code ?? "unknown", body?.error?.message ?? res.statusText);
  }
  return body as T;
}

export async function publicConfig(): Promise<PublicConfig> {
  const res = await fetch(`${SERVER_URL}/config/public`);
  if (!res.ok) throw new ApiError(res.status, "unknown", res.statusText);
  return res.json();
}

export const api = {
  holdings: (t: GetToken) => apiRequest<Holdings>(t, "/holdings"),
  activity: (t: GetToken, params?: { limit?: number; before?: string }) => {
    const query = new URLSearchParams();
    if (params?.limit) query.set("limit", String(params.limit));
    if (params?.before) query.set("before", params.before);
    return apiRequest<ActivityItem[]>(t, `/activity?${query}`);
  },
  portfolio: (t: GetToken, range: PortfolioRange) =>
    apiRequest<PortfolioPoint[]>(t, `/portfolio?range=${range}`),
  syncAccount: (t: GetToken) => apiRequest<Account>(t, "/account/sync", { method: "POST" }),
  getAccount: (t: GetToken) => apiRequest<Account>(t, "/account"),
  getTradingRules: (t: GetToken) => apiRequest<TradingRules>(t, "/account/trading-rules"),
  putTradingRules: (t: GetToken, rules: TradingRulesInput) =>
    apiRequest<TradingRules>(t, "/account/trading-rules", { method: "PUT", body: JSON.stringify(rules) }),
  setBotSigner: (t: GetToken, enabled: boolean) =>
    apiRequest<Account>(t, "/account/bot-signer", { method: "POST", body: JSON.stringify({ enabled }) }),
  perpAccounts: (t: GetToken) => apiRequest<PerpAccount[]>(t, "/perps/accounts"),
  perpSetup: (t: GetToken, venue: PerpVenue, depositUsdc?: string) =>
    apiRequest<PerpSetupStep>(t, `/perps/${venue}/setup`, {
      method: "POST",
      body: JSON.stringify({ deposit_usdc: depositUsdc ?? null }),
    }),
  registerPhoenix: (t: GetToken, transaction: string) =>
    apiRequest<PerpSetupStep>(t, "/perps/phoenix/register", { method: "POST", body: JSON.stringify({ transaction }) }),
  confirmPhoenix: (t: GetToken, signature: string) =>
    apiRequest<PerpSetupStep>(t, "/perps/phoenix/confirm", { method: "POST", body: JSON.stringify({ signature }) }),
  /** Unsigned tx moving USDC between the wallet and its venue margin account. */
  perpFunds: (t: GetToken, venue: PerpVenue, direction: "deposit" | "withdraw", usdc: string) =>
    apiRequest<{ transaction: string }>(t, `/perps/${venue}/${direction}`, {
      method: "POST",
      body: JSON.stringify({ usdc }),
    }),
  perpCandles: (t: GetToken, venue: PerpVenue, symbol: string, interval: CandleInterval, before?: number) =>
    apiRequest<Candle[]>(
      t,
      `/perps/${venue}/candles?symbol=${encodeURIComponent(symbol)}&interval=${interval}${before ? `&before=${before}` : ""}`,
    ),
  /** What the bot would do with `text` (a command, as tweeted after the @mention). Never trades. */
  preview: (t: GetToken, text: string) => apiRequest<TradePreview>(t, "/preview", { method: "POST", body: JSON.stringify({ text }) }),
  /** Runs `text` through the bot pipeline for real. One key per confirm click (409 on reuse). */
  trade: (t: GetToken, text: string, idempotencyKey: string) =>
    apiRequest<TradePreview>(t, "/trade", { method: "POST", body: JSON.stringify({ text }), headers: { "Idempotency-Key": idempotencyKey } }),
  tokenDetails: (t: GetToken, mint: string, range: TokenRange) =>
    apiRequest<TokenDetails>(t, `/tokens/${encodeURIComponent(mint)}/details?range=${range}`),
  /** Fresh quote + tx each call (the blockhash expires); 400s carry display-ready text. */
  /** `amount`: UI units of `fromMint`. */
  swap: (t: GetToken, fromMint: string, toMint: string, amount: string, signal?: AbortSignal) =>
    apiRequest<SwapQuote>(t, "/swap", { method: "POST", body: JSON.stringify({ from_mint: fromMint, to_mint: toMint, amount }), signal }),
  /** CoinGecko screen under the user's preset; 404 when CoinGecko doesn't know the token. */
  follows: (t: GetToken) => apiRequest<Follow[]>(t, "/follows"),
  /** Follow or relabel (idempotent). */
  follow: (t: GetToken, address: string, label?: string) =>
    apiRequest<unknown>(t, "/follows", { method: "POST", body: JSON.stringify(label === undefined ? { address } : { address, label }) }),
  unfollow: (t: GetToken, address: string) => apiRequest<unknown>(t, `/follows/${encodeURIComponent(address)}`, { method: "DELETE" }),
  topTraders: (t: GetToken, mint: string) => apiRequest<TopTrader[]>(t, `/tokens/${encodeURIComponent(mint)}/top-traders`),
  walletTrades: (t: GetToken, address: string) => apiRequest<WalletTrade[]>(t, `/wallets/${encodeURIComponent(address)}/trades`),
  orders: async (t: GetToken): Promise<Orders> => {
    const r = await apiRequest<{ orders: OrderWire[]; dca: DcaWire[] }>(t, "/orders");
    return {
      orders: r.orders.map((o) => ({ ...o, amount: dec(o.amount), trigger: dec(o.trigger) ?? 0, peak: dec(o.peak), take_profit: dec(o.take_profit), stop_loss: dec(o.stop_loss) })),
      dca: r.dca.map((d) => ({ ...d, sol_per_buy: dec(d.sol_per_buy) ?? 0 })),
    };
  },
  cancelOrder: (t: GetToken, id: string) => apiRequest<unknown>(t, `/orders/${encodeURIComponent(id)}`, { method: "DELETE" }),
  stopDca: (t: GetToken, id: string) => apiRequest<unknown>(t, `/dca/${encodeURIComponent(id)}`, { method: "DELETE" }),
  walletPnl: (t: GetToken, address: string) => apiRequest<WalletPnl>(t, `/wallets/${encodeURIComponent(address)}/pnl`),
  perpStats: (t: GetToken, venue: PerpVenue, symbol: string) =>
    apiRequest<PerpStats>(t, `/perps/${venue}/stats?symbol=${encodeURIComponent(symbol)}`),
  tokenSafety: (t: GetToken, mint: string) => apiRequest<CoinGeckoCheck>(t, `/tokens/${encodeURIComponent(mint)}/safety`),
  searchTokens: (t: GetToken, q: string, signal?: AbortSignal) =>
    apiRequest<TokenMatch[]>(t, `/tokens/search?q=${encodeURIComponent(q)}`, { signal }),
  listPosts: (t: GetToken, params?: { limit?: number; before?: string }) => {
    const query = new URLSearchParams();
    if (params?.limit) query.set("limit", String(params.limit));
    if (params?.before) query.set("before", params.before);
    return apiRequest<Post[]>(t, `/posts?${query}`);
  },
};
