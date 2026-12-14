"use client";

import { motion } from "motion/react";
import { useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "cn";

import { PORTFOLIO_SERIES, type Range, usd } from "@/lib/mock";

const TICK: Record<Range, Intl.DateTimeFormatOptions> = {
  "1D": { hour: "numeric" },
  "1W": { weekday: "short" },
  "1M": { month: "short", day: "numeric" },
  "1Y": { month: "short" },
};

const fmt = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t).toLocaleString("en-US", o);

export function PortfolioChart() {
  const [range, setRange] = useState<Range>("1D");
  const data = PORTFOLIO_SERIES[range];

  const first = data[0].v;
  const last = data[data.length - 1].v;
  const delta = last - first;
  const up = delta >= 0;
  const color = up ? "var(--gain)" : "var(--destructive)";

  return (
    <div className="flex h-full flex-col gap-4">
      <div>
        <p className="text-4xl font-semibold tracking-tight tabular-nums">{usd(last)}</p>
        <p className={cn("mt-1 text-sm font-medium tabular-nums", up ? "text-gain" : "text-destructive")}>
          {up ? "▲" : "▼"} {usd(Math.abs(delta))} ({Math.abs((delta / first) * 100).toFixed(1)}%)
        </p>
      </div>

      {/* Dotted backdrop; flex-1 so the chart fills the row height set by the actions panel. */}
      <div className="min-h-48 flex-1 bg-[radial-gradient(#d4d4d4_1px,transparent_1px)] bg-size-[18px_18px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="pv-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor={color} stopOpacity={0.15} />
                <stop offset="1" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              tickFormatter={(t) => fmt(t, TICK[range])}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
              minTickGap={48}
            />
            <YAxis hide domain={["dataMin", "dataMax"]} />
            <Tooltip
              cursor={{ stroke: "#d4d4d4", strokeDasharray: "3 3" }}
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-sm">
                    <p className="font-semibold tabular-nums">{usd(payload[0].payload.v)}</p>
                    <p className="text-muted-foreground">
                      {fmt(payload[0].payload.t, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                    </p>
                  </div>
                ) : null
              }
            />
            <Area
              type="linear"
              dataKey="v"
              stroke={color}
              strokeWidth={1.5}
              fill="url(#pv-fill)"
              activeDot={{ r: 4, strokeWidth: 3, stroke: "var(--background)", fill: color }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="inline-flex self-start gap-1 rounded-full border bg-card p-1" role="group" aria-label="Range">
        {(Object.keys(PORTFOLIO_SERIES) as Range[]).map((r) => (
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
