// Vela DataProvider over a CandleSource (ported from desk's provider, desk's WS swapped for our SSE).
import type { DataProvider, OHLCV } from "@luxalgo/vela";

import type { Candle, CandleInterval } from "@/lib/api";

import { candleWins, gapFillers, intervalOf, type StreamEvent, tickBar, toBar } from "./candles";

/** Where a chart's bars come from. `stream` resolves or throws when the connection ends. */
export type CandleSource = {
  /** Vela ticker: letters, digits and "-" only (no ":"). */
  key: string;
  /** Price axis step (e.g. 0.01); undefined lets the chart pick from the zoom. */
  tick?: number;
  history: (interval: CandleInterval, before?: number) => Promise<Candle[]>;
  /** Intervals this market offers (picker order follows INTERVALS); default all. */
  intervals?: CandleInterval[];
  /** Interval shown first; default 5m. */
  initial?: CandleInterval;
  /** Price label on the axis, legend and crosshair (e.g. cents); default the chart's own. */
  format?: (price: number) => string;
  stream?: (interval: CandleInterval, onEvent: (e: StreamEvent) => void, signal: AbortSignal) => Promise<void>;
};

const BACKOFF_MS = [1000, 2000, 5000, 10_000, 30_000];
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

/**
 * One provider per chart. `reload` refetches history (after a dropped stream: bars may have been
 * missed) and resubscribes, so each open chart holds at most one stream.
 */
export function candleProvider(source: CandleSource, hooks: { onMark?: (price: number) => void; reload: () => void }): DataProvider {
  const lastBars = new Map<string, OHLCV>();
  let failures = 0;

  return {
    async getSymbolInfo(ticker: string) {
      return { ticker, timezone: "Etc/UTC", session: "24x7", mintick: source.tick };
    },

    async getBars(_ticker, timeframe, range) {
      const tf = intervalOf(timeframe);
      if (!tf) return [];
      // Older pages: `before` = oldest bar we have. Sources without paging return their newest
      // bars again, so keep only what the chart asked for.
      const older = range.to !== undefined && range.to < Date.now() - tf.s * 1000;
      const candles = await source.history(tf.interval, older ? Math.floor(range.to! / 1000) : undefined).catch(() => []);
      const bars = candles.map(toBar).filter((b) => !older || b.time < range.to!);
      const newest = bars.at(-1);
      if (!older && newest && candleWins(lastBars.get(timeframe), newest)) lastBars.set(timeframe, newest);
      return range.limit ? bars.slice(-range.limit) : bars;
    },

    subscribe(_ticker: string, timeframe: string, onBar: (bar: OHLCV) => void) {
      const tf = intervalOf(timeframe);
      const stream = source.stream;
      if (!tf || !stream) return () => {};
      const barMs = tf.s * 1000;
      const emit = (bar: OHLCV) => {
        gapFillers(lastBars.get(timeframe), bar.time, barMs).forEach(onBar);
        lastBars.set(timeframe, bar);
        onBar(bar);
      };
      const onEvent = (e: StreamEvent) => {
        failures = 0;
        if (e.type === "mark") {
          hooks.onMark?.(e.price);
          emit(tickBar(lastBars.get(timeframe), e.price, Date.now(), barMs));
        } else if (e.interval === tf.interval) {
          const bar = toBar(e.candle);
          if (candleWins(lastBars.get(timeframe), bar)) emit(bar);
        }
      };
      const abort = new AbortController();
      void (async () => {
        await stream(tf.interval, onEvent, abort.signal).catch(() => {});
        if (abort.signal.aborted) return;
        await sleep(BACKOFF_MS[Math.min(failures++, BACKOFF_MS.length - 1)], abort.signal);
        if (!abort.signal.aborted) hooks.reload();
      })();
      return () => abort.abort();
    },
  };
}
