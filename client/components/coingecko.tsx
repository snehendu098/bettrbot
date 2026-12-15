/* eslint-disable @next/next/no-img-element -- official brand SVGs, used unmodified at their own aspect */
// CoinGecko / GeckoTerminal attribution (per their attribution guide): logo next to the data it sources,
// linked with referral UTMs. Dark lockup (white wordmark) on dark, light lockup on light.
"use client";

import { Check, X } from "lucide-react";
import { useState } from "react";
import { cn } from "cn";

import type { CoinGeckoCheck } from "@/lib/api";
import { usd } from "@/lib/format";
import { safetyRows } from "@/lib/safety";

const CG_URL = "https://www.coingecko.com/?utm_source=bettr&utm_medium=referral";
const GT_URL = "https://www.geckoterminal.com/?utm_source=bettr&utm_medium=referral";
const link = "inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground";

/** full: "<label>" + lockup (~14px tall); compact: mark + "CoinGecko". */
export function CoinGeckoAttribution({
  variant = "full",
  label = "Data provided by",
  className,
}: {
  variant?: "full" | "compact";
  label?: string;
  className?: string;
}) {
  return (
    <a href={CG_URL} target="_blank" rel="noreferrer" className={cn(link, className)}>
      {label}
      {variant === "full" ? (
        <>
          <img src="/brand/coingecko-light.svg" alt="CoinGecko" className="h-3.5 w-auto dark:hidden" />
          <img src="/brand/coingecko-dark.svg" alt="CoinGecko" className="hidden h-3.5 w-auto dark:block" />
        </>
      ) : (
        <span className="inline-flex items-center gap-1">
          <img src="/brand/coingecko-mark.svg" alt="" className="size-3.5" />
          CoinGecko
        </span>
      )}
    </a>
  );
}

/** "On-chain data: [mark] GeckoTerminal" for liquidity / holders / GT score. */
export function GeckoTerminalAttribution({ className }: { className?: string }) {
  return (
    <a href={GT_URL} target="_blank" rel="noreferrer" className={cn(link, className)}>
      On-chain data:
      <span className="inline-flex items-center gap-1">
        <img src="/brand/geckoterminal-mark.svg" alt="" className="size-3.5" />
        GeckoTerminal
      </span>
    </a>
  );
}

/** Failed rows: red when they block (buys), amber when they're only information (sells). */
const AMBER = "text-amber-600 dark:text-amber-400";

const Mark = ({ ok, info, soft }: { ok: boolean; info?: boolean; soft?: boolean }) =>
  info ? (
    <span aria-hidden className="grid size-4 shrink-0 place-items-center">
      <span className="size-1.5 rounded-full bg-muted-foreground" />
    </span>
  ) : (
    <span aria-hidden className={cn("grid size-4 shrink-0 place-items-center rounded-full", ok ? "bg-gain/15 text-gain" : soft ? `bg-amber-500/15 ${AMBER}` : "bg-destructive/15 text-destructive")}>
      {ok ? <Check className="size-3" strokeWidth={3} /> : <X className="size-3" strokeWidth={3} />}
    </span>
  );

/**
 * Spot pre-trade screen (same as the extension's): one line when all passed, open when any failed.
 * `sell`: checks never block a sell, so failures are amber information and the card starts closed.
 */
export function SafetyCheck({ check, sell }: { check: CoinGeckoCheck; sell?: boolean }) {
  const { rows, other } = safetyRows(check);
  const failed = rows.filter((r) => !r.ok).length + other.length;
  const [open, setOpen] = useState(failed > 0 && !sell);
  const bad = sell ? AMBER : "text-destructive";
  if (!rows.length && !other.length) return null;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border px-4 py-3 text-sm">
      <div className="flex items-center gap-2">
        <img src="/brand/coingecko-mark.svg" alt="" className="size-4" />
        <span className="font-semibold">CoinGecko safety check</span>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="ml-auto cursor-pointer text-xs text-muted-foreground hover:text-foreground"
        >
          {open ? "Hide" : "Details"}
        </button>
      </div>
      {check.coingecko_price_usd != null && <p className="-mt-1 text-xs text-muted-foreground">CoinGecko price {usd(check.coingecko_price_usd)}</p>}
      {sell && <p className="-mt-1 text-xs text-muted-foreground">For info: sells are never blocked by safety checks</p>}
      {!open ? (
        <p className={cn("flex items-center gap-1.5 font-medium", failed ? bad : "text-gain")}>
          <Mark ok={!failed} soft={sell} />
          {failed ? `${failed} of ${rows.length + other.length} checks ${sell ? "flagged" : "failed"}` : `Passed ${rows.length} CoinGecko checks`}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {rows.map((r) => (
            <li key={r.key}>
              <span className={cn("flex items-center gap-1.5", !r.ok && cn("font-medium", bad))}>
                <Mark ok={r.ok} info={r.info} soft={sell} />
                {r.label}
                {r.gt && <img src="/brand/geckoterminal-mark.svg" alt="GeckoTerminal" className="size-3.5" />}
              </span>
              {r.reasons.map((reason) => (
                <span key={reason} className={cn("ml-5.5 block text-xs", bad)}>
                  {reason}
                </span>
              ))}
            </li>
          ))}
          {other.map((reason) => (
            <li key={reason} className={cn("flex items-center gap-1.5 font-medium", bad)}>
              <Mark ok={false} soft={sell} />
              {reason}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <CoinGeckoAttribution />
        <GeckoTerminalAttribution />
      </div>
    </div>
  );
}
