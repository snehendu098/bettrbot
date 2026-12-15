"use client";

// Waiting bot orders (limit / market-cap buys, TP/SL, trailing stops) and DCA plans, each with its
// short id (as the bot's replies show it) and Cancel / Stop. Cancel hides the row at once and puts
// it back with the server's message if the cancel fails.
import { usePrivy } from "@privy-io/react-auth";
import { motion } from "motion/react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Name, Table, td } from "@/components/ui/table";
import { api, ApiError, type Orders, shortId } from "@/lib/api";
import { type OrderRow, orderRows } from "@/lib/orders";
import { rowIn } from "@/lib/motion";

export function OrdersTable({ data, limit, onChanged }: { data: Orders; limit?: number; onChanged: () => void }) {
  const { getAccessToken } = usePrivy();
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const rows = orderRows(data)
    .filter((r) => !gone.has(r.id))
    .slice(0, limit);

  const cancel = async (r: OrderRow) => {
    setGone((g) => new Set(g).add(r.id));
    setErrors((x) => ({ ...x, [r.id]: "" }));
    try {
      await (r.dca ? api.stopDca : api.cancelOrder)(getAccessToken, r.id);
      onChanged();
    } catch (e) {
      setGone((g) => {
        const next = new Set(g);
        next.delete(r.id);
        return next;
      });
      // 404: the order fired or was cancelled meanwhile (a DCA mid-buy 404s too).
      const gone404 = e instanceof ApiError && e.status === 404;
      setErrors((x) => ({ ...x, [r.id]: gone404 ? (r.busy ? "Buying now; try again in a moment" : "Already triggered or gone") : e instanceof Error ? e.message : "Couldn’t cancel" }));
      if (gone404) onChanged();
    }
  };

  return (
    <Table head={["Order", "Amount", "Trigger", "When", ""]}>
      {rows.map((r, i) => (
        <motion.tr key={r.id} {...rowIn(i)} className={td}>
          <td>
            <div className="flex items-center gap-3">
              <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs" title={`Order id ${r.id}`}>
                {shortId(r.id)}
              </span>
              <Name title={r.title} detail={r.detail} />
            </div>
          </td>
          <td className="whitespace-nowrap tabular-nums">{r.amount}</td>
          <td className="whitespace-nowrap tabular-nums">
            {r.trigger}
            {r.then && <span className="block text-xs text-muted-foreground">{r.then}</span>}
          </td>
          <td className="whitespace-nowrap text-muted-foreground">
            {r.when}
          </td>
          <td>
            <div className="flex flex-col items-end gap-1 max-sm:items-start">
              <Button size="sm" variant="outline" className="cursor-pointer rounded-full" aria-label={`${r.dca ? "Stop" : "Cancel"} ${r.title}, id ${shortId(r.id)}`} onClick={() => cancel(r)}>
                {r.dca ? "Stop" : "Cancel"}
              </Button>
              {errors[r.id] && (
                <span role="alert" className="text-xs text-destructive">
                  {errors[r.id]}
                </span>
              )}
            </div>
          </td>
        </motion.tr>
      ))}
    </Table>
  );
}
