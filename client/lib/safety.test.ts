import { expect, test } from "bun:test";

import { safetyRows } from "@/lib/safety";
import type { CoinGeckoCheck } from "@/lib/api";

const base: CoinGeckoCheck = {
  passed: true,
  reasons: [],
  liquidity_usd: 8_400_000,
  pool_age_days: 412,
  top10_percent: 40.3,
  gt_score: 72,
  honeypot: false,
  mint_authority: false,
  freeze_authority: false,
  coingecko_price_usd: 0.0000173,
  price_deviation_percent: 0.4,
};

test("all clear → every row passes, labels formatted", () => {
  const { rows, other } = safetyRows(base);
  expect(rows.map((r) => r.label)).toEqual([
    "Liquidity $8.4M",
    "Pool age 412 days",
    "Top 10 holders 40%",
    "GeckoTerminal score 72/100",
    "Not a honeypot",
    "No mint authority",
    "No freeze authority",
    "Price within 0.4% of CoinGecko",
  ]);
  expect(rows.every((r) => r.ok)).toBe(true);
  expect(other).toEqual([]);
});

test("server reasons fail their rows; unmatched reasons kept; null rows hidden", () => {
  const { rows, other } = safetyRows({
    ...base,
    passed: false,
    pool_age_days: 0.25,
    gt_score: null,
    honeypot: true,
    reasons: ["pool is only 6h old", "flagged as a honeypot: you may not be able to sell", "still on a launchpad bonding curve"],
  });
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  expect(by.age).toMatchObject({ label: "Pool age 6h", ok: false, reasons: ["pool is only 6h old"] });
  expect(by.honeypot).toMatchObject({ label: "Flagged as a honeypot", ok: false });
  expect(by.gt).toBeUndefined();
  expect(by.liquidity.ok).toBe(true);
  expect(other).toEqual(["still on a launchpad bonding curve"]);
});

test("price deviation failure flips the label", () => {
  const { rows } = safetyRows({ ...base, price_deviation_percent: -7.25, reasons: ["price is 7.3% off CoinGecko"] });
  expect(rows.find((r) => r.key === "price")).toMatchObject({ label: "Price 7.3% off CoinGecko", ok: false });
});

test("real server shape: no deviation field, null honeypot → rows hidden", () => {
  const rest: CoinGeckoCheck = { ...base, honeypot: null };
  delete rest.price_deviation_percent;
  const { rows } = safetyRows(rest);
  expect(rows.map((r) => r.key)).toEqual(["liquidity", "age", "top10", "gt", "mint", "freeze"]);
});
