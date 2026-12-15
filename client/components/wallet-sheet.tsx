"use client";

// A wallet: its PnL and latest swaps (CoinGecko on-chain data), with "Copy this buy" (`s b MINT SOL`)
// and, for tokens the user holds, a sell (`s s MINT 50%`). Every trade goes through ConfirmTrade.
// WalletView renders it on /wallets (summary card + swaps table) and in WalletSheet (one column).
import { ArrowUpRight, Check, Copy } from "lucide-react";
import * as motion from "motion/react-client";
import { useRef, useState } from "react";
import { cn } from "cn";

import { TokenLogo } from "@/components/asset-avatar";
import { CoinGeckoAttribution } from "@/components/coingecko";
import type { TradeIntent } from "@/components/confirm-trade";
import { FollowToggle } from "@/components/follow-toggle";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ErrorState, MoreButton, SkeletonRows } from "@/components/ui/states";
import { Table, td } from "@/components/ui/table";
import { useApi } from "@/hooks/use-api";
import { usePhone } from "@/hooks/use-phone";
import { api, type Holding, SOL_MINT, type WalletTrade } from "@/lib/api";
import { positive, spotBuy, spotSell } from "@/lib/commands";
import { accountUrl, txUrl } from "@/lib/config";
import { ago, shortAddress, signedUsd, usd } from "@/lib/format";
import { rowIn } from "@/lib/motion";

const SHEET_ROWS = 4;
const PRESETS = [0.05, 0.1, 0.5];
const tone = (n: number) => (n >= 0 ? "text-gain" : "text-destructive");
const compact = (n: number) => n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 });
/** The bot buys with SOL, so a SOL buy can't be copied. */
const copyable = (t: WalletTrade) => t.side === "buy" && t.mint !== SOL_MINT;

type Props = {
  address: string | null;
  /** The user's wallet tokens: sells are offered only for mints they hold. */
  holdings: Holding[];
  onClose: () => void;
  onTrade: (intent: TradeIntent) => void;
};

export function WalletSheet({ address: open, holdings, onClose, onTrade }: Props) {
  // Keep the last wallet on screen while the sheet animates out.
  const [last, setLast] = useState(open);
  if (open && open !== last) setLast(open);
  const address = open ?? last;
  const phone = usePhone();
  const popup = useRef<HTMLDivElement>(null);
  return (
    <Sheet open={!!open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        ref={popup}
        initialFocus={popup}
        side={phone ? "bottom" : "right"}
        className={cn("gap-0 overflow-x-hidden overflow-y-auto p-0 outline-none", phone ? "max-h-[92dvh] rounded-t-3xl" : "w-full sm:max-w-md")}
      >
        {address && <WalletView key={address} address={address} holdings={holdings} onTrade={onTrade} inSheet />}
      </SheetContent>
    </Sheet>
  );
}

type ViewProps = {
  address: string;
  holdings: Holding[];
  onTrade: (intent: TradeIntent) => void;
  /** Sheet: one column, the heading is the dialog title. Page: summary card + swaps table. */
  inSheet?: boolean;
};

export function WalletView({ address, holdings, onTrade, inSheet }: ViewProps) {
  const pnl = useApi(`pnl:${address}`, (t) => api.walletPnl(t, address));
  const trades = useApi(`trades:${address}`, (t) => api.walletTrades(t, address));
  const [sol, setSol] = useState("0.1");
  const size = positive(sol);
  const held = (mint: string) => holdings.some((h) => h.mint === mint && h.balance > 0);
  const canCopy = !!trades.data?.some(copyable);
  const actions = { size, held, onTrade };

  const summary = (
    <>
      <Header address={address} inSheet={inSheet} />
      <PnlTiles realized={pnl.data?.total_realized_pnl_usd} unrealized={pnl.data?.total_unrealized_pnl_usd} loading={pnl.loading} />
      {canCopy && <CopySize value={sol} onChange={setSol} size={size} />}
    </>
  );
  const swaps = trades.loading ? (
    <SkeletonRows rows={inSheet ? SHEET_ROWS : 6} />
  ) : trades.error ? (
    <ErrorState what="this wallet's swaps" onRetry={trades.retry} />
  ) : !trades.data?.length ? (
    <p className="rounded-2xl bg-muted/40 px-4 py-8 text-center text-sm text-muted-foreground">No swaps in the last 6 months.</p>
  ) : inSheet ? (
    <SwapList trades={trades.data} {...actions} />
  ) : (
    <SwapTable trades={trades.data} {...actions} />
  );

  if (inSheet)
    return (
      <div className="flex flex-col gap-5 p-5 pb-6">
        {summary}
        <section aria-labelledby="swaps-h" className="flex flex-col gap-2">
          <h3 id="swaps-h" className="text-sm font-semibold">
            Latest swaps
          </h3>
          {swaps}
        </section>
        <CoinGeckoAttribution className="self-center" />
      </div>
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="grid items-start gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        <aside aria-label="Wallet summary" className="flex flex-col gap-4 rounded-3xl border bg-card p-5">
          {summary}
        </aside>
        <section aria-labelledby="swaps-h" className="flex min-w-0 flex-col gap-3">
          <h2 id="swaps-h" className="text-lg font-semibold">
            Latest swaps
          </h2>
          {swaps}
        </section>
      </div>
      <CoinGeckoAttribution className="self-center" />
    </div>
  );
}

function Header({ address, inSheet }: { address: string; inSheet?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const title = (
    <span className="flex items-center gap-1">
      <span className="font-mono" title={address}>
        {shortAddress(address)}
      </span>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Address copied" : "Copy address"}
        className="grid size-7 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        {copied ? <Check className="size-3.5 text-gain" /> : <Copy className="size-3.5" />}
      </button>
    </span>
  );
  const solscan = (
    <>
      View on Solscan <ArrowUpRight className="size-3" />
    </>
  );
  const link = "inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground";
  return (
    <div className={cn("flex items-start justify-between gap-3", inSheet && "pr-8")}>
      <div className="min-w-0">
        {inSheet ? (
          <>
            <SheetTitle className="text-base font-semibold">{title}</SheetTitle>
            <SheetDescription render={<a href={accountUrl(address)} target="_blank" rel="noreferrer" />} className={link}>
              {solscan}
            </SheetDescription>
          </>
        ) : (
          <>
            <h2 className="text-lg font-semibold">{title}</h2>
            <a href={accountUrl(address)} target="_blank" rel="noreferrer" className={link}>
              {solscan}
            </a>
          </>
        )}
      </div>
      <FollowToggle address={address} />
    </div>
  );
}

function PnlTiles({ realized, unrealized, loading }: { realized?: number | null; unrealized?: number | null; loading: boolean }) {
  return (
    <dl className="grid grid-cols-2 gap-2 text-sm">
      {(
        [
          ["Realized PnL", realized],
          ["Unrealized PnL", unrealized],
        ] as const
      ).map(([label, v]) => (
        <div key={label} className="rounded-xl bg-muted/60 px-3 py-2">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 font-medium tabular-nums">
            {loading ? <span className="block h-5 w-16 animate-pulse rounded bg-muted" /> : v == null ? "—" : <span className={tone(v)}>{signedUsd(v)}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** One row: preset pills + a custom SOL amount, all the same height. */
function CopySize({ value, onChange, size }: { value: string; onChange: (v: string) => void; size?: number }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-xs text-muted-foreground">Copy size</legend>
      <div className="flex items-center gap-1.5">
        {PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onChange(String(p))}
            aria-pressed={size === p}
            className={cn(
              "h-8 cursor-pointer rounded-full border px-2.5 text-xs font-medium tabular-nums transition-colors hover:bg-muted",
              size === p && "border-foreground bg-muted",
            )}
          >
            {p}
          </button>
        ))}
        <label className="flex h-8 min-w-0 flex-1 items-center gap-1 rounded-full border px-3 text-xs focus-within:border-ring">
          <span className="sr-only">Custom amount</span>
          <input
            inputMode="decimal"
            value={value}
            onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && onChange(e.target.value)}
            aria-invalid={size === undefined}
            className="w-full min-w-0 bg-transparent tabular-nums outline-none"
          />
          <span className="text-muted-foreground">SOL</span>
        </label>
      </div>
    </fieldset>
  );
}

type Actions = { size?: number; held: (mint: string) => boolean; onTrade: (i: TradeIntent) => void };

const symbolOf = (t: WalletTrade) => t.symbol ?? shortAddress(t.mint);

function TradeActions({ trade: t, size, held, onTrade }: Actions & { trade: WalletTrade }) {
  const symbol = symbolOf(t);
  if (copyable(t))
    return (
      <Button
        size="sm"
        variant="outline"
        className="shrink-0 cursor-pointer rounded-full"
        disabled={size === undefined}
        aria-label={`Copy this buy of ${symbol}`}
        onClick={() => size !== undefined && onTrade({ command: spotBuy(t.mint, size), title: `Copy this buy: ${symbol} with ${size} SOL` })}
      >
        Copy this buy
      </Button>
    );
  if (t.side === "sell" && held(t.mint))
    return (
      <div className="flex shrink-0 gap-1">
        {(["50%", "100%"] as const).map((pct) => (
          <Button
            key={pct}
            size="sm"
            variant="outline"
            className="cursor-pointer rounded-full"
            aria-label={`Sell ${pct === "100%" ? "all" : pct} of your ${symbol}`}
            onClick={() => onTrade({ command: spotSell(t.mint, pct), title: `Copy this sell: ${pct} of ${symbol}` })}
          >
            {pct === "100%" ? "Sell all" : `Sell ${pct}`}
          </Button>
        ))}
      </div>
    );
  return null;
}

const SideBadge = ({ side }: { side: WalletTrade["side"] }) => (
  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", side === "buy" ? "bg-gain/10 text-gain" : "bg-destructive/10 text-destructive")}>
    {side === "buy" ? "Buy" : "Sell"}
  </span>
);

const When = ({ time }: { time: string }) => (
  <time dateTime={time} title={new Date(time).toLocaleString()} className="tabular-nums">
    {ago(time)} ago
  </time>
);

/** /wallets: a table on desktop; under 640px the shared table turns rows into cards. */
function SwapTable({ trades, ...actions }: Actions & { trades: WalletTrade[] }) {
  return (
    <Table head={["Token", "Side", "Amount", "USD", "Time", ""]}>
      {trades.map((t, i) => (
        <motion.tr key={`${t.tx}-${t.mint}-${t.side}-${i}`} {...rowIn(i)} className={td}>
          <td>
            <div className="flex items-center gap-3">
              <TokenLogo symbol={symbolOf(t)} image={t.image} className="size-8 shrink-0" />
              <span className="truncate font-medium">{symbolOf(t)}</span>
            </div>
          </td>
          <td>
            <SideBadge side={t.side} />
          </td>
          <td className="tabular-nums">{t.amount != null ? compact(t.amount) : "—"}</td>
          <td className="tabular-nums">{t.usd != null ? usd(t.usd) : "—"}</td>
          <td className="text-muted-foreground">
            <a href={txUrl(t.tx)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-foreground" aria-label={`Transaction, ${ago(t.time)} ago, on Solscan`}>
              <When time={t.time} /> <ArrowUpRight className="size-3" />
            </a>
          </td>
          <td>
            <div className="flex justify-end max-sm:justify-start">
              <TradeActions trade={t} {...actions} />
            </div>
          </td>
        </motion.tr>
      ))}
    </Table>
  );
}

/** Sheet: compact rows, 4 then View more. */
function SwapList({ trades, ...actions }: Actions & { trades: WalletTrade[] }) {
  const [all, setAll] = useState(false);
  const rows = all ? trades : trades.slice(0, SHEET_ROWS);
  return (
    <>
      <ul className="flex flex-col gap-1">
        {rows.map((t, i) => (
          <li key={`${t.tx}-${t.mint}-${t.side}-${i}`} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-muted/40">
            <TokenLogo symbol={symbolOf(t)} image={t.image} className="size-9 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                <SideBadge side={t.side} /> {symbolOf(t)}
              </p>
              <a href={txUrl(t.tx)} target="_blank" rel="noreferrer" className="block truncate text-xs text-muted-foreground hover:text-foreground">
                {t.usd != null && `${usd(t.usd)} · `}
                <When time={t.time} /> <ArrowUpRight className="inline size-3" />
              </a>
            </div>
            <TradeActions trade={t} {...actions} />
          </li>
        ))}
      </ul>
      {trades.length > SHEET_ROWS && <MoreButton expanded={all} onToggle={() => setAll((a) => !a)} />}
    </>
  );
}
