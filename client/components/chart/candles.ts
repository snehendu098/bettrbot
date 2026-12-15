// Pure bar math for the candle chart (ported from desk's chart provider). Vela speaks epoch ms
// and its timeframe codes; the server speaks unix seconds and intervals.
import type { OHLCV } from "@luxalgo/vela";

import type { Candle, CandleInterval } from "@/lib/api";

/** Chart intervals, in picker order: Vela timeframe code → server interval + bar length. */
export const INTERVALS = [
  { label: "1m", timeframe: "1", interval: "1m", s: 60 },
  { label: "5m", timeframe: "5", interval: "5m", s: 300 },
  { label: "1h", timeframe: "60", interval: "1h", s: 3600 },
  { label: "1D", timeframe: "D", interval: "1d", s: 86_400 },
] as const satisfies readonly { label: string; timeframe: string; interval: CandleInterval; s: number }[];
export type Timeframe = (typeof INTERVALS)[number]["timeframe"];

export const intervalOf = (timeframe: string) => INTERVALS.find((i) => i.timeframe === timeframe);

/** A No-outcome bar from a Yes-price bar: 1 − price, so high and low swap. */
export const noBar = (c: Candle): Candle => ({ ...c, open: 1 - c.open, high: 1 - c.low, low: 1 - c.high, close: 1 - c.close });

export const toBar = (c: Candle): OHLCV => ({ time: c.time * 1000, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume });

/**
 * Forming bar after a mark price tick at `nowMs`. Venues send candles only on trades, so the mark
 * keeps the last bar moving between them.
 */
export function tickBar(bar: OHLCV | undefined, price: number, nowMs: number, barMs: number): OHLCV {
  const time = Math.floor(nowMs / barMs) * barMs;
  if (bar && bar.time === time) return { ...bar, close: price, high: Math.max(bar.high, price), low: Math.min(bar.low, price) };
  const open = bar && bar.time < time ? bar.close : price;
  return { time, open, high: Math.max(open, price), low: Math.min(open, price), close: price, volume: 0 };
}

/** Cap on filler bars per update, so a long sleep can't flood the chart. */
const MAX_FILLERS = 1000;

/** Flat bars (O=H=L=C=prev close, vol 0) for every interval skipped between `prev` and a bar at `time`. */
export function gapFillers(prev: OHLCV | undefined, time: number, barMs: number): OHLCV[] {
  if (!prev) return [];
  const fillers: OHLCV[] = [];
  const c = prev.close;
  for (let t = prev.time + barMs; t < time && fillers.length < MAX_FILLERS; t += barMs) {
    fillers.push({ time: t, open: c, high: c, low: c, close: c, volume: 0 });
  }
  return fillers;
}

/** A venue candle replaces the forming bar unless it is for an older bar (a late final update). */
export const candleWins = (bar: OHLCV | undefined, candle: OHLCV) => !bar || candle.time >= bar.time;

/** One `/perps/{venue}/stream` message. */
export type StreamEvent = { type: "candle"; symbol: string; interval: string; candle: Candle } | { type: "mark"; symbol: string; price: number };

/** Splits buffered SSE text into complete messages' JSON payloads; returns the unfinished rest. */
export function sseMessages(buffer: string): { data: string[]; rest: string } {
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  const data = parts
    .map((m) =>
      m
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .join(""),
    )
    .filter(Boolean);
  return { data, rest };
}
