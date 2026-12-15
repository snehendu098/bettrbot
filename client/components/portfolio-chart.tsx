"use client";

import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useEffect, useState } from "react";
import { cn } from "cn";

import { CoinGeckoAttribution } from "@/components/coingecko";
import { ValueArea } from "@/components/value-area";
import { useHoldings, usePortfolio } from "@/hooks/use-data";
import { refreshLive } from "@/hooks/use-live";
import type { PortfolioRange } from "@/lib/api";
import { usd } from "@/lib/format";

const RANGES: PortfolioRange[] = ["1D", "1W", "1M", "1Y"];
const TICK: Record<PortfolioRange, Intl.DateTimeFormatOptions> = {
  "1D": { hour: "numeric" },
  "1W": { weekday: "short" },
  "1M": { month: "short", day: "numeric" },
  "1Y": { month: "short" },
};
const dots = "bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-size-[18px_18px]";

const POLL_MS = 10_000;

/** Tweens the shown dollar amount to each new value (instant under reduced motion). */
function CountUsd({ value }: { value: number }) {
  const reduce = useReducedMotion();
  const shown = useMotionValue(value);
  const text = useTransform(shown, usd);
  useEffect(() => {
    if (reduce) return void shown.set(value);
    const tween = animate(shown, value, { duration: 0.6, ease: "easeOut" });
    return () => tween.stop();
  }, [value, reduce, shown]);
  return <motion.span>{text}</motion.span>;
}

export function PortfolioChart() {
  // The total should feel live: outside transfers emit no event, so poll holdings while visible.
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === "visible" && refreshLive(["holdings"]), POLL_MS);
    return () => clearInterval(id);
  }, []);
  const [range, setRange] = useState<PortfolioRange>("1D");
  const holdings = useHoldings();
  const series = usePortfolio(range);
  const data = series.data ?? [];

  const total = holdings.data?.total_usd;
  const partial = [
    holdings.data?.perps_collateral_usd === null && "perps",
    holdings.data?.predictions_usd === null && "predictions",
  ]
    .filter(Boolean)
    .join(" and ");
  const first = data[0]?.v;
  const delta = total !== undefined && first !== undefined && data.length > 1 ? total - first : undefined;
  const up = (delta ?? 0) >= 0;
  const color = up ? "var(--gain)" : "var(--destructive)";

  const plot = () => {
    if (series.loading) return <div className={cn("h-full animate-pulse rounded-xl bg-muted/60", dots)} />;
    if (series.error)
      return (
        <Overlay>
          Couldn’t load the chart.{" "}
          <button onClick={series.retry} className="cursor-pointer font-medium text-foreground hover:underline">
            Retry
          </button>
        </Overlay>
      );
    if (data.length < 2) return <Overlay>Chart fills in as we record your balance (every 15 min).</Overlay>;
    return (
      <ValueArea data={data} color={color} tick={TICK[range]} />
    );
  };

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="min-h-[68px]">
        {total !== undefined ? (
          <>
            <p className="text-4xl font-semibold tracking-tight tabular-nums">
              <CountUsd value={total} />
            </p>
            {delta !== undefined && first ? (
              <p className={cn("mt-1 text-sm font-medium tabular-nums", up ? "text-gain" : "text-destructive")}>
                {up ? "▲" : "▼"} {usd(Math.abs(delta))} ({Math.abs((delta / first) * 100).toFixed(1)}%)
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">Total balance</p>
            )}
            {partial && (
              <p className="mt-1 text-xs text-muted-foreground">
                Excludes {partial} (couldn’t be read right now)
              </p>
            )}
            <CoinGeckoAttribution variant="compact" label="Prices by" className="mt-1.5" />
          </>
        ) : holdings.error ? (
          <p className="text-sm text-muted-foreground">
            Couldn’t load your balance.{" "}
            <button onClick={holdings.retry} className="cursor-pointer font-medium text-foreground hover:underline">
              Retry
            </button>
          </p>
        ) : (
          <>
            <div className="h-10 w-48 animate-pulse rounded-lg bg-muted" />
            <div className="mt-2 h-4 w-28 animate-pulse rounded bg-muted" />
          </>
        )}
      </div>

      <div className="min-h-48 flex-1">{plot()}</div>

      <div className="inline-flex self-start gap-1 rounded-full border bg-card p-1" role="group" aria-label="Range">
        {RANGES.map((r) => (
          <button
            key={r}
            onClick={() => setRange(r)}
            aria-pressed={r === range}
            className={cn(
              "relative cursor-pointer rounded-full px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
              r === range && "text-foreground",
            )}
          >
            {r === range && (
              <motion.span
                layoutId="range-pill"
                className="absolute inset-0 rounded-full bg-muted"
                transition={{ type: "spring", duration: 0.3, bounce: 0.15 }}
              />
            )}
            <span className="relative">{r}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className={cn("grid h-full place-items-center rounded-xl px-6 text-center text-sm text-muted-foreground", dots)}>
      <p className="rounded-full bg-background/90 px-3 py-1.5">{children}</p>
    </div>
  );
}
