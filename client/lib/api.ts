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

export type Post = {
  id: string;
  tweet_id: string;
  text: string;
  tweeted_at: string | null;
  status: PostStatus;
  error: string | null;
  created_at: string;
};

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

export const api = {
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
