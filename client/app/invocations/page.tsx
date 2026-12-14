"use client";

import * as motion from "motion/react-client";
import { cn } from "cn";

import { AssetAvatar } from "@/components/asset-avatar";
import { PostLink, TxLink } from "@/components/ext-links";
import { PageHeader } from "@/components/page-header";
import { Cmd, Empty, ErrorState, SkeletonRows } from "@/components/ui/states";
import { Name, Table, td } from "@/components/ui/table";
import { useHoldings, usePosts } from "@/hooks/use-data";
import { type PostStatus, SOL_MINT } from "@/lib/api";
import { BOT_USERNAME } from "@/lib/config";
import { shortDate, usd } from "@/lib/format";
import { rowIn } from "@/lib/motion";
import { venueOf } from "@/lib/venues";

const STATUS: Record<PostStatus, string> = {
  received: "bg-muted text-muted-foreground",
  processing: "bg-muted text-muted-foreground",
  executed: "bg-gain/10 text-gain",
  rejected: "bg-destructive/10 text-destructive",
  failed: "bg-destructive/10 text-destructive",
};

export default function Invocations() {
  const { data, error, loading, retry } = usePosts();
  const solPrice = useHoldings().data?.tokens.find((t) => t.mint === SOL_MINT)?.price_usd;
  const totalSol = data?.reduce((s, p) => s + (p.order?.fee_sol ?? 0), 0) ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Invocations" subtitle="Posts on X that tagged the bot, and what it did with them.">
        {totalSol > 0 && (
          <p className="text-sm text-muted-foreground tabular-nums">
            Total fees <span className="font-medium text-foreground">{totalSol.toFixed(6)} SOL</span>
            {solPrice !== undefined && ` (${usd(totalSol * solPrice)})`}
          </p>
        )}
      </PageHeader>
      {loading ? (
        <SkeletonRows rows={6} />
      ) : error ? (
        <ErrorState what="invocations" onRetry={retry} />
      ) : !data?.length ? (
        <Empty title="No posts yet" hint={<>Post on X tagging <Cmd>@{BOT_USERNAME}</Cmd>; it shows up here within a second.</>} />
      ) : (
        <Table head={["Post", "Status", "Cost", "Links", "Date"]}>
          {data.map((p, i) => {
            const venue = venueOf(p.order?.venue);
            const fee = p.order?.fee_sol;
            return (
              <motion.tr key={p.id} {...rowIn(i)} className={td}>
                <td className="max-w-md">
                  <div className="flex items-center gap-3">
                    <AssetAvatar tokens={[]} venue={p.order?.venue} />
                    <Name
                      title={p.text}
                      detail={p.error ?? (venue ? `${p.order!.kind} via ${venue.name}` : p.order ? p.order.kind : "—")}
                    />
                  </div>
                </td>
                <td>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium capitalize", STATUS[p.status])}>
                    {p.status}
                  </span>
                </td>
                <td>
                  {fee ? (
                    <>
                      <p>{fee.toFixed(6)} SOL</p>
                      {solPrice !== undefined && <p className="text-xs text-muted-foreground">{usd(fee * solPrice)}</p>}
                    </>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td>
                  <span className="inline-flex gap-1.5">
                    <PostLink id={p.tweet_id} />
                    {p.order?.signature && <TxLink signature={p.order.signature} />}
                  </span>
                </td>
                <td className="text-muted-foreground">{shortDate(p.tweeted_at ?? p.created_at)}</td>
              </motion.tr>
            );
          })}
        </Table>
      )}
    </div>
  );
}
