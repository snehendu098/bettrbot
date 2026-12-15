"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { cn } from "cn";

import { AssetAvatar } from "@/components/asset-avatar";
import { CoinGeckoAttribution } from "@/components/coingecko";
import { ConfirmTrade, type TradeIntent } from "@/components/confirm-trade";
import { baseSymbol, PerpSheet, type PerpSheetTarget } from "@/components/perp-sheet";
import { PredictionSheet, predictTitle } from "@/components/prediction-sheet";
import { TokenSheet, type TokenSheetTarget } from "@/components/token-sheet";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Name, Table, td } from "@/components/ui/table";
import { Cmd, Empty, ErrorState, MoreButton, SkeletonRows } from "@/components/ui/states";
import { useHoldings, usePerpAccounts, usePredictPositions } from "@/hooks/use-data";
import { type Holding, type PerpAccount, type PredictPosition, USDC_MINT } from "@/lib/api";
import { BOT_USERNAME } from "@/lib/config";
import { cents, signedUsd, usd } from "@/lib/format";
import { rowIn } from "@/lib/motion";
import { VENUES, venueOf } from "@/lib/venues";

type Tab = "spot" | "perps" | "predictions";

// null = venue unreadable right now; never show it as $0.
const orUnavailable = (n: number | null) => (n === null ? "unavailable" : usd(n));
const tone = (n: number) => (n >= 0 ? "text-gain" : "text-destructive");

const amount = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 6 });
// Whole row opens the token sheet; hover tints the cells (rows can't round their own background).
const clickRow = `${td} cursor-pointer outline-none [&>td]:transition-colors hover:[&>td]:bg-muted/50 focus-visible:[&>td]:bg-muted/50 [&>td:first-child]:rounded-l-xl [&>td:last-child]:rounded-r-xl`;
const rowProps = (open: () => void, label: string) => ({
  onClick: open,
  onKeyDown: (e: React.KeyboardEvent) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open()),
  tabIndex: 0,
  "aria-label": label,
  className: clickRow,
});

/** USDC held as perp collateral, per active venue, shown like a spot row. */
const venueUsdc = (accounts: PerpAccount[]) => accounts.filter((a) => a.status === "active" && a.equity_usd !== null);

/** Rows shown before "View more". */
const ROW_LIMIT = 4;
/** Spot rows: wallet tokens plus USDC held on perp venues. */
const spotCount = (tokens: Holding[], venues: PerpAccount[]) => tokens.length + venues.length;

type SpotTableProps = { tokens: Holding[]; venues: PerpAccount[]; onOpen: (t: TokenSheetTarget) => void; limit?: number };

function SpotTable({ tokens, venues, onOpen, limit }: SpotTableProps) {
  if (!tokens.length && !venues.length)
    return <Empty title="No tokens yet" hint="Deposit SOL or USDC to your bettr wallet to start trading." />;
  const usdc = tokens.find((t) => t.mint === USDC_MINT);

  const tokenRow = (t: Holding, i: number) => (
    <motion.tr
      key={t.mint}
      {...rowIn(i)}
      {...rowProps(
        () =>
          onOpen({ mint: t.mint, symbol: t.symbol, name: t.name, image: t.image, balance: t.balance, position: `You hold ${amount(t.balance)} ${t.symbol} ≈ ${usd(t.value_usd)}` }),
        `${t.name} details`,
      )}
    >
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
        {amount(t.balance)} {t.symbol}
      </td>
      <td className="font-medium">{usd(t.value_usd)}</td>
    </motion.tr>
  );

  const venueRow = (a: PerpAccount, i: number) => {
    const name = `USDC on ${venueOf(a.venue)?.name ?? a.venue}`;
    const equity = a.equity_usd!;
    return (
      <motion.tr
        key={a.venue}
        {...rowIn(i)}
        {...rowProps(
          () =>
            onOpen({
              mint: USDC_MINT,
              symbol: "USDC",
              name: "USD Coin",
              image: usdc?.image,
              position: `${amount(equity)} USDC on ${venueOf(a.venue)?.name ?? a.venue} ≈ ${usd(equity)}${a.available_usd !== null ? ` · available ${usd(a.available_usd)}` : ""}`,
            }),
          `${name} details`,
        )}
      >
        <td>
          <div className="flex items-center gap-3">
            <AssetAvatar tokens={[{ symbol: "USDC", image: usdc?.image }]} venue={a.venue} />
            <Name title={name} detail="Perp collateral" />
          </div>
        </td>
        <td>{usdc ? usd(usdc.price_usd) : ""}</td>
        <td>
          {amount(equity)} USDC
          {a.available_usd !== null && <p className="text-xs text-muted-foreground">available {usd(a.available_usd)}</p>}
        </td>
        <td className="font-medium">{usd(equity)}</td>
      </motion.tr>
    );
  };

  const rows = [
    ...tokens.map((t) => ({ value: t.value_usd, render: (i: number) => tokenRow(t, i) })),
    ...venues.map((a) => ({ value: a.equity_usd!, render: (i: number) => venueRow(a, i) })),
  ]
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
  return <Table head={["Token", "Price", "Balance", "Value"]}>{rows.map((r, i) => r.render(i))}</Table>;
}

/** USDC margin per venue, above the positions: what the bot can trade perps with. */
function Collateral({ accounts, onSetupPhoenix, onTrade }: { accounts: PerpAccount[]; onSetupPhoenix?: () => void; onTrade: (t: PerpSheetTarget) => void }) {
  const phoenix = accounts.find((a) => a.venue === "phoenix");
  const row = "flex items-center gap-3 rounded-2xl bg-muted/60 px-4 py-3";
  return (
    <div className="mb-4 flex flex-col gap-2">
      {accounts
        .filter((a) => a.status === "active")
        .map((a) => {
          const venue = venueOf(a.venue);
          return (
            <div key={a.venue} className={row}>
              <AssetAvatar tokens={[]} venue={a.venue} />
              <Name title={venue?.name ?? a.venue} detail="USDC collateral" />
              <div className="ml-auto text-right tabular-nums">
                <p className="font-medium">{orUnavailable(a.equity_usd)}</p>
                <p className="text-xs text-muted-foreground">available {orUnavailable(a.available_usd)}</p>
              </div>
              <Button size="sm" variant="outline" className="cursor-pointer rounded-full" onClick={() => onTrade({ venue: a.venue, symbol: "SOL" })}>
                Trade
              </Button>
            </div>
          );
        })}
      {phoenix?.status !== "active" && (
        <div className={row}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={VENUES.phoenix.logo} alt="" className="size-10 rounded-full" />
          <Name
            title="Phoenix"
            detail={phoenix?.status === "pending" ? "Setup in progress. Finish it from Deposit." : "Deposit USDC to trade perps."}
          />
          {onSetupPhoenix && (
            <Button size="sm" className="ml-auto cursor-pointer rounded-full" onClick={onSetupPhoenix}>
              {phoenix?.status === "pending" ? "Finish setup" : "Set up Phoenix"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

type PerpsTableProps = {
  accounts: PerpAccount[];
  limit?: number;
  onSetupPhoenix?: () => void;
  onOpen: (t: PerpSheetTarget) => void;
  logo: (venue: PerpAccount["venue"], symbol: string) => string | undefined;
};

function PerpsTable({ accounts, onSetupPhoenix, onOpen, logo, limit }: PerpsTableProps) {
  const rows = accounts
    .flatMap((a) => a.positions.map((p) => ({ ...p, venue: a.venue, image: logo(a.venue, baseSymbol(p.symbol)) })))
    .slice(0, limit);
  const collateral = <Collateral accounts={accounts} onSetupPhoenix={onSetupPhoenix} onTrade={onOpen} />;
  if (!rows.length)
    return (
      <>
        {collateral}
        <Empty title="No open perp positions" hint={<>Tweet <Cmd>@{BOT_USERNAME}</Cmd> to open one.</>} />
      </>
    );
  return (
    <>
    {collateral}
    <Table head={["Market", "Size", "Entry / Mark", "Margin", "uPnL"]}>
      {rows.map((p, i) => {
        const sym = baseSymbol(p.symbol);
        const venue = venueOf(p.venue);
        return (
          <motion.tr
            key={`${p.venue}-${p.symbol}-${p.side}`}
            {...rowIn(i)}
            {...rowProps(() => onOpen({ venue: p.venue, symbol: sym }), `${sym} ${p.side} position`)}
          >
            <td>
              <div className="flex items-center gap-3">
                <AssetAvatar tokens={[{ symbol: sym, image: p.image }]} venue={p.venue} />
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
    </>
  );
}

type PredictionsTableProps = { positions: PredictPosition[]; limit?: number; onOpen: (p: PredictPosition) => void };

function PredictionsTable({ positions: all, limit, onOpen }: PredictionsTableProps) {
  const positions = all.slice(0, limit);
  if (!positions.length)
    return <Empty title="No prediction positions" hint={<>Tweet <Cmd>@{BOT_USERNAME} m y CODE $5</Cmd> (min $5)</>} />;
  return (
    <Table head={["Market", "Contracts", "Avg / Mark", "Value", "PnL"]}>
      {positions.map((p, i) => (
        <motion.tr key={`${p.market_id}-${p.outcome}`} {...rowIn(i)} {...rowProps(() => onOpen(p), `${predictTitle(p)} details`)}>
          <td className="max-w-md">
            <div className="flex items-center gap-3">
              <AssetAvatar tokens={[]} venue="jupiter_predict" />
              <Name
                title={predictTitle(p)}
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

export function Positions({ onSetupPhoenix, onSwap }: { onSetupPhoenix?: () => void; onSwap?: (fromMint: string) => void }) {
  const [tab, setTab] = useState<Tab>("spot");
  const [sheet, setSheet] = useState<TokenSheetTarget | null>(null);
  const [perpSheet, setPerpSheet] = useState<PerpSheetTarget | null>(null);
  const [intent, setIntent] = useState<TradeIntent | null>(null);
  const [predictSheet, setPredictSheet] = useState<PredictPosition | null>(null);
  const [expanded, setExpanded] = useState<Record<Tab, boolean>>({ spot: false, perps: false, predictions: false });
  const limit = expanded[tab] ? undefined : ROW_LIMIT;
  const holdings = useHoldings();
  const perps = usePerpAccounts();
  const predictions = usePredictPositions();

  const counts: Record<Tab, number | undefined> = {
    spot: holdings.data && spotCount(holdings.data.tokens, venueUsdc(perps.data ?? [])),
    perps: perps.data?.reduce((n, a) => n + a.positions.length, 0),
    predictions: predictions.data?.length,
  };
  const label = (t: Tab, name: string) => (
    <>
      {name}
      {counts[t] !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{counts[t]}</span>}
    </>
  );

  // Coin logo for a perp: the spot holding's (SOL is always held), else the venue's images map.
  const perpLogo = (venue: PerpAccount["venue"], symbol: string) =>
    holdings.data?.tokens.find((t) => t.symbol.toUpperCase() === symbol)?.image ??
    perps.data?.find((a) => a.venue === venue)?.images?.[symbol] ??
    undefined;
  const openPerp = (t: PerpSheetTarget) => setPerpSheet({ ...t, image: perpLogo(t.venue, t.symbol) });

  const q = { spot: holdings, perps, predictions }[tab];
  const body = () => {
    if (q.loading) return <SkeletonRows />;
    if (q.error) return <ErrorState what={tab === "spot" ? "balances" : tab} onRetry={q.retry} />;
    if (tab === "spot") return <SpotTable tokens={holdings.data!.tokens} venues={venueUsdc(perps.data ?? [])} onOpen={setSheet} limit={limit} />;
    if (tab === "perps") return <PerpsTable accounts={perps.data!} onSetupPhoenix={onSetupPhoenix} onOpen={openPerp} logo={perpLogo} limit={limit} />;
    return <PredictionsTable positions={predictions.data!} limit={limit} onOpen={setPredictSheet} />;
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
          {!q.loading && !q.error && (counts[tab] ?? 0) > ROW_LIMIT && (
            <MoreButton expanded={expanded[tab]} onToggle={() => setExpanded((e) => ({ ...e, [tab]: !e[tab] }))} />
          )}
          {tab === "spot" && holdings.data && <CoinGeckoAttribution label="Price data by" className="mt-3" />}
        </motion.div>
      </AnimatePresence>
      <PerpSheet target={perpSheet} accounts={perps.data ?? []} onClose={() => setPerpSheet(null)} onTrade={setIntent} />
      <PredictionSheet position={predictSheet} onClose={() => setPredictSheet(null)} onTrade={setIntent} />
      <ConfirmTrade intent={intent} onClose={() => setIntent(null)} />
      <TokenSheet
        target={sheet}
        onClose={() => setSheet(null)}
        onTrade={setIntent}
        onSwap={
          onSwap &&
          ((from) => {
            setSheet(null);
            onSwap(from);
          })
        }
      />
    </section>
  );
}
