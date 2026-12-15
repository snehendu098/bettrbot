// Candle sources: Phoenix perps (history + live SSE) and GeckoTerminal pools (history only).
import { api, type GetToken, type PerpVenue } from "@/lib/api";
import { SERVER_URL } from "@/lib/config";

import { sseMessages, type StreamEvent } from "./candles";
import type { CandleSource } from "./provider";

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

export function poolSource(getToken: GetToken, pool: string): CandleSource {
  return {
    key: `pool-${pool.replace(/[^A-Za-z0-9]/g, "")}`,
    history: (interval) => api.poolCandles(getToken, pool, interval),
  };
}
