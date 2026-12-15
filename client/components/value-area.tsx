"use client";

import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { usd } from "@/lib/format";

const fmt = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t).toLocaleString("en-US", o);

/** The app's area chart (portfolio value, token price): `t` in ms, `v` in USD. */
export function ValueArea({ data, color, tick }: { data: { t: number; v: number }[]; color: string; tick: Intl.DateTimeFormatOptions }) {
  const fill = `fill-${color.replace(/\W/g, "")}`;
  return (
    <ResponsiveContainer width="100%" height="100%">
      {/* No keyboard layer: it grabbed initial focus in sheets (outline + stray tooltip). */}
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer={false}>
        <defs>
          <linearGradient id={fill} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity={0.15} />
            <stop offset="1" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis
          dataKey="t"
          type="number"
          scale="time"
          domain={["dataMin", "dataMax"]}
          tickFormatter={(t) => fmt(t, tick)}
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
          minTickGap={48}
        />
        <YAxis hide domain={["dataMin", "dataMax"]} />
        <Tooltip
          cursor={{ stroke: "var(--border)", strokeDasharray: "3 3" }}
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
          fill={`url(#${fill})`}
          activeDot={{ r: 4, strokeWidth: 3, stroke: "var(--background)", fill: color }}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
