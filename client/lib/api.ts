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

export type OrderKind = "swap" | "perp" | "prediction";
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
};

export type Holdings = {
  /** Tokens + whichever venue totals loaded. */
  total_usd: number;
  /** null when the venue couldn't be read right now (never a guess). */
  perps_collateral_usd: number | null;
  predictions_usd: number | null;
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

export type MarketMatch = {
  code: string;
  title: string;
  event_title: string;
  yes_price: number;
  no_price: number;
  closes_at: string;
};

export type PredictPosition = {
  code: string | null;
  title: string | null;
  market_id: string;
  outcome: "yes" | "no";
  contracts: number;
  avg_price: number;
  mark_price: number;
  value_usd: number;
  pnl_usd: number;
  claimable: boolean;
  market_status: string | null;
};

export type PerpPosition = {
  symbol: string;
  side: "long" | "short";
  size: number;
  entry: number;
  mark: number;
  uPnl: number;
  margin: number;
  liqPx?: number;
};

export type PerpAccount = {
  venue: PerpVenue;
  status: "pending" | "active";
  delegate: string;
  equity_usd: number | null;
  available_usd: number | null;
  positions: PerpPosition[];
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
  searchMarkets: (t: GetToken, q: string) =>
    apiRequest<MarketMatch[]>(t, `/predict/search?q=${encodeURIComponent(q)}`),
  predictPositions: (t: GetToken) => apiRequest<PredictPosition[]>(t, "/predict/positions"),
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
  listPosts: (t: GetToken, params?: { limit?: number; before?: string }) => {
    const query = new URLSearchParams();
    if (params?.limit) query.set("limit", String(params.limit));
    if (params?.before) query.set("before", params.before);
    return apiRequest<Post[]>(t, `/posts?${query}`);
  },
};
