import * as motion from "motion/react-client";
import { cn } from "cn";

import { AssetAvatar } from "@/components/asset-avatar";
import { PostLink, TxLink } from "@/components/ext-links";
import { rowIn } from "@/lib/motion";
import { INVOCATIONS, shortDate, SOL_PRICE, usd, VENUES } from "@/lib/mock";

const STATUS = {
  executed: "bg-gain/10 text-gain",
  rejected: "bg-destructive/10 text-destructive",
  failed: "bg-destructive/10 text-destructive",
  processing: "bg-neutral-100 text-neutral-600",
};

export default function Invocations() {
  const totalSol = INVOCATIONS.reduce((s, i) => s + i.feeSol, 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Invocations</h1>
          <p className="text-sm text-muted-foreground">Posts on X that tagged the bot, and what it did with them.</p>
        </div>
        <p className="text-sm text-muted-foreground tabular-nums">
          Total fees <span className="font-medium text-foreground">{totalSol.toFixed(6)} SOL</span> (
          {usd(totalSol * SOL_PRICE)})
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-muted-foreground">
            <tr className="[&>th]:bg-neutral-100 [&>th]:px-4 [&>th]:py-3 [&>th]:font-normal">
              <th className="rounded-l-xl text-left">Post</th>
              <th className="text-left">Status</th>
              <th className="text-right">Cost</th>
              <th className="text-left">Links</th>
              <th className="rounded-r-xl text-right">Date</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {INVOCATIONS.map((i, idx) => (
              <motion.tr key={i.id} {...rowIn(idx)} className="[&>td]:px-4 [&>td]:py-3">
                <td className="max-w-md">
                  <div className="flex items-center gap-3">
                    <AssetAvatar tokens={i.tokens} venue={i.venue} />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{i.text}</p>
                      <p className="text-xs text-muted-foreground">
                        {i.reason ?? (i.venue ? `Routed via ${VENUES[i.venue].name}` : "—")}
                      </p>
                    </div>
                  </div>
                </td>
                <td>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium capitalize", STATUS[i.status])}>
                    {i.status}
                  </span>
                </td>
                <td className="text-right">
                  {i.feeSol ? (
                    <>
                      <p>{i.feeSol.toFixed(6)} SOL</p>
                      <p className="text-xs text-muted-foreground">{usd(i.feeSol * SOL_PRICE)}</p>
                    </>
                  ) : (
                    <span className="text-muted-foreground">Free</span>
                  )}
                </td>
                <td>
                  <div className="flex gap-1.5">
                    <PostLink id={i.tweetId} />
                    {i.signature && <TxLink signature={i.signature} />}
                  </div>
                </td>
                <td className="text-right text-muted-foreground">{shortDate(i.date)}</td>
              </motion.tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
