// Rows for the Orders tab: waiting bot orders and DCA plans in one shape.
import type { DcaPlan, Order, Orders } from "@/lib/api";
import { until } from "@/lib/format";

const KIND: Record<Order["kind"], string> = {
  limit_buy: "Limit buy",
  mcap_buy: "Market-cap buy",
  take_profit: "Take profit",
  stop_loss: "Stop loss",
  trailing_stop: "Trailing stop",
};

const qty = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 6 : 2, notation: n >= 100_000 ? "compact" : "standard" });
const price = (n: number) => `$${n.toLocaleString("en-US", { maximumSignificantDigits: 4 })}`;
const every = (s: number) => (s % 86_400 === 0 ? `${s / 86_400}d` : s % 3600 === 0 ? `${s / 3600}h` : `${Math.round(s / 60)}m`);
const isBuy = (o: Order) => o.kind === "limit_buy" || o.kind === "mcap_buy";
/** A waiting buy's exits, set once it fills: "then TP $0.00004 / SL $0.00001". */
const exits = (o: Order) => {
  const legs = [o.take_profit !== null && `TP ${price(o.take_profit)}`, o.stop_loss !== null && `SL ${price(o.stop_loss)}`].filter(Boolean);
  return legs.length ? `then ${legs.join(" / ")}` : null;
};

function trigger(o: Order): string {
  switch (o.kind) {
    case "limit_buy":
      return `price ≤ ${price(o.trigger)}`;
    case "mcap_buy":
      return `mcap ≥ $${Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(o.trigger)}`;
    case "take_profit":
      return `price ≥ ${price(o.trigger)}`;
    case "stop_loss":
      return `price ≤ ${price(o.trigger)}`;
    case "trailing_stop":
      return `${o.trigger}% trail${o.peak ? ` · peak ${price(o.peak)}` : ""}`;
  }
}

export type OrderRow = { id: string; dca: boolean; title: string; detail: string; amount: string; trigger: string; then: string | null; when: string; busy: boolean };

const orderRow = (o: Order): OrderRow => ({
  id: o.id,
  dca: false,
  title: `${KIND[o.kind]} ${o.symbol}`,
  detail: [o.venue && `${o.venue[0].toUpperCase()}${o.venue.slice(1)}`, o.side].filter(Boolean).join(" · ") || "Spot",
  amount: o.amount === null ? "—" : `${qty(o.amount)} ${isBuy(o) ? "SOL" : o.symbol}`,
  trigger: trigger(o),
  then: isBuy(o) ? exits(o) : null,
  when: o.expires_at ? `expires ${until(o.expires_at)}` : "no expiry",
  busy: false,
});

const dcaRow = (d: DcaPlan): OrderRow => ({
  id: d.id,
  dca: true,
  title: `DCA ${d.symbol}`,
  detail: `${d.buys_done} of ${d.buys_total} buys done`,
  amount: `${qty(d.sol_per_buy)} SOL × ${d.buys_total}`,
  trigger: `every ${every(d.interval_secs)}`,
  then: null,
  when: d.status === "running" ? "buying now" : d.next_at ? `next ${until(d.next_at)}` : "—",
  busy: d.status === "running",
});

/** Every row, DCA plans first (they act on a schedule; the rest wait on a price). */
export const orderRows = (data: Orders) => [...data.dca.map(dcaRow), ...data.orders.map(orderRow)];

