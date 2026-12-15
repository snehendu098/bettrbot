"use client";

// Perp market sheet: live Phoenix chart with position/order lines, close 25/50/100%, TP/SL, a new
// order form (market or limit) and resting orders. Every action goes through ConfirmTrade.
import { usePrivy } from "@privy-io/react-auth";
import { useMemo, useRef, useState } from "react";
import { cn } from "cn";

import { AssetAvatar } from "@/components/asset-avatar";
import { CoinGeckoAttribution } from "@/components/coingecko";
import { CandleChart, type LimitPick } from "@/components/chart/candle-chart";
import { orderLines, restingLimits, tpsl } from "@/components/chart/order-lines";
import { perpSource } from "@/components/chart/sources";
import type { TradeIntent } from "@/components/confirm-trade";
import { Button } from "@/components/ui/button";
import { NumberField } from "@/components/ui/number-field";
import { Segmented } from "@/components/ui/segmented";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useApi } from "@/hooks/use-api";
import { usePhone } from "@/hooks/use-phone";
import { api, type PerpAccount, type PerpVenue } from "@/lib/api";
import { num, perpCancel, perpClose, perpOpen, perpTpsl, positive } from "@/lib/commands";
import { signedUsd, usd } from "@/lib/format";
import { venueOf } from "@/lib/venues";

/** `image`: the coin logo, resolved by the opener (spot holding, else the venue's images map). */
export type PerpSheetTarget = { venue: PerpVenue; symbol: string; image?: string | null };

export const baseSymbol = (s: string) => s.split(/[-/]/)[0].toUpperCase();
const price = (n: number) => (n >= 1 ? n.toFixed(2) : n.toPrecision(4));
const tone = (n: number) => (n >= 0 ? "text-gain" : "text-destructive");

type Props = { target: PerpSheetTarget | null; accounts: PerpAccount[]; onClose: () => void; onTrade: (intent: TradeIntent) => void };

export function PerpSheet({ target: open, accounts, onClose, onTrade }: Props) {
  // Keep the last market on screen while the sheet animates out.
  const [last, setLast] = useState(open);
  if (open && open !== last) setLast(open);
  const target = open ?? last;
  const phone = usePhone();
  // Focus the sheet itself on open, not its first button (which would show a focus ring).
  const popup = useRef<HTMLDivElement>(null);
  return (
    <Sheet open={!!open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        ref={popup}
        initialFocus={popup}
        side={phone ? "bottom" : "right"}
        className={cn(
          "gap-0 overflow-x-hidden overflow-y-auto p-0 outline-none",
          phone ? "max-h-[92dvh] rounded-t-3xl" : "w-full sm:max-w-lg",
        )}
      >
        {target && <Body key={`${target.venue}-${target.symbol}`} target={target} account={accounts.find((a) => a.venue === target.venue)} onTrade={onTrade} />}
      </SheetContent>
    </Sheet>
  );
}

function Body({ target, account, onTrade }: { target: PerpSheetTarget; account?: PerpAccount; onTrade: (intent: TradeIntent) => void }) {
  const { getAccessToken } = usePrivy();
  const { venue, symbol } = target;
  const source = useMemo(() => perpSource(getAccessToken, venue, symbol), [getAccessToken, venue, symbol]);
  const position = account?.positions.find((p) => baseSymbol(p.symbol) === symbol);
  const orders = useMemo(() => (account?.open_orders ?? []).filter((o) => baseSymbol(o.symbol) === symbol), [account, symbol]);
  const [liveMark, setLiveMark] = useState<number>();
  const mark = liveMark ?? position?.mark;
  const [pick, setPick] = useState<LimitPick | null>(null);

  const venueName = venueOf(venue)?.name ?? venue;
  const sign = position?.side === "short" ? -1 : 1;
  const uPnl = position && mark !== undefined ? (mark - position.entry) * position.size * sign : position?.uPnl;
  const limits = restingLimits(orders);

  return (
    <div className="flex flex-col gap-5 p-5 pb-6">
      {/* Header */}
      <div className="flex items-center gap-3 pr-8">
        <AssetAvatar tokens={[{ symbol, image: target.image ?? account?.images?.[symbol] }]} venue={venue} />
        <div className="min-w-0">
          <SheetTitle className="truncate text-base font-semibold">{symbol} perpetual</SheetTitle>
          <SheetDescription className="text-xs">{venueName} · USDC margin</SheetDescription>
        </div>
      </div>
      <div className="flex items-baseline gap-2">
        {mark !== undefined ? (
          <span className="text-3xl font-semibold tracking-tight tabular-nums">{usd(mark)}</span>
        ) : (
          <span className="h-9 w-32 animate-pulse rounded-lg bg-muted" />
        )}
        <span className="text-xs text-muted-foreground">mark{liveMark !== undefined && " · live"}</span>
      </div>

      <MarketStats venue={venue} symbol={symbol} />

      {position && (
        <dl className="grid grid-cols-3 gap-2 text-sm">
          {(
            [
              ["Position", <span key="p" className={position.side === "long" ? "text-gain" : "text-destructive"}>{position.side === "long" ? "Long" : "Short"} {num(position.size)}</span>],
              ["uPnL", uPnl !== undefined && <span key="u" className={tone(uPnl)}>{signedUsd(uPnl)}</span>],
              ["Margin", usd(position.margin)],
              ["Entry", usd(position.entry)],
              ["Liq. price", position.liqPx ? usd(position.liqPx) : "—"],
              ["Size", mark !== undefined ? usd(position.size * mark) : "—"],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="rounded-xl bg-muted/60 px-3 py-2">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <CandleChart
        source={source}
        onMark={setLiveMark}
        last={mark}
        onPickLimit={setPick}
        lines={(c) => orderLines(position, orders, { entry: c.muted, liq: c.downColor, tp: c.upColor, sl: c.warn, limit: c.accent }, price)}
      />

      {position && (
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">Close position</h3>
          <div className="grid grid-cols-3 gap-2">
            {([25, 50, 100] as const).map((pct) => (
              <Button
                key={pct}
                variant={pct === 100 ? "destructive" : "outline"}
                className="h-10 cursor-pointer rounded-xl"
                onClick={() => onTrade({ command: perpClose(symbol, pct), title: pct === 100 ? `Close ${symbol} position` : `Close ${pct}% of ${symbol}` })}
              >
                {pct === 100 ? "Close all" : `${pct}%`}
              </Button>
            ))}
          </div>
          <TpslForm key={JSON.stringify(tpsl(position, orders))} symbol={symbol} current={tpsl(position, orders)} onTrade={onTrade} />
        </section>
      )}

      <OrderForm key={pick ? `${pick.side}${pick.price}` : "form"} symbol={symbol} mark={mark} pick={pick} onTrade={onTrade} />

      {limits.length > 0 && (
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Open orders</h3>
            <Button variant="ghost" size="sm" className="cursor-pointer text-destructive" onClick={() => onTrade({ command: perpCancel(symbol), title: `Cancel ${symbol} orders` })}>
              Cancel all
            </Button>
          </div>
          <ul className="flex flex-col gap-1.5 text-sm">
            {limits.map((o) => (
              <li key={o.venueOrderId} className="flex items-center justify-between rounded-xl bg-muted/60 px-3 py-2 tabular-nums">
                <span className={o.side === "buy" ? "text-gain" : "text-destructive"}>{o.side === "buy" ? "Buy" : "Sell"} {num(o.size)} {symbol}</span>
                <span>@ {usd(o.price!)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function TpslForm({ symbol, current, onTrade }: { symbol: string; current: { tp?: number; sl?: number }; onTrade: (i: TradeIntent) => void }) {
  const [tp, setTp] = useState(current.tp !== undefined ? num(current.tp) : "");
  const [sl, setSl] = useState(current.sl !== undefined ? num(current.sl) : "");
  const command = perpTpsl(symbol, positive(tp), positive(sl));
  return (
    <div className="flex items-end gap-2">
      <NumberField label="Take profit" prefix="$" value={tp} onChange={setTp} placeholder="—" className="flex-1" />
      <NumberField label="Stop loss" prefix="$" value={sl} onChange={setSl} placeholder="—" className="flex-1" />
      <Button
        variant="outline"
        className="h-10 cursor-pointer rounded-xl"
        disabled={!command}
        onClick={() => command && onTrade({ command, title: `Set ${symbol} TP/SL` })}
      >
        Set
      </Button>
    </div>
  );
}

function OrderForm({ symbol, mark, pick, onTrade }: { symbol: string; mark?: number; pick: LimitPick | null; onTrade: (i: TradeIntent) => void }) {
  const [side, setSide] = useState<"long" | "short">(pick?.side === "sell" ? "short" : "long");
  const [type, setType] = useState<"market" | "limit">(pick ? "limit" : "market");
  const [margin, setMargin] = useState("5");
  const [leverage, setLeverage] = useState("3");
  const [limit, setLimit] = useState(pick ? price(pick.price) : "");
  const [tp, setTp] = useState("");
  const [sl, setSl] = useState("");

  const m = positive(margin);
  const lev = positive(leverage);
  const lim = type === "limit" ? positive(limit) : undefined;
  const ready = m !== undefined && lev !== undefined && (type === "market" || lim !== undefined);
  const at = lim ?? mark;
  const notional = m !== undefined && lev !== undefined ? m * lev : undefined;

  const submit = () =>
    ready &&
    onTrade({
      command: perpOpen({ side, symbol, margin: m, leverage: lev, limit: lim, tp: positive(tp), sl: positive(sl) }),
      title: `${type === "limit" ? "Limit " : ""}${side === "long" ? "Long" : "Short"} ${symbol}`,
    });

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">New order</h3>
      <div className="flex gap-2">
        <Segmented
          className="flex-1"
          value={side}
          onChange={setSide}
          options={[
            { value: "long", label: <span className={side === "long" ? "text-gain" : undefined}>Long</span> },
            { value: "short", label: <span className={side === "short" ? "text-destructive" : undefined}>Short</span> },
          ]}
        />
        <Segmented
          className="flex-1"
          value={type}
          onChange={setType}
          options={[
            { value: "market", label: "Market" },
            { value: "limit", label: "Limit" },
          ]}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <NumberField label="Margin" prefix="$" value={margin} onChange={setMargin} />
        <NumberField label="Leverage" suffix="x" value={leverage} onChange={setLeverage} />
        {type === "limit" && <NumberField label="Limit price" prefix="$" value={limit} onChange={setLimit} className="col-span-2" />}
        <NumberField label="Take profit (optional)" prefix="$" value={tp} onChange={setTp} placeholder="—" />
        <NumberField label="Stop loss (optional)" prefix="$" value={sl} onChange={setSl} placeholder="—" />
      </div>
      {notional !== undefined && (
        <p className="text-xs text-muted-foreground tabular-nums">
          ≈ {usd(notional)} position{at ? ` · ${num(Number((notional / at).toPrecision(3)))} ${symbol}` : ""}
        </p>
      )}
      <Button
        className={cn("h-11 cursor-pointer rounded-xl text-white", side === "long" ? "bg-gain hover:bg-gain/90" : "bg-destructive hover:bg-destructive/90")}
        disabled={!ready}
        onClick={submit}
      >
        {type === "limit" ? "Place limit " : ""}
        {side === "long" ? "Long" : "Short"} {symbol}
      </Button>
    </section>
  );
}

const compactUsd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2 });

/** Funding, open interest and 24h volume from CoinGecko's derivatives tickers. Hidden when it has none (404). */
function MarketStats({ venue, symbol }: { venue: PerpVenue; symbol: string }) {
  const { data, loading } = useApi(`perp-stats:${venue}:${symbol}`, (t) => api.perpStats(t, venue, symbol));
  if (!loading && !data) return null;
  const tiles: [string, React.ReactNode][] = [
    // The funding period isn't stated by CoinGecko, so no "/8h".
    ["Funding", data?.funding_rate_pct != null && `${data.funding_rate_pct.toFixed(4)}%`],
    ["Open interest", data?.open_interest_usd != null && compactUsd(data.open_interest_usd)],
    ["24h volume", data?.volume_24h_usd != null && compactUsd(data.volume_24h_usd)],
  ];
  return (
    <div className="-mt-2 flex flex-col gap-1.5">
      <dl className="grid grid-cols-3 gap-2 text-sm">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-muted/60 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 font-medium tabular-nums">{loading ? <span className="block h-5 w-14 animate-pulse rounded bg-muted" /> : value || "—"}</dd>
          </div>
        ))}
      </dl>
      <CoinGeckoAttribution variant="compact" label="Data:" className="self-end" />
    </div>
  );
}
