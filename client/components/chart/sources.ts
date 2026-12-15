// Candle source for Phoenix perps: history + live SSE.
import { api, type GetToken, type PerpVenue } from "@/lib/api";
import { SERVER_URL } from "@/lib/config";

import { centsFine } from "@/lib/format";

import { noBar, sseMessages, type StreamEvent } from "./candles";
import type { CandleSource } from "./provider";

/** Prediction market: history only; a No position charts the No price (1 − Yes). */
export function predictSource(getToken: GetToken, marketId: string, outcome: "yes" | "no"): CandleSource {
  return {
    key: `${marketId}-${outcome}`,
    intervals: ["5m", "1h", "1d"],
    initial: "1h",
    format: centsFine,
    history: async (interval, before) => {
      // No paging: the server sends its whole window; Vela asks for older pages with `before`.
      if (before) return [];
      const bars = await api.predictCandles(getToken, marketId, interval);
      return outcome === "no" ? bars.map(noBar) : bars;
    },
  };
}

export function perpSource(getToken: GetToken, venue: PerpVenue, symbol: string): CandleSource {
  return {
    key: `${venue}-${symbol}`,
    tick: 0.01,
    history: (interval, before) => api.perpCandles(getToken, venue, symbol, interval, before),
    // SSE over fetch (EventSource can't send the auth header), like hooks/use-live.ts.
    async stream(interval, onEvent, signal) {
      const token = await getToken();
      if (!token) throw new Error("not logged in");
      const res = await fetch(`${SERVER_URL}/perps/${venue}/stream?symbol=${encodeURIComponent(symbol)}&interval=${interval}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      });
      if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        const { data, rest } = sseMessages(buffer + decoder.decode(value, { stream: true }));
        buffer = rest;
        for (const d of data) {
          try {
            onEvent(JSON.parse(d) as StreamEvent);
          } catch {
            // ignore malformed messages
          }
        }
      }
    },
  };
}
