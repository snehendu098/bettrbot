import { expect, test } from "bun:test";

import { amountText, buyEstimate, perpEstimate, perpLine, qty, resolvesLabel, sellEstimate, stakeEstimate, usd } from "./estimate";

const bonk = { symbol: "BONK", name: "Bonk", mint: "m", image: null, liquidity_usd: 1, price_usd: 0.0000058, price_sol: 0.0000000833 };

test("formatting", () => {
  expect(qty(1_200_000)).toBe("1.2M");
  expect(qty(4321.5)).toBe("4,321.5");
  expect(qty(0.42131)).toBe("0.421");
  expect(usd(5.8)).toBe("$5.80");
  expect(usd(20)).toBe("$20");
  expect(usd(118.4)).toBe("$118");
  expect(usd(12_345)).toBe("$12.3K");
  expect(amountText(1234.56789, 2)).toBe("1234.56"); // floors, never rounds up past the balance
  expect(amountText(5, 6)).toBe("5");
});

test("spot estimates", () => {
  expect(buyEstimate(0.1, bonk)).toBe("≈ 1.2M BONK · $6.96");
  expect(sellEstimate(1_000_000, bonk)).toBe("≈ 0.0833 SOL · $5.80");
  expect(buyEstimate(0.1, { ...bonk, price_sol: null })).toBeNull();
});

test("perp estimate: notional, size, liquidation, minimum", () => {
  const sol = { symbol: "SOL", max_leverage: 20, price: 140, min_size: 0.1 };
  const long = perpEstimate(20, 3, "l", sol);
  expect(long.position).toBe(60);
  expect(long.size).toBeCloseTo(0.4286, 3);
  expect(long.liq).toBeCloseTo(93.33, 1);
  expect(perpEstimate(20, 3, "s", sol).liq).toBeCloseTo(186.67, 1);
  expect(perpLine(long, "SOL")).toBe("$60 position · ≈ 0.429 SOL · liq ≈ $93.33");
  expect(perpEstimate(1, 2, "l", sol).tooSmall).toBe(true);
  expect(perpEstimate(20, 3, "l", null)).toEqual({ position: 60, size: null, liq: null, tooSmall: false });
});

test("prediction estimate and resolve label", () => {
  const m = { code: "EFK0", title: "↑ 60,000", event_title: "BTC", yes_price: 0.06, no_price: 0.95, closes_at: "2026-12-31T00:00:00Z" };
  expect(stakeEstimate(10, "y", m)).toBe("→ 166 shares @ 6¢ · pays $166 if Yes");
  expect(stakeEstimate(10, "n", { ...m, no_price: 1 })).toBeNull();
  const now = Date.parse("2026-12-15T00:00:00Z");
  expect(resolvesLabel("2026-12-31T00:00:00Z", now)).toBe("Resolves in 16d");
  expect(resolvesLabel("2026-12-15T05:00:00Z", now)).toBe("Resolves in 5h");
  expect(resolvesLabel("2027-06-30T00:00:00Z", now)).toBe("Resolves Jun 30, 2027");
});
