import * as motion from "motion/react-client";
import { cn } from "cn";

import { AssetAvatar } from "@/components/asset-avatar";
import { txUrl } from "@/lib/config";
import { rowIn } from "@/lib/motion";
import { type Activity, shortDate, VENUES } from "@/lib/mock";

const LABEL = {
  swap: "Swapped",
  send: "Sent",
  receive: "Received",
  perp: "Perp",
  prediction: "Prediction",
};

export function ActivityList({
  items,
  className,
}: {
  items: Activity[];
  className?: string;
}) {
  return (
    <ul className={cn("flex flex-col", className)}>
      {items.map((a, i) => (
        <motion.li key={a.id} {...rowIn(i)}>
          <a
            href={txUrl(a.signature)}
            target="_blank"
            rel="noreferrer"
            title="View on Solscan"
            className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-3 transition-colors duration-150 hover:bg-neutral-50"
          >
            <AssetAvatar
              tokens={a.tokens}
              venue={a.venue}
              transfer={
                a.kind === "send" || a.kind === "receive" ? a.kind : undefined
              }
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">
                {LABEL[a.kind]}
                {a.venue && ` on ${VENUES[a.venue].name}`}
              </p>
              <p className="truncate text-sm font-medium">{a.summary}</p>
            </div>
            <span className="text-xs tabular-nums text-muted-foreground">
              {shortDate(a.date)}
            </span>
          </a>
        </motion.li>
      ))}
    </ul>
  );
}
