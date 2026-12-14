"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { cn } from "cn";

import { AssetAvatar } from "@/components/asset-avatar";
import { Segmented } from "@/components/ui/segmented";
import { Name, Table, td } from "@/components/ui/table";
import { Cmd, Empty, ErrorState, SkeletonRows } from "@/components/ui/states";
import { useHoldings, usePerpAccounts, usePredictPositions } from "@/hooks/use-data";
import type { Holding, PerpAccount, PredictPosition } from "@/lib/api";
import { BOT_USERNAME } from "@/lib/config";
import { cents, signedUsd, usd } from "@/lib/format";
import { rowIn } from "@/lib/motion";
import { venueOf } from "@/lib/venues";

type Tab = "spot" | "perps" | "predictions";

// null = venue unreadable right now; never show it as $0.
const orUnavailable = (n: number | null) => (n === null ? "unavailable" : usd(n));
const tone = (n: number) => (n >= 0 ? "text-gain" : "text-destructive");
const baseSymbol = (s: string) => s.split(/[-/]/)[0].toUpperCase();

function SpotTable({ tokens }: { tokens: Holding[] }) {
  if (!tokens.length)
    return <Empty title="No tokens yet" hint="Deposit SOL or USDC to your bettr wallet to start trading." />;
  return (
    <Table head={["Token", "Price", "Balance", "Value"]}>
      {tokens.map((t, i) => (
        <motion.tr key={t.mint} {...rowIn(i)} className={td}>
          <td>
            <div className="flex items-center gap-3">
              <AssetAvatar tokens={[t]} />
              <Name title={t.name} detail={t.symbol} />
            </div>
          </td>
          <td>
            {usd(t.price_usd)}
            {t.change_24h !== null && (
              <p className={cn("text-xs", tone(t.change_24h))}>
                {t.change_24h >= 0 ? "+" : ""}
                {t.change_24h.toFixed(1)}%
              </p>
            )}
          </td>
          <td>
            {t.balance.toLocaleString(undefined, { maximumFractionDigits: 6 })} {t.symbol}
          </td>
          <td className="font-medium">{usd(t.value_usd)}</td>
        </motion.tr>
      ))}
    </Table>
  );
}

function PerpsTable({ accounts }: { accounts: PerpAccount[] }) {
  const rows = accounts.flatMap((a) => a.positions.map((p) => ({ ...p, venue: a.venue })));
  if (!rows.length)
    return <Empty title="No open perp positions" hint={<>Tweet <Cmd>@{BOT_USERNAME}</Cmd> to open one.</>} />;
  return (
    <Table head={["Market", "Size", "Entry / Mark", "Margin", "uPnL"]}>
      {rows.map((p, i) => {
        const sym = baseSymbol(p.symbol);
        const venue = venueOf(p.venue);
        return (
          <motion.tr key={`${p.venue}-${p.symbol}-${p.side}`} {...rowIn(i)} className={td}>
            <td>
              <div className="flex items-center gap-3">
                <AssetAvatar tokens={[{ symbol: sym }]} venue={p.venue} />
                <Name
                  title={
                    <>
                      <span className={p.side === "long" ? "text-gain" : "text-destructive"}>
                        {p.side === "long" ? "Long" : "Short"}
                      </span>{" "}
                      {sym}
                    </>
                  }
                  detail={`${venue ? venue.name : p.venue}${p.liqPx ? ` · liq ${usd(p.liqPx)}` : ""}`}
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
            <td className={cn("font-medium", tone(p.uPnl))}>{signedUsd(p.uPnl)}</td>
          </motion.tr>
        );
      })}
    </Table>
  );
}

function PredictionsTable({ positions }: { positions: PredictPosition[] }) {
  if (!positions.length)
    return <Empty title="No prediction positions" hint={<>Tweet <Cmd>@{BOT_USERNAME} m y CODE $5</Cmd> (min $5)</>} />;
  return (
    <Table head={["Market", "Contracts", "Avg / Mark", "Value", "PnL"]}>
      {positions.map((p, i) => (
        <motion.tr key={`${p.market_id}-${p.outcome}`} {...rowIn(i)} className={td}>
          <td className="max-w-md">
            <div className="flex items-center gap-3">
              <AssetAvatar tokens={[]} venue="jupiter_predict" />
              <Name
                title={p.title ?? `Market ${p.market_id.slice(0, 8)}…`}
                detail={
                  <span className="flex items-center gap-1.5">
                    <span className={cn("font-medium", p.outcome === "yes" ? "text-gain" : "text-destructive")}>
                      {p.outcome === "yes" ? "Yes" : "No"}
                    </span>
                    {p.code && <span className="rounded bg-primary px-1.5 font-mono text-[10px] text-primary-foreground">{p.code}</span>}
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
          <td className={cn("font-medium", tone(p.pnl_usd))}>{signedUsd(p.pnl_usd)}</td>
        </motion.tr>
      ))}
    </Table>
  );
}

export function Positions() {
  const [tab, setTab] = useState<Tab>("spot");
  const holdings = useHoldings();
  const perps = usePerpAccounts();
  const predictions = usePredictPositions();

  const counts: Record<Tab, number | undefined> = {
    spot: holdings.data?.tokens.length,
    perps: perps.data?.reduce((n, a) => n + a.positions.length, 0),
    predictions: predictions.data?.length,
  };
  const label = (t: Tab, name: string) => (
    <>
      {name}
      {counts[t] !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{counts[t]}</span>}
    </>
  );

  const q = { spot: holdings, perps, predictions }[tab];
  const body = () => {
    if (q.loading) return <SkeletonRows />;
    if (q.error) return <ErrorState what={tab === "spot" ? "balances" : tab} onRetry={q.retry} />;
    if (tab === "spot") return <SpotTable tokens={holdings.data!.tokens} />;
    if (tab === "perps") return <PerpsTable accounts={perps.data!} />;
    return <PredictionsTable positions={predictions.data!} />;
  };

  return (
    <section aria-labelledby="positions-h">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="positions-h" className="text-lg font-semibold">
            Positions
          </h2>
          <p className="text-sm text-muted-foreground tabular-nums">
            {holdings.data
              ? `Perps ${orUnavailable(holdings.data.perps_collateral_usd)} · Predictions ${orUnavailable(holdings.data.predictions_usd)}`
              : "Spot balances, perps and prediction markets"}
          </p>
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
          key={`${tab}-${q.loading}-${Boolean(q.error)}`}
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
