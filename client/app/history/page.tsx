"use client";

import * as motion from "motion/react-client";

import { ACTIVITY_LABEL, StatusChip } from "@/components/activity-list";
import { AssetAvatar } from "@/components/asset-avatar";
import { PostLink, TxLink } from "@/components/ext-links";
import { PageHeader } from "@/components/page-header";
import { Empty, ErrorState, SkeletonRows } from "@/components/ui/states";
import { Name, Table, td } from "@/components/ui/table";
import { useActivity } from "@/hooks/use-data";
import { useTokenRefs } from "@/hooks/use-token-images";
import { shortDate, usd } from "@/lib/format";
import { rowIn } from "@/lib/motion";
import { venueOf } from "@/lib/venues";

export default function History() {
  const { data, error, loading, retry } = useActivity();
  const refs = useTokenRefs();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="History" subtitle="Every swap, position, bet and transfer on your wallet." />
      {loading ? (
        <SkeletonRows rows={8} />
      ) : error ? (
        <ErrorState what="history" onRetry={retry} />
      ) : !data?.length ? (
        <Empty title="Nothing here yet" hint="Deposits, trades and transfers will show up as they happen." />
      ) : (
        <Table head={["Activity", "Value", "Post", "Tx", "Date"]}>
          {data.map((a, i) => (
            <motion.tr key={a.id} {...rowIn(i)} className={td}>
              <td>
                <div className="flex items-center gap-3">
                  <AssetAvatar
                    tokens={refs(a.tokens)}
                    venue={a.venue}
                    transfer={a.kind === "send" || a.kind === "receive" ? a.kind : undefined}
                  />
                  <Name
                    title={a.summary}
                    detail={
                      <span className="inline-flex items-center gap-1.5">
                        {ACTIVITY_LABEL[a.kind]}
                        {venueOf(a.venue) && ` on ${venueOf(a.venue)!.name}`}
                        <StatusChip status={a.status} />
                      </span>
                    }
                  />
                </div>
              </td>
              <td>{a.value_usd !== null ? usd(a.value_usd) : "—"}</td>
              <td>
                <PostLink id={a.tweet_id} />
              </td>
              <td>
                <TxLink signature={a.signature} />
              </td>
              <td className="text-muted-foreground">{shortDate(a.date)}</td>
            </motion.tr>
          ))}
        </Table>
      )}
    </div>
  );
}
