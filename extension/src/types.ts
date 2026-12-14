export type Market = { code: string; title: string; event_title: string; yes_price: number; no_price: number; closes_at: string };
export type Token = {
  symbol: string;
  name: string | null;
  mint: string;
  image: string | null;
  liquidity_usd: number;
  price_usd: number | null;
  price_sol: number | null;
};
/** Phoenix market; `min_size` is the smallest order in coins. */
export type PerpMarket = { symbol: string; max_leverage: number | null; price: number | null; min_size: number | null };
export type Holding = { mint: string; symbol: string; balance: number; decimals: number; price_usd: number };
export type Holdings = { tokens: Holding[] };
export type Preview = {
  status: "ok" | "blocked" | "invalid" | "not_set_up";
  product: "spot" | "perp" | "prediction" | null;
  reply: string;
};
export type CopyItem = { reply_tweet_id: string; command: string; product: string };

export type ApiError = "disconnected" | "unauthorized" | "network" | "aborted";
export type ApiResponse<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export type Status = { connected: boolean; needsReconnect: boolean };
export type XTheme = "light" | "dim" | "dark";

/** Messages from our own content script / popup to the background worker. */
export type Msg =
  | { type: "api"; path: string; method?: "GET" | "POST"; body?: unknown; key?: string }
  | { type: "status" }
  | { type: "disconnect" }
  | { type: "connect" }
  | { type: "open"; url: string };
