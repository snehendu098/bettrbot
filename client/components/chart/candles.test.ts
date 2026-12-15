import { expect, test } from "bun:test";

import { centsFine } from "@/lib/format";

import { candleWins, gapFillers, intervalOf, noBar, sseMessages, tickBar, toBar } from "./candles";

const MIN = 60_000;
const bar = (time: number, o: number, h: number, l: number, c: number) => ({ time, open: o, high: h, low: l, close: c, volume: 5 });

test("server candles become ms bars; timeframe codes map to intervals", () => {
  expect(toBar({ time: 60, open: 1, high: 2, low: 0.5, close: 1.5, volume: 9 })).toEqual({ time: MIN, open: 1, high: 2, low: 0.5, close: 1.5, volume: 9 });
  expect(intervalOf("60")?.interval).toBe("1h");
  expect(intervalOf("D")?.interval).toBe("1d");
  expect(intervalOf("15")).toBeUndefined();
});

test("a tick moves the forming bar's close, high and low", () => {
  const b = bar(MIN, 10, 12, 9, 11);
  expect(tickBar(b, 13, MIN + 30_000, MIN)).toEqual(bar(MIN, 10, 13, 9, 13));
  expect(tickBar(b, 8, MIN + 30_000, MIN)).toEqual(bar(MIN, 10, 12, 8, 8));
});

test("a tick past the bar opens the next one at the previous close", () => {
  expect(tickBar(bar(MIN, 10, 12, 9, 11), 12, 2 * MIN + 1, MIN)).toEqual({ time: 2 * MIN, open: 11, high: 12, low: 11, close: 12, volume: 0 });
  expect(tickBar(undefined, 7, 2 * MIN + 1, MIN)).toEqual({ time: 2 * MIN, open: 7, high: 7, low: 7, close: 7, volume: 0 });
});

test("gapFillers adds one flat bar per skipped interval at the previous close", () => {
  const prev = bar(MIN, 10, 12, 9, 11);
  const flat = (time: number) => ({ time, open: 11, high: 11, low: 11, close: 11, volume: 0 });
  expect(gapFillers(prev, 4 * MIN, MIN)).toEqual([flat(2 * MIN), flat(3 * MIN)]);
  expect(gapFillers(prev, 2 * MIN, MIN)).toEqual([]);
  expect(gapFillers(undefined, 4 * MIN, MIN)).toEqual([]);
});

test("venue candles win unless they are for an older bar", () => {
  const forming = bar(2 * MIN, 1, 1, 1, 1);
  expect(candleWins(forming, bar(2 * MIN, 2, 2, 2, 2))).toBe(true);
  expect(candleWins(forming, bar(MIN, 2, 2, 2, 2))).toBe(false);
  expect(candleWins(undefined, bar(MIN, 2, 2, 2, 2))).toBe(true);
});

test("sseMessages keeps partial messages and skips keep-alives", () => {
  const { data, rest } = sseMessages('data: {"a":1}\n\n: keep-alive\n\ndata: {"b"');
  expect(data).toEqual(['{"a":1}']);
  expect(rest).toBe('data: {"b"');
});

test("No price is 1 − Yes, high and low swapped; cents keep sub-cent precision", () => {
  const no = noBar({ time: 1, open: 0.3, high: 0.4, low: 0.25, close: 0.35, volume: 2 });
  expect([no.open, no.high, no.low, no.close].map((v) => Number(v.toFixed(6)))).toEqual([0.7, 0.75, 0.6, 0.65]);
  expect(no.high).toBeGreaterThanOrEqual(no.low);
  expect(centsFine(0.0075)).toBe("0.75¢");
  expect(centsFine(0.455)).toBe("45.5¢");
  expect(centsFine(0.5)).toBe("50¢");
});
