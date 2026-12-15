// CoinGecko / GeckoTerminal attribution and the pre-trade safety card. Brand files are the official
// kit, unmodified (inlined at build). Dark lockup (white wordmark) on dark and dim, light lockup on light.
import { useState } from "react";

import cgDark from "../../public/brand/coingecko-dark.svg";
import cgLight from "../../public/brand/coingecko-light.svg";
import cgMark from "../../public/brand/coingecko-mark.svg";
import gtMark from "../../public/brand/geckoterminal-mark.svg";
import { usd } from "../estimate";
import { safetyRows } from "../safety";
import type { CoinGeckoCheck } from "../types";
import { cn } from "./cn";

const CG_URL = "https://www.coingecko.com/?utm_source=bettr&utm_medium=referral";
const GT_URL = "https://www.geckoterminal.com/?utm_source=bettr&utm_medium=referral";
const link = "pointer-events-auto inline-flex items-center gap-1 text-muted-foreground hover:text-foreground";

/** full: "Data provided by" + lockup; compact: mark + "CoinGecko". */
export function CoinGeckoAttribution({ variant = "full", label = "Data provided by", className }: { variant?: "full" | "compact"; label?: string; className?: string }) {
  return (
    <a href={CG_URL} target="_blank" rel="noreferrer" className={cn(link, "text-[12px]", className)}>
      {variant === "full" ? (
        <>
          {label}
          <img src={cgLight} alt="CoinGecko" className="ml-0.5 h-3.5 w-auto dark:hidden" />
          <img src={cgDark} alt="CoinGecko" className="ml-0.5 hidden h-3.5 w-auto dark:block" />
        </>
      ) : (
        <>
          {label && <span>{label}</span>}
          <img src={cgMark} alt="" className="size-3.5" />
          CoinGecko
        </>
      )}
    </a>
  );
}

const Check = ({ ok, info, soft }: { ok: boolean; info?: boolean; soft?: boolean }) =>
  info ? (
    <span aria-hidden className="grid size-4 shrink-0 place-items-center">
      <span className="size-1.5 rounded-full bg-muted-foreground" />
    </span>
  ) : (
    <span aria-hidden className={cn("grid size-4 shrink-0 place-items-center rounded-full text-[10px] font-bold", ok ? "bg-success/15 text-success" : soft ? "bg-warning/15 text-warning" : "bg-destructive/15 text-destructive")}>
      {ok ? "✓" : "✕"}
    </span>
  );

/**
 * The spot pre-trade screen: collapsed to one line when everything passed, open when anything failed.
 * `sell`: checks never block a sell, so failures are amber information and the card starts closed.
 */
export function SafetyCheck({ check, sell }: { check: CoinGeckoCheck; sell?: boolean }) {
  const { rows, other } = safetyRows(check);
  const failed = rows.filter((r) => !r.ok).length + other.length;
  const [open, setOpen] = useState(failed > 0 && !sell);
  const bad = sell ? "text-warning" : "text-destructive";
  if (!rows.length && !other.length) return null;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border px-3 py-2.5">
      <div className="flex items-center gap-2">
        <img src={cgMark} alt="" className="size-4" />
        <span className="text-[13px] font-bold">CoinGecko safety check</span>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="pointer-events-auto ml-auto cursor-pointer text-[12px] text-muted-foreground hover:text-foreground"
        >
          {open ? "Hide" : "Details"}
        </button>
      </div>
      {check.coingecko_price_usd != null && <p className="-mt-1 text-[12px] text-muted-foreground">CoinGecko price {usd(check.coingecko_price_usd)}</p>}
      {sell && <p className="-mt-1 text-[12px] text-muted-foreground">For info: sells are never blocked by safety checks</p>}
      {!open ? (
        <p className={cn("flex items-center gap-1.5 text-[13px] font-semibold", failed ? bad : "text-success")}>
          <Check ok={!failed} soft={sell} />
          {failed ? `${failed} of ${rows.length + other.length} checks ${sell ? "flagged" : "failed"}` : `Passed ${rows.length} CoinGecko checks`}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5 text-[13px]">
          {rows.map((r) => (
            <li key={r.key}>
              <span className={cn("flex items-center gap-1.5", !r.ok && cn("font-semibold", bad))}>
                <Check ok={r.ok} info={r.info} soft={sell} />
                {r.label}
                {r.gt && (
                  <a href={GT_URL} target="_blank" rel="noreferrer" className="pointer-events-auto" title="On-chain data: GeckoTerminal">
                    <img src={gtMark} alt="GeckoTerminal" className="size-3.5" />
                  </a>
                )}
              </span>
              {r.reasons.map((reason) => (
                <span key={reason} className={cn("ml-5.5 block text-[12px]", bad)}>
                  {reason}
                </span>
              ))}
            </li>
          ))}
          {other.map((reason) => (
            <li key={reason} className={cn("flex items-center gap-1.5 font-semibold", bad)}>
              <Check ok={false} soft={sell} />
              {reason}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <CoinGeckoAttribution />
        <a href={GT_URL} target="_blank" rel="noreferrer" className={cn(link, "text-[12px]")}>
          On-chain data: <img src={gtMark} alt="" className="size-3.5" /> GeckoTerminal
        </a>
      </div>
    </div>
  );
}
