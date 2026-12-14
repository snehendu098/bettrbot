import * as motion from "motion/react-client";
import { AssetAvatar } from "@/components/asset-avatar";
import { PostLink, TxLink } from "@/components/ext-links";
import { rowIn } from "@/lib/motion";
import { ACTIVITY, shortDate, VENUES } from "@/lib/mock";

const TYPE = { swap: "Swap", send: "Send", receive: "Receive", perp: "Perp", prediction: "Prediction" };

export default function History() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">History</h1>
        <p className="text-sm text-muted-foreground">Every swap, position, bet and transfer on your wallet.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-muted-foreground">
            <tr className="[&>th]:bg-neutral-100 [&>th]:px-4 [&>th]:py-3 [&>th]:font-normal">
              <th className="rounded-l-xl text-left">Activity</th>
              <th className="text-left">Type</th>
              <th className="text-left">Protocol</th>
              <th className="text-left">Post</th>
              <th className="text-left">Tx</th>
              <th className="rounded-r-xl text-right">Date</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {ACTIVITY.map((a, i) => (
              <motion.tr key={a.id} {...rowIn(i)} className="[&>td]:px-4 [&>td]:py-3">
                <td>
                  <div className="flex items-center gap-3">
                    <AssetAvatar
                      tokens={a.tokens}
                      venue={a.venue}
                      transfer={a.kind === "send" || a.kind === "receive" ? a.kind : undefined}
                    />
                    <p className="font-medium">{a.summary}</p>
                  </div>
                </td>
                <td className="text-muted-foreground">{TYPE[a.kind]}</td>
                <td className="text-muted-foreground">{a.venue ? VENUES[a.venue].name : "—"}</td>
                <td>
                  <PostLink id={a.tweetId} />
                </td>
                <td>
                  <TxLink signature={a.signature} />
                </td>
                <td className="text-right text-muted-foreground">{shortDate(a.date)}</td>
              </motion.tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
