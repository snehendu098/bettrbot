"use client";

import * as motion from "motion/react-client";

import { StatusChip } from "@/components/activity-list";
import { AssetAvatar } from "@/components/asset-avatar";
import { PostLink, TxLink } from "@/components/ext-links";
import { PageHeader } from "@/components/page-header";
import { Cmd, Empty, ErrorState, SkeletonRows } from "@/components/ui/states";
import { Name, Table, td } from "@/components/ui/table";
import { useActivity } from "@/hooks/use-data";
import { useTokenRefs } from "@/hooks/use-token-images";
import { BOT_USERNAME } from "@/lib/config";
import { shortDate, usd } from "@/lib/format";
import { rowIn } from "@/lib/motion";
import { venueOf } from "@/lib/venues";

const TYPE = { swap: "Swap", perp: "Perp", prediction: "Prediction" } as const;
const isTrade = (k: string): k is keyof typeof TYPE => k in TYPE;

export default function Trades() {
  const { data, error, loading, retry } = useActivity();
  const refs = useTokenRefs();
  const trades = data?.filter((a) => isTrade(a.kind));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Trades" subtitle="Swaps, perps and prediction bets placed from your posts." />
      {loading ? (
        <SkeletonRows rows={6} />
      ) : error ? (
        <ErrorState what="trades" onRetry={retry} />
      ) : !trades?.length ? (
        <Empty title="No trades yet" hint={<>Tweet <Cmd>@{BOT_USERNAME} s b BONK 0.1</Cmd> to place one.</>} />
      ) : (
        <Table head={["Trade", "Type", "Value", "Execution", "Date"]}>
          {trades.map((t, i) => (
            <motion.tr key={t.id} {...rowIn(i)} className={td}>
              <td>
                <div className="flex items-center gap-3">
                  <AssetAvatar tokens={refs(t.tokens)} venue={t.venue} />
                  <Name title={t.summary} detail={venueOf(t.venue)?.name ?? "—"} />
                </div>
              </td>
              <td>
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  {isTrade(t.kind) && TYPE[t.kind]}
                  <StatusChip status={t.status} />
                </span>
              </td>
              <td>{t.value_usd !== null ? usd(t.value_usd) : "—"}</td>
              <td>
                <span className="inline-flex gap-1.5">
                  <TxLink signature={t.signature} />
                  {t.tweet_id && <PostLink id={t.tweet_id} />}
                </span>
              </td>
              <td className="text-muted-foreground">{shortDate(t.date)}</td>
            </motion.tr>
          ))}
        </Table>
      )}
    </div>
  );
}
