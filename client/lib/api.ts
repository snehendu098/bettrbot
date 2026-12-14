import { SERVER_URL } from "@/lib/config";

export type Account = {
  x_username: string;
  wallet_address: string | null;
  bot_signer_enabled: boolean;
};

export type TradingRules = {
  enabled: boolean;
  max_sol_per_trade: string;
  max_sol_per_day: string;
  allowed_mints: string[];
  privy_policy_id: string | null;
  bot_signer_id: string | null;
};

export type TradingRulesInput = Pick<
  TradingRules,
  "enabled" | "max_sol_per_trade" | "max_sol_per_day" | "allowed_mints"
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
  listPosts: (t: GetToken, params?: { limit?: number; before?: string }) => {
    const query = new URLSearchParams();
    if (params?.limit) query.set("limit", String(params.limit));
    if (params?.before) query.set("before", params.before);
    return apiRequest<Post[]>(t, `/posts?${query}`);
  },
};
