import * as motion from "motion/react-client";
import { cn } from "cn";

import { AssetAvatar, type TokenRef } from "@/components/asset-avatar";
import type { ActivityItem } from "@/lib/api";
import { txUrl } from "@/lib/config";
import { shortDate } from "@/lib/format";
import { rowIn } from "@/lib/motion";
import { venueOf } from "@/lib/venues";

export const ACTIVITY_LABEL = { swap: "Swapped", send: "Sent", receive: "Received", perp: "Perp", prediction: "Prediction" };

export function StatusChip({ status }: { status: ActivityItem["status"] }) {
  if (!status || status === "confirmed") return null;
  return (
    <span
      className={cn(
        "rounded-full px-1.5 py-px text-[10px] font-medium capitalize",
        status === "pending" ? "bg-muted text-muted-foreground" : "bg-destructive/10 text-destructive",
      )}
    >
      {status}
    </span>
  );
}

export function ActivityList({
  items,
  refs,
  className,
}: {
  items: ActivityItem[];
  refs: (symbols: string[]) => TokenRef[];
  className?: string;
}) {
  return (
    <ul className={cn("flex flex-col", className)}>
      {items.map((a, i) => {
        const venue = venueOf(a.venue);
        const row = (
          <>
            <AssetAvatar
              tokens={refs(a.tokens)}
              venue={a.venue}
              transfer={a.kind === "send" || a.kind === "receive" ? a.kind : undefined}
              swap={a.kind === "swap"}
            />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {ACTIVITY_LABEL[a.kind]}
                {venue && ` on ${venue.name}`}
                <StatusChip status={a.status} />
              </p>
              <p className="truncate text-sm font-medium">{a.summary}</p>
            </div>
            <span className="text-xs tabular-nums text-muted-foreground">{shortDate(a.date)}</span>
          </>
        );
        const cls = "-mx-2 flex items-center gap-3 rounded-xl px-2 py-3";
        return (
          <motion.li key={a.id} {...rowIn(i)}>
            {a.signature ? (
              <a
                href={txUrl(a.signature)}
                target="_blank"
                rel="noreferrer"
                title="View on Solscan"
                className={`${cls} transition-colors duration-150 hover:bg-muted/60`}
              >
                {row}
              </a>
            ) : (
              <div className={cls}>{row}</div>
            )}
          </motion.li>
        );
      })}
    </ul>
  );
}
