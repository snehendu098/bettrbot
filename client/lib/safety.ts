// Turns the server's CoinGecko safety check into display rows. Numeric rows pass or fail by the
// server's reasons (it owns the thresholds); flag rows by their own boolean.
import type { CoinGeckoCheck } from "@/lib/api";

// Copy of extension/src/safety.ts (separate packages); keep the two in step.
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });

/** `info`: shown without a pass/fail verdict (the server sets no threshold for it). */
export type SafetyRow = { key: string; label: string; ok: boolean; reasons: string[]; gt?: boolean; info?: boolean };

// Which reason belongs to which row (reason texts from server/src/services/spot).
const MATCH: Record<string, RegExp> = {
  liquidity: /liquidity/i,
  age: /pool is only|hours? old|\bold\b/i,
  top10: /top 10/i,
  gt: /geckoterminal score/i,
  honeypot: /honeypot/i,
  mint: /mint more|mint authority/i,
  freeze: /freeze/i,
  price: /price/i,
  largest: /one wallet holds/i,
  holders7d: /holders down/i,
};

const age = (days: number) => (days < 1 ? `${Math.max(1, Math.round(days * 24))}h` : `${Math.floor(days)} day${Math.floor(days) === 1 ? "" : "s"}`);

export function safetyRows(c: CoinGeckoCheck): { rows: SafetyRow[]; other: string[] } {
  const used = new Set<string>();
  const reasonsFor = (key: string) => {
    const hits = c.reasons.filter((r) => MATCH[key].test(r));
    hits.forEach((r) => used.add(r));
    return hits;
  };
  const rows: SafetyRow[] = [];
  const numeric = (key: string, value: number | null | undefined, label: (v: number) => string, gt = false) => {
    if (value == null) return;
    const reasons = reasonsFor(key);
    rows.push({ key, label: label(value), ok: reasons.length === 0, reasons, gt });
  };
  const flag = (key: string, value: boolean | null, good: string, bad: string) => {
    if (value === null) return;
    const reasons = reasonsFor(key);
    rows.push({ key, label: value ? bad : good, ok: !value && reasons.length === 0, reasons });
  };

  numeric("liquidity", c.liquidity_usd, (v) => `Liquidity ${usd(v)}`);
  numeric("age", c.pool_age_days, (v) => `Pool age ${age(v)}`);
  numeric("top10", c.top10_percent, (v) => `Top 10 holders ${v.toFixed(0)}%`);
  numeric("gt", c.gt_score, (v) => `GeckoTerminal score ${Math.round(v)}/100`, true);
  flag("honeypot", c.honeypot, "Not a honeypot", "Flagged as a honeypot");
  flag("mint", c.mint_authority, "No mint authority", "Mint authority enabled");
  flag("freeze", c.freeze_authority, "No freeze authority", "Freeze authority enabled");
  numeric("price", c.price_deviation_percent, (v) => `Price within ${Math.abs(v).toFixed(1)}% of CoinGecko`);
  const price = rows.find((r) => r.key === "price");
  if (price && !price.ok) price.label = `Price ${Math.abs(c.price_deviation_percent!).toFixed(1)}% off CoinGecko`;

  numeric("largest", c.largest_holder_pct, (v) => `Largest holder ${v.toFixed(1)}%`);
  numeric("holders7d", c.holders_change_7d_pct, (v) => `Holders 7d ${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(0)}%`);
  if (c.top_traders_exited) {
    const [exited, of] = c.top_traders_exited;
    rows.push({ key: "traders", label: `Top traders sold out ${exited}/${of}`, ok: true, reasons: [], info: true });
  }

  return { rows, other: c.reasons.filter((r) => !used.has(r)) };
}
