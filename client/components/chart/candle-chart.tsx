"use client";

// Candlestick chart (Vela) over a CandleSource, with order lines, an OHLC legend, an interval picker
// and right-click → limit price. Ported from desk's ChartPane, trimmed to what bettr needs.
import type { DataWindowReadout, Vela } from "@luxalgo/vela";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";

import { INTERVALS, type Timeframe } from "./candles";
import type { ChartLine } from "./order-lines";
import { candleProvider, type CandleSource } from "./provider";

const PROVIDER = "bettr";
// Vela's attribution mark must stay (license); shrink and soften it, full on hover.
const CONTAINER = "h-full w-full [&_.vela-attribution]:opacity-40! [&_.vela-attribution:hover]:opacity-100! [&_.vela-attribution_svg]:h-3.5!";
const BARS = 500;

// Vela needs hex: app tokens (gain, destructive, neutral greys) per theme.
export const CHART_COLORS = {
  light: { background: "#ffffff", textColor: "#737373", gridColor: "#f2f2f2", borderColor: "#e5e5e5", upColor: "#16a34a", downColor: "#e7000b", muted: "#a3a3a3", accent: "#2563eb", warn: "#d97706" },
  dark: { background: "#171717", textColor: "#a3a3a3", gridColor: "#232323", borderColor: "#2e2e2e", upColor: "#22c55e", downColor: "#ff6467", muted: "#a3a3a3", accent: "#60a5fa", warn: "#f59e0b" },
};
type Palette = (typeof CHART_COLORS)["light"];

const velaTheme = (p: Palette, fontFamily: string) => ({
  background: p.background,
  textColor: p.textColor,
  gridColor: p.gridColor,
  borderColor: p.borderColor,
  upColor: p.upColor,
  downColor: p.downColor,
  fontFamily,
});

export type LimitPick = { side: "buy" | "sell"; price: number };

type Props = {
  source: CandleSource;
  /** Lines to draw, built from the palette (so they follow the theme). */
  lines?: (p: Palette) => ChartLine[];
  /** Live mark from the stream. */
  onMark?: (price: number) => void;
  /** Right-click a price → "Limit buy/sell @ price". */
  onPickLimit?: (pick: LimitPick) => void;
  /** Last price, to order the limit menu (below → buy first). */
  last?: number;
  /** Shown before the OHLC values, e.g. "Yes price". */
  legend?: string;
  className?: string;
};

export function CandleChart({ source, lines, onMark, onPickLimit, last, legend, className }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<Vela | null>(null);
  const intervals = INTERVALS.filter((i) => !source.intervals || source.intervals.includes(i.interval));
  const [timeframe, setTimeframe] = useState<Timeframe>(INTERVALS.find((i) => i.interval === (source.initial ?? "5m"))!.timeframe);
  const [menu, setMenu] = useState<{ x: number; y: number; price: number } | null>(null);
  const crosshairPrice = useRef<number | null>(null);
  const { resolvedTheme } = useTheme();
  const palette = CHART_COLORS[resolvedTheme === "dark" ? "dark" : "light"];
  const latest = useRef({ onMark, source, palette, timeframe });
  useEffect(() => {
    latest.current = { onMark, source, palette, timeframe };
  });

  // Created once per source (parents key the chart by source.key). Vela touches `window`, so it
  // loads client-side only.
  useEffect(() => {
    let alive = true;
    let c: Vela | null = null;
    let offMove: (() => void) | undefined;
    void import("@luxalgo/vela").then(({ Vela }) => {
      if (!alive || !containerRef.current) return;
      const { source, palette, timeframe } = latest.current;
      const font = getComputedStyle(containerRef.current).fontFamily;
      c = new Vela(containerRef.current, {
        symbol: `${PROVIDER}:${source.key}`,
        timeframe,
        live: true,
        bars: BARS,
        theme: velaTheme(palette, font),
        drawings: { toolbar: false },
        formatters: { price: (v, ctx) => source.format?.(v) ?? ctx.fallback() },
      });
      const chart = c;
      void chart.data.registerProvider(
        PROVIDER,
        candleProvider(source, {
          onMark: (p) => latest.current.onMark?.(p),
          reload: () => void chart.setMarket({ timeframe: latest.current.timeframe, force: true }),
        }),
      );
      offMove = chart.renderer.onCrosshairMove((e) => {
        crosshairPrice.current = e.paneKind === "study" ? null : e.price;
      });
      void chart.ready().then(() => {
        if (!alive) return;
        chart.renderer.set({ countdown: false, indicatorValues: false, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
        chart.renderer.applyConfig({ layout: { fontFamily: font, fontSize: 11 }, crosshair: { style: "dashed", width: 1 }, margins: { top: 15 } });
        // Small chart: no volume overlay under the candles (it collides with the OHLC legend).
        chart.indicators().find((h) => h.nativeType === "volume")?.remove();
        setChart(chart);
      });
    });
    return () => {
      alive = false;
      offMove?.();
      c?.destroy();
      setChart(null);
    };
  }, []);

  useEffect(() => {
    if (chart && chart.market.timeframe !== timeframe) void chart.setMarket({ timeframe });
  }, [chart, timeframe]);

  // Vela re-measures only on window resize; sheets and drawers size the box while animating in.
  useEffect(() => {
    const el = containerRef.current;
    if (!chart || !el) return;
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [chart]);

  useEffect(() => {
    if (chart && containerRef.current) chart.setTheme(velaTheme(palette, getComputedStyle(containerRef.current).fontFamily));
  }, [chart, palette]);

  useHorizontalLines(chart, lines?.(palette) ?? []);

  const openMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const price = crosshairPrice.current;
    if (!onPickLimit || price === null || !containerRef.current?.contains(e.target as Node)) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    setMenu({ x: e.clientX - rect.left, y: e.clientY - rect.top, price });
  };

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="relative h-64 overflow-hidden rounded-xl border sm:h-72" onContextMenu={openMenu}>
        {/* Wheel and drag zoom/pan the chart, never the page. */}
        <div ref={containerRef} className={CONTAINER} data-lenis-prevent />
        {!chart && <div className="absolute inset-0 animate-pulse bg-muted" />}
        <OhlcLegend chart={chart} label={legend} />
        {menu && onPickLimit && (
          <LimitMenu
            at={menu}
            last={last}
            onPick={(side) => {
              onPickLimit({ side, price: menu.price });
              setMenu(null);
            }}
            onClose={() => setMenu(null)}
          />
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex gap-1 rounded-full border bg-card p-1" role="group" aria-label="Candle interval">
          {intervals.map((i) => (
            <button
              key={i.timeframe}
              onClick={() => setTimeframe(i.timeframe)}
              aria-pressed={i.timeframe === timeframe}
              className={cn(
                "cursor-pointer rounded-full px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
                i.timeframe === timeframe && "bg-muted text-foreground",
              )}
            >
              {i.label}
            </button>
          ))}
        </div>
        {onPickLimit && <span className="hidden whitespace-nowrap text-xs text-muted-foreground sm:inline">Right-click: limit at price</span>}
      </div>
    </div>
  );
}

/** Host lines as locked hlines on Vela's drawings layer; re-added if the user deletes one. */
function useHorizontalLines(chart: Vela | null, lines: ChartLine[]) {
  const placed = useRef(new Map<string, { drawingId: string; line: ChartLine }>());
  const wanted = useRef(lines);
  const sync = useRef<(() => void) | null>(null);
  const key = JSON.stringify(lines);
  useEffect(() => {
    wanted.current = lines;
    sync.current?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the lines' content
  }, [key]);

  useEffect(() => {
    if (!chart?.drawings.supported) return;
    const drawings = chart.drawings;
    const look = (l: ChartLine) => ({
      anchors: [{ time: Date.now(), price: l.price }],
      style: { lineColor: l.color, lineWidth: 1, lineStyle: l.dashed ? ("dashed" as const) : ("solid" as const) },
      text: { value: l.label, color: l.color, size: "small" as const, hAlign: "right" as const, vAlign: "center" as const, place: "end" as const },
    });
    const map = placed.current;
    const reconcile = () => {
      const next = new Map(wanted.current.map((l) => [l.id, l]));
      for (const [id, p] of map) {
        if (next.has(id)) continue;
        map.delete(id);
        drawings.remove(p.drawingId);
      }
      for (const line of next.values()) {
        const p = map.get(line.id);
        if (!p) {
          const d = drawings.add("hline", look(line));
          if (!d) continue;
          drawings.lock(d.id, true);
          map.set(line.id, { drawingId: d.id, line });
        } else if (JSON.stringify(p.line) !== JSON.stringify(line)) {
          drawings.update(p.drawingId, look(line));
          p.line = line;
        }
      }
    };
    const offRemoved = chart.on("drawing:removed", ({ id }: { id: string }) => {
      const entry = [...map].find(([, p]) => p.drawingId === id);
      if (!entry) return;
      map.delete(entry[0]);
      reconcile();
    });
    sync.current = reconcile;
    reconcile();
    return () => {
      offRemoved();
      sync.current = null;
      drawings.removeMany([...map.values()].map((p) => p.drawingId));
      map.clear();
    };
  }, [chart]);
}

/** O H L C of the hovered bar (latest bar off the plot), from Vela's data-window readout. */
function OhlcLegend({ chart, label }: { chart: Vela | null; label?: string }) {
  const [readout, setReadout] = useState<DataWindowReadout | null>(null);
  useEffect(() => {
    if (!chart) return;
    const read = () => setReadout(chart.renderer.dataWindowReadout());
    const off = chart.renderer.onCrosshairMove(read);
    const tick = setInterval(read, 1000); // the live bar moves with the cursor away
    return () => {
      off();
      clearInterval(tick);
    };
  }, [chart]);
  const ohlc = readout?.ohlc;
  if (!ohlc) return null;
  const tone = ohlc.up ? "text-gain" : "text-destructive";
  return (
    <div className="pointer-events-none absolute left-2.5 top-1.5 z-10 flex gap-2 font-mono text-[11px] tabular-nums">
      {label && <span className="font-sans font-medium text-foreground">{label}</span>}
      {(
        [
          ["O", ohlc.o],
          ["H", ohlc.h],
          ["L", ohlc.l],
          ["C", ohlc.c],
        ] as const
      ).map(([k, v]) => (
        <span key={k}>
          <span className="text-muted-foreground">{k}</span> <span className={tone}>{v}</span>
        </span>
      ))}
    </div>
  );
}

/** Below the last price a buy rests, above it a sell: that one comes first. */
function LimitMenu({ at, last, onPick, onClose }: { at: { x: number; y: number; price: number }; last?: number; onPick: (side: "buy" | "sell") => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector("button")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    addEventListener("keydown", onKey);
    addEventListener("pointerdown", onDown, true);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("pointerdown", onDown, true);
    };
  }, [onClose]);
  const sides: ("buy" | "sell")[] = last !== undefined && at.price > last ? ["sell", "buy"] : ["buy", "sell"];
  const price = at.price.toFixed(at.price >= 1 ? 2 : 6);
  return (
    <div ref={ref} role="menu" style={{ left: at.x, top: at.y }} className="absolute z-20 flex min-w-40 flex-col rounded-xl border bg-popover p-1 text-sm shadow-lg">
      {sides.map((side) => (
        <button
          key={side}
          role="menuitem"
          onClick={() => onPick(side)}
          className="cursor-pointer rounded-lg px-3 py-1.5 text-left outline-none hover:bg-muted focus-visible:bg-muted"
        >
          Limit {side === "buy" ? "long" : "short"} @ <span className="tabular-nums">{price}</span>
        </button>
      ))}
    </div>
  );
}
