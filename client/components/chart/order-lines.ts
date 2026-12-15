// A perp position and its open orders → horizontal chart lines (ported from desk's orderLines).
// Lines are read-only here: changes go through the order form, not by dragging.
import type { OpenOrder, PerpPosition } from "@/lib/api";

export type ChartLine = { id: string; price: number; color: string; label: string; dashed?: boolean };
export type LineColors = { entry: string; liq: string; tp: string; sl: string; limit: string };

export type TpslLeg = "tp" | "sl";
/** Trigger rows: take_profit_market / _limit, stop_market / _limit. */
export const legOf = (o: OpenOrder): TpslLeg | null =>
  o.orderType.startsWith("take_profit") ? "tp" : o.orderType.startsWith("stop") ? "sl" : null;
const closingSide = (p: PerpPosition) => (p.side === "long" ? "sell" : "buy");

/** Resting limit orders (not TP/SL triggers). */
export const restingLimits = (orders: OpenOrder[]) => orders.filter((o) => !legOf(o) && o.price !== undefined);

/** Current TP/SL on a position: its own fields first, else its trigger orders. */
export function tpsl(p: PerpPosition | undefined, orders: OpenOrder[]): Partial<Record<TpslLeg, number>> {
  const out: Partial<Record<TpslLeg, number>> = {};
  if (!p) return out;
  if (p.takeProfit !== undefined) out.tp = p.takeProfit;
  if (p.stopLoss !== undefined) out.sl = p.stopLoss;
  for (const o of orders) {
    const leg = legOf(o);
    const price = o.triggerPrice ?? o.price;
    if (leg && o.side === closingSide(p) && price !== undefined && out[leg] === undefined) out[leg] = price;
  }
  return out;
}

export function orderLines(p: PerpPosition | undefined, orders: OpenOrder[], c: LineColors, price: (n: number) => string): ChartLine[] {
  const lines: ChartLine[] = [];
  if (p) {
    lines.push({ id: "entry", price: p.entry, color: c.entry, label: `Entry ${price(p.entry)}` });
    if (p.liqPx && p.liqPx > 0) lines.push({ id: "liq", price: p.liqPx, color: c.liq, label: `Liq ${price(p.liqPx)}` });
    const legs = tpsl(p, orders);
    if (legs.tp !== undefined) lines.push({ id: "tp", price: legs.tp, color: c.tp, label: `TP ${price(legs.tp)}`, dashed: true });
    if (legs.sl !== undefined) lines.push({ id: "sl", price: legs.sl, color: c.sl, label: `SL ${price(legs.sl)}`, dashed: true });
  }
  for (const o of restingLimits(orders)) {
    lines.push({
      id: `order:${o.venueOrderId}`,
      price: o.price!,
      color: c.limit,
      label: `${o.side === "buy" ? "Buy" : "Sell"} ${o.size} @ ${price(o.price!)}`,
      dashed: true,
    });
  }
  return lines;
}
