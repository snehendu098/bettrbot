import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";

export function SkeletonRows({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-4 py-3", className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="size-10 shrink-0 animate-pulse rounded-full bg-muted" />
          <div className="flex flex-1 flex-col gap-1.5">
            <div className="h-3.5 w-2/5 animate-pulse rounded bg-muted" />
            <div className="h-3 w-1/4 animate-pulse rounded bg-muted" />
          </div>
          <div className="h-3.5 w-14 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: React.ReactNode }) {
  return (
    <div className="py-10 text-center">
      <p className="text-sm font-medium">{title}</p>
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function ErrorState({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div className="py-10 text-center text-sm text-muted-foreground" role="alert">
      Couldn’t load {what}.
      <button onClick={onRetry} className="ml-2 cursor-pointer font-medium text-foreground underline-offset-4 hover:underline">
        Retry
      </button>
    </div>
  );
}

/** Inline code chip for tweet-command hints. */
export const Cmd = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">{children}</code>
);

const more = "mx-auto mt-2 flex w-fit cursor-pointer items-center gap-1 rounded-full px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

/** "View more" under a capped list: a link to the full page, or an in-place expand/collapse toggle. */
export function MoreButton(props: { href: string } | { expanded: boolean; onToggle: () => void }) {
  if ("href" in props)
    return (
      <Link href={props.href} className={more}>
        View more
      </Link>
    );
  return (
    <button type="button" onClick={props.onToggle} aria-expanded={props.expanded} className={more}>
      {props.expanded ? "Show less" : "View more"}
      <ChevronDown className={cn("size-4 transition-transform", props.expanded && "rotate-180")} />
    </button>
  );
}
