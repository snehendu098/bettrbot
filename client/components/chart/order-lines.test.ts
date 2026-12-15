import { expect, test } from "bun:test";

import type { OpenOrder, PerpPosition } from "@/lib/api";

import { orderLines, restingLimits, tpsl } from "./order-lines";

const C = { entry: "e", liq: "l", tp: "t", sl: "s", limit: "o" };
const fmt = (n: number) => n.toFixed(2);
const position = (extra: Partial<PerpPosition> = {}): PerpPosition => ({
  symbol: "SOL", side: "long", size: 8, entry: 199.9, mark: 201, uPnl: 8.8, margin: 160, ...extra,
});
const order = (extra: Partial<OpenOrder> = {}): OpenOrder => ({
  symbol: "SOL", side: "buy", price: 195, size: 2, status: "open", orderType: "limit", venueOrderId: "o1", ...extra,
});

test("position with liq, TP/SL triggers and a resting limit", () => {
  const tp = order({ side: "sell", price: undefined, orderType: "take_profit_market", triggerPrice: 220, venueOrderId: "tp" });
  const sl = order({ side: "sell", price: 180, orderType: "stop_limit", triggerPrice: 181, venueOrderId: "sl" });
  const lines = orderLines(position({ liqPx: 150.5 }), [tp, sl, order()], C, fmt);
  expect(lines.map((l) => [l.label, l.price, l.color])).toEqual([
    ["Entry 199.90", 199.9, "e"],
    ["Liq 150.50", 150.5, "l"],
    ["TP 220.00", 220, "t"],
    ["SL 181.00", 181, "s"],
    ["Buy 2 @ 195.00", 195, "o"],
  ]);
});

test("the position's own TP/SL win over trigger rows", () => {
  const sl = order({ side: "sell", price: undefined, orderType: "stop_market", triggerPrice: 185 });
  expect(tpsl(position({ takeProfit: 230 }), [sl])).toEqual({ tp: 230, sl: 185 });
  expect(tpsl(position({ stopLoss: 190 }), [sl])).toEqual({ sl: 190 });
});

test("triggers on the opening side aren't the position's TP/SL", () => {
  const wrongSide = order({ side: "buy", price: undefined, orderType: "stop_market", triggerPrice: 185 });
  expect(tpsl(position(), [wrongSide])).toEqual({});
  expect(tpsl(position({ side: "short" }), [wrongSide])).toEqual({ sl: 185 });
});

test("no position: only resting limits; triggers aren't limits", () => {
  const trigger = order({ orderType: "stop_market", price: undefined, triggerPrice: 1 });
  expect(restingLimits([trigger, order()]).map((o) => o.venueOrderId)).toEqual(["o1"]);
  expect(orderLines(undefined, [order({ side: "sell", price: 210, size: 1.5 })], C, fmt).map((l) => l.label)).toEqual(["Sell 1.5 @ 210.00"]);
});
