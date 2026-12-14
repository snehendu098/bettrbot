export type Market = {
  code: string;
  title: string;
  event_title: string;
  yes_price: number;
  no_price: number;
  closes_at: string;
};

export type SearchResponse =
  | { ok: true; markets: Market[] }
  | { ok: false; error: "disconnected" | "unauthorized" | "network" };

export type Status = { connected: boolean; needsReconnect: boolean };

/** Messages from our own content script / popup to the background worker. */
export type Msg = { type: "search"; q: string } | { type: "status" } | { type: "disconnect" } | { type: "connect" };
