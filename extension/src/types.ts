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
export type PerpMarket = { symbol: string; max_leverage: number | null; price: number | null; min_size: number | null; image?: string | null };
export type Holding = { mint: string; symbol: string; image: string | null; balance: number; decimals: number; price_usd: number; value_usd: number };
export type Holdings = {
  total_usd: number;
  /** null when Phoenix couldn't be read right now. */
  perps_collateral_usd: number | null;
  tokens: Holding[];
};
/** Spot pre-trade screen from CoinGecko/GeckoTerminal data; null for other products. Numbers may be null. */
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
  /** Not sent today (dry run has no route); row shows when present. */
  price_deviation_percent?: number | null;
  /** Smart-money signals (null when CoinGecko has no data). */
  largest_holder_pct?: number | null;
  holders_change_7d_pct?: number | null;
  /** [top traders who sold out, of how many]. */
  top_traders_exited?: [number, number] | null;
};
export type Preview = {
  status: "ok" | "blocked" | "invalid" | "not_set_up";
  product: "spot" | "perp" | null;
  reply: string;
  coingecko?: CoinGeckoCheck | null;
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
