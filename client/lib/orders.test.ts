import { expect, test } from "bun:test";

import { shortId } from "./api";
import { until } from "./format";
import { orderRows } from "./orders";

const now = Date.parse("2026-12-15T12:00:00Z");
const base = { asset: "x", status: "active", venue: null, side: null, peak: null, take_profit: null, stop_loss: null, expires_at: null, created_at: "2026-12-15T11:00:00Z" };

test("short id matches the bot's replies", () => {
  expect(shortId("3f2a9c1e-0000-4000-8000-000000000000")).toBe("3F2A");
  expect(shortId("3f-2a9c")).toBe("3F2A");
});

test("until", () => {
  expect(until("2026-12-15T12:23:00Z", now)).toBe("in 23m");
  expect(until("2026-12-15T17:00:00Z", now)).toBe("in 5h");
  expect(until("2026-12-18T12:00:00Z", now)).toBe("in 3d");
  expect(until("2026-12-15T11:00:00Z", now)).toBe("now");
});

test("order rows: amount units and trigger direction by kind", () => {
  const rows = orderRows({
    dca: [{ id: "d1", symbol: "BONK", mint: "m", sol_per_buy: 0.25, buys_total: 4, buys_done: 1, interval_secs: 3600, next_at: null, status: "running", created_at: "" }],
    orders: [
      { ...base, id: "a", kind: "limit_buy", symbol: "BONK", amount: 0.1, trigger: 0.00002, take_profit: 0.00004, stop_loss: 0.00001 },
      { ...base, id: "b", kind: "mcap_buy", symbol: "BONK", amount: 0.1, trigger: 1_000_000 },
      { ...base, id: "c", kind: "take_profit", symbol: "BONK", amount: 5_000_000, trigger: 0.00004 },
      { ...base, id: "d", kind: "stop_loss", symbol: "SOL", amount: null, trigger: 120 },
      { ...base, id: "e", kind: "trailing_stop", symbol: "SOL", venue: "phoenix", side: "long", amount: 0.5, trigger: 3, peak: 150 },
    ],
  });
  expect(rows.map((r) => [r.title, r.amount, r.trigger])).toEqual([
    ["DCA BONK", "0.25 SOL × 4", "every 1h"],
    ["Limit buy BONK", "0.1 SOL", "price ≤ $0.00002"],
    ["Market-cap buy BONK", "0.1 SOL", "mcap ≥ $1M"],
    ["Take profit BONK", "5M BONK", "price ≥ $0.00004"],
    ["Stop loss SOL", "—", "price ≤ $120"],
    ["Trailing stop SOL", "0.5 SOL", "3% trail · peak $150"],
  ]);
  expect(rows[0]).toMatchObject({ dca: true, detail: "1 of 4 buys done", when: "buying now", busy: true });
  expect(rows[1].then).toBe("then TP $0.00004 / SL $0.00001");
  expect(rows[2].then).toBeNull();
  expect(rows[5].detail).toBe("Phoenix · long");
});
