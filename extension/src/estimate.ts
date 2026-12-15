// Local "≈" estimates for the amount dropdown and the preview card. Rough by design; the server's
// preview reply is authoritative.
import type { Market, PerpMarket, Token } from "./types";

/** Anything with a price: a search result, or a holding priced against SOL. */
export type Priced = Pick<Token, "symbol" | "price_usd" | "price_sol">;

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** Token or coin quantity: 1.2M, 4,321.5, 0.421. */
export function qty(n: number): string {
  if (n >= 10_000) return compact.format(n);
  if (n >= 1) return n.toLocaleString("en", { maximumFractionDigits: 2 });
  return n.toLocaleString("en", { maximumSignificantDigits: 3 });
}

/** Dollars: $5.80, $118, $12.35K, $0.0123. */
export function usd(n: number): string {
  if (n >= 10_000) return `$${compact.format(n)}`;
  if (n >= 100) return `$${Math.round(n).toLocaleString("en")}`;
  if (n >= 1) return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
  if (n >= 0.01) return `$${n.toPrecision(3)}`;
  return `$${n.toPrecision(3).replace(/(\.\d*?)0+$/, "$1")}`; // tiny prices: $0.0000018, not $0.00000180
}

export const cents = (p: number) => `${Math.round(p * 100)}¢`;

/** Text to insert for an amount: floored (never more than held) to `decimals`, no trailing zeros. */
export function amountText(n: number, decimals = 6): string {
  const d = Math.min(decimals, 9);
  const floored = Math.floor(n * 10 ** d) / 10 ** d;
  return floored.toFixed(d).replace(/\.?0+$/, "");
}

/** Spot buy: "≈ 1.2M BONK · $5.80" for `sol` spent. */
export function buyEstimate(sol: number, token: Priced | null): string | null {
  if (!token?.price_sol) return null;
  const out = sol / token.price_sol;
  return `≈ ${qty(out)} ${token.symbol}${token.price_usd ? ` · ${usd(out * token.price_usd)}` : ""}`;
}

/** Spot sell: "≈ 0.07 SOL · $5.80" for `amount` tokens. */
export function sellEstimate(amount: number, token: Priced | null): string | null {
  if (!token?.price_sol) return null;
  return `≈ ${qty(amount * token.price_sol)} SOL${token.price_usd ? ` · ${usd(amount * token.price_usd)}` : ""}`;
}

export type PerpEstimate = { position: number; size: number | null; liq: number | null; tooSmall: boolean };

/** Perp: notional, size in coins, rough liquidation (long price·(1−1/lev), short price·(1+1/lev)). */
export function perpEstimate(margin: number, lev: number, side: "l" | "s", market: PerpMarket | null): PerpEstimate {
  const position = margin * lev;
  const price = market?.price ?? null;
  if (!price) return { position, size: null, liq: null, tooSmall: false };
  const size = position / price;
  return {
    position,
    size,
    liq: side === "l" ? price * (1 - 1 / lev) : price * (1 + 1 / lev),
    tooSmall: market?.min_size != null && size < market.min_size,
  };
}

/** "$60 position · ≈ 0.429 SOL · liq ≈ $93.33" */
export function perpLine(e: PerpEstimate, coin: string): string {
  const parts = [`${usd(e.position)} position`];
  if (e.size !== null) parts.push(`≈ ${qty(e.size)} ${coin}`);
  if (e.liq !== null) parts.push(`liq ≈ ${usd(e.liq)}`);
  return parts.join(" · ");
}

export const PREDICT_MIN_USD = 5;

/** Prediction: "→ 166 shares @ 6¢ · pays $166 if Yes" (each share pays $1). */
export function stakeEstimate(amount: number, side: "y" | "n", market: Market | null): string | null {
  const price = market ? (side === "y" ? market.yes_price : market.no_price) : null;
  if (!price || price <= 0 || price >= 1) return null;
  const shares = Math.floor(amount / price);
  return `→ ${qty(shares)} shares @ ${cents(price)} · pays ${usd(shares)} if ${side === "y" ? "Yes" : "No"}`;
}

/** "Resolves Dec 31, 2026", or "Resolves in 16d" / "in 5h" when close. */
export function resolvesLabel(closesAt: string, now = Date.now()): string {
  const ms = new Date(closesAt).getTime() - now;
  if (!Number.isFinite(ms)) return "";
  const days = ms / 86_400_000;
  if (days < 1) return `Resolves in ${Math.max(1, Math.round(ms / 3_600_000))}h`;
  if (days < 30) return `Resolves in ${Math.round(days)}d`;
  return `Resolves ${new Date(closesAt).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}`;
}
