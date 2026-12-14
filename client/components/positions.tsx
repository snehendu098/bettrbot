"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { cn } from "cn";

import { AssetAvatar } from "@/components/asset-avatar";
import { Segmented } from "@/components/ui/segmented";
import { usePositions } from "@/hooks/use-positions";
import type { PerpAccount, PredictPosition } from "@/lib/api";
import { BOT_USERNAME } from "@/lib/config";
import { rowIn } from "@/lib/motion";
import { TOKENS, usd, type Venue, VENUES } from "@/lib/mock";

type Tab = "spot" | "perps" | "predictions";

const th = "[&>th]:bg-neutral-100 [&>th]:px-4 [&>th]:py-3 [&>th]:font-normal [&>th:first-child]:rounded-l-xl [&>th:first-child]:text-left [&>th:last-child]:rounded-r-xl [&>th]:text-right";
const td = "[&>td]:px-4 [&>td]:py-3 [&>td]:text-right [&>td:first-child]:text-left";
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${usd(Math.abs(n))}`;
const tone = (n: number) => (n >= 0 ? "text-gain" : "text-destructive");
const cents = (p: number) => `${Math.round(p * 100)}¢`;
const baseSymbol = (s: string) => s.split(/[-/]/)[0].toUpperCase();

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-muted-foreground">
          <tr className={th}>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">{children}</tbody>
      </table>
    </div>
  );
}

function Name({ title, detail }: { title: React.ReactNode; detail: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-medium">{title}</p>
      <p className="text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function Note({ children, onRetry }: { children: React.ReactNode; onRetry?: () => void }) {
  return (
    <div className="py-10 text-center text-sm text-muted-foreground">
      {children}
      {onRetry && (
        <button onClick={onRetry} className="ml-2 cursor-pointer font-medium text-foreground underline-offset-4 hover:underline">
          Retry
        </button>
      )}
    </div>
  );
}

function Skeleton() {
  return (
    <div className="flex flex-col gap-3 py-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3 px-4">
          <div className="size-10 animate-pulse rounded-full bg-neutral-100" />
          <div className="h-4 flex-1 animate-pulse rounded bg-neutral-100" />
        </div>
      ))}
    </div>
  );
}

function SpotTable() {
  return (
    <Table head={["Token", "Price", "Balance", "Value"]}>
      {TOKENS.map((t, i) => (
        <motion.tr key={t.symbol} {...rowIn(i)} className={td}>
          <td>
            <div className="flex items-center gap-3">
              <AssetAvatar tokens={[t.symbol]} />
              <Name title={t.name} detail={t.symbol} />
            </div>
          </td>
          <td>
            {usd(t.price)}
            <p className={cn("text-xs", tone(t.change))}>
              {t.change >= 0 ? "+" : ""}
              {t.change}%
            </p>
          </td>
          <td>
            {t.balance.toLocaleString()} {t.symbol}
          </td>
          <td className="font-medium">{usd(t.price * t.balance)}</td>
        </motion.tr>
      ))}
    </Table>
  );
}

function PerpsTable({ accounts }: { accounts: PerpAccount[] }) {
  const rows = accounts.flatMap((a) => a.positions.map((p) => ({ ...p, venue: a.venue })));
  if (!rows.length) return <Note>No open perp positions. Tweet @{BOT_USERNAME} to open one.</Note>;
  return (
    <Table head={["Market", "Size", "Entry / Mark", "Margin", "uPnL"]}>
      {rows.map((p, i) => {
        const sym = baseSymbol(p.symbol);
        const venue = p.venue in VENUES ? (p.venue as Venue) : undefined;
        return (
          <motion.tr key={`${p.venue}-${p.symbol}-${p.side}`} {...rowIn(i)} className={td}>
            <td>
              <div className="flex items-center gap-3">
                <AssetAvatar tokens={[sym]} venue={venue} />
                <Name
                  title={
                    <>
                      <span className={p.side === "long" ? "text-gain" : "text-destructive"}>
                        {p.side === "long" ? "Long" : "Short"}
                      </span>{" "}
                      {sym}
                    </>
                  }
                  detail={`${venue ? VENUES[venue].name : p.venue}${p.liqPx ? ` · liq ${usd(p.liqPx)}` : ""}`}
                />
              </div>
            </td>
            <td>
              {usd(p.size * p.mark)}
              <p className="text-xs text-muted-foreground">
                {p.size.toLocaleString()} {sym}
              </p>
            </td>
            <td>
              {usd(p.entry)}
              <p className="text-xs text-muted-foreground">{usd(p.mark)}</p>
            </td>
            <td>{usd(p.margin)}</td>
            <td className={cn("font-medium", tone(p.uPnl))}>{signed(p.uPnl)}</td>
          </motion.tr>
        );
      })}
    </Table>
  );
}

function PredictionsTable({ positions }: { positions: PredictPosition[] }) {
  if (!positions.length)
    return (
      <Note>
        No prediction positions. Tweet <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">@{BOT_USERNAME} m y CODE $5</code>
      </Note>
    );
  return (
    <Table head={["Market", "Contracts", "Avg / Mark", "Value", "PnL"]}>
      {positions.map((p, i) => (
        <motion.tr key={`${p.market_id}-${p.outcome}`} {...rowIn(i)} className={td}>
          <td className="max-w-md">
            <div className="flex items-center gap-3">
              <AssetAvatar tokens={[]} venue="jupiter" />
              <Name
                title={p.title ?? `Market ${p.market_id.slice(0, 8)}…`}
                detail={
                  <span className="flex items-center gap-1.5">
                    <span className={cn("font-medium", p.outcome === "yes" ? "text-gain" : "text-destructive")}>
                      {p.outcome === "yes" ? "Yes" : "No"}
                    </span>
                    {p.code && <span className="rounded bg-brand px-1.5 font-mono text-[10px] text-white">{p.code}</span>}
                    {p.claimable && <span className="text-gain">· Won, auto-claiming</span>}
                    {!p.claimable && p.market_status && p.market_status !== "open" && <span>· {p.market_status}</span>}
                  </span>
                }
              />
            </div>
          </td>
          <td>{p.contracts.toLocaleString()}</td>
          <td>
            {cents(p.avg_price)}
            <p className="text-xs text-muted-foreground">{cents(p.mark_price)}</p>
          </td>
          <td className="font-medium">{usd(p.value_usd)}</td>
          <td className={cn("font-medium", tone(p.pnl_usd))}>{signed(p.pnl_usd)}</td>
        </motion.tr>
      ))}
    </Table>
  );
}

export function Positions() {
  const [tab, setTab] = useState<Tab>("spot");
  const { loading, perps, predictions, retry } = usePositions();

  const perpCount = perps.data?.reduce((n, a) => n + a.positions.length, 0);
  const counts: Record<Tab, number | undefined> = {
    spot: TOKENS.length,
    perps: perpCount,
    predictions: predictions.data?.length,
  };
  const label = (t: Tab, name: string) => (
    <>
      {name}
      {counts[t] !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{counts[t]}</span>}
    </>
  );

  const body = () => {
    if (tab === "spot") return <SpotTable />;
    if (loading) return <Skeleton />;
    const slice = tab === "perps" ? perps : predictions;
    if (slice.error) return <Note onRetry={retry}>Couldn’t load {tab}.</Note>;
    return tab === "perps" ? <PerpsTable accounts={perps.data ?? []} /> : <PredictionsTable positions={predictions.data ?? []} />;
  };

  return (
    <section aria-labelledby="positions-h">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="positions-h" className="text-lg font-semibold">
            Positions
          </h2>
          <p className="text-sm text-muted-foreground">Spot balances, perps and prediction markets</p>
        </div>
        <Segmented
          className="w-full sm:w-auto"
          value={tab}
          onChange={setTab}
          options={[
            { value: "spot", label: label("spot", "Spot") },
            { value: "perps", label: label("perps", "Perps") },
            { value: "predictions", label: label("predictions", "Predictions") },
          ]}
        />
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${tab}-${loading}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
        >
          {body()}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
