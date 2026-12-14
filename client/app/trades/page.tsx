import * as motion from "motion/react-client";
import { cn } from "cn";

import { AssetAvatar } from "@/components/asset-avatar";
import { PostLink, TxLink } from "@/components/ext-links";
import { rowIn } from "@/lib/motion";
import { shortDate, type Trade, tradeAssets, TRADES, tradeSize, usd, VENUES } from "@/lib/mock";

const TYPE = { swap: "Swap", perp: "Perp", prediction: "Prediction" };

function describe(t: Trade): { title: string; detail: string; status?: string } {
  const venue = VENUES[t.venue].name;
  switch (t.kind) {
    case "swap":
      return { title: `${t.from.amount} ${t.from.symbol} → ${t.to.amount} ${t.to.symbol}`, detail: venue };
    case "perp":
      return {
        title: `${t.side === "long" ? "Long" : "Short"} ${t.market} ${t.leverage}×`,
        detail: `${venue} · entry ${usd(t.entry)}`,
        status: t.status,
      };
    case "prediction":
      return { title: t.question, detail: `${t.outcome} @ ${t.priceCents}¢ · ${venue}`, status: t.status };
  }
}

const STATUS: Record<string, string> = {
  open: "bg-neutral-100 text-neutral-700",
  closed: "bg-neutral-100 text-neutral-500",
  won: "bg-gain/10 text-gain",
  lost: "bg-destructive/10 text-destructive",
};

export default function Trades() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Trades</h1>
        <p className="text-sm text-muted-foreground">Swaps, perps and prediction bets placed from your posts.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-muted-foreground">
            <tr className="[&>th]:bg-neutral-100 [&>th]:px-4 [&>th]:py-3 [&>th]:font-normal">
              <th className="rounded-l-xl text-left">Trade</th>
              <th className="text-left">Type</th>
              <th className="text-right">Size</th>
              <th className="text-right">PnL</th>
              <th className="text-left">Execution</th>
              <th className="rounded-r-xl text-right">Date</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {TRADES.map((t, i) => {
              const d = describe(t);
              return (
                <motion.tr key={t.id} {...rowIn(i)} className="[&>td]:px-4 [&>td]:py-3">
                  <td>
                    <div className="flex items-center gap-3">
                      <AssetAvatar {...tradeAssets(t)} />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{d.title}</p>
                        <p className="text-xs text-muted-foreground">{d.detail}</p>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="flex items-center gap-1.5">
                      <span className="text-muted-foreground">{TYPE[t.kind]}</span>
                      {d.status && (
                        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium capitalize", STATUS[d.status])}>
                          {d.status}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="text-right">{usd(tradeSize(t))}</td>
                  <td
                    className={cn(
                      "text-right font-medium",
                      t.pnl === null ? "text-muted-foreground" : t.pnl >= 0 ? "text-gain" : "text-destructive",
                    )}
                  >
                    {t.pnl === null ? "—" : `${t.pnl >= 0 ? "+" : "−"}${usd(Math.abs(t.pnl))}`}
                  </td>
                  <td>
                    <div className="flex gap-1.5">
                      <TxLink signature={t.signature} />
                      <PostLink id={t.tweetId} />
                    </div>
                  </td>
                  <td className="text-right text-muted-foreground">{shortDate(t.date)}</td>
                </motion.tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
