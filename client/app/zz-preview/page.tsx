"use client";
// TEMP preview route (deleted after check).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { CandleChart, type LimitPick } from "@/components/chart/candle-chart";
import { orderLines } from "@/components/chart/order-lines";
import type { CandleSource } from "@/components/chart/provider";
import { ConfirmTrade, type TradeIntent } from "@/components/confirm-trade";
import { PerpSheet, type PerpSheetTarget } from "@/components/perp-sheet";
import { TokenSheet, type TokenSheetTarget } from "@/components/token-sheet";
import type { Candle, PerpAccount } from "@/lib/api";

const now = Math.floor(Date.now() / 1000);
const fake: CandleSource = {
  key: "fake-SOL",
  tick: 0.01,
  history: async (interval) => {
    const s = { "1m": 60, "5m": 300, "1h": 3600, "1d": 86400 }[interval];
    (window as unknown as { calls: string[] }).calls = [...((window as unknown as { calls?: string[] }).calls ?? []), interval];
    let p = 56;
    return Array.from({ length: 300 }, (_, i): Candle => {
      const o = p;
      p = Math.max(40, p + Math.sin(i / 7) * 0.3 + (Math.random() - 0.5) * 0.4);
      return { time: Math.floor(now / s) * s - (299 - i) * s, open: o, high: Math.max(o, p) + 0.1, low: Math.min(o, p) - 0.1, close: p, volume: 100 + i };
    });
  },
  stream: (interval, onEvent, signal) =>
    new Promise<void>((resolve) => {
      let p = 56.5;
      const t = setInterval(() => {
        p += (Math.random() - 0.5) * 0.2;
        onEvent({ type: "mark", symbol: "SOL", price: Number(p.toFixed(2)) });
      }, 300);
      signal.addEventListener("abort", () => (clearInterval(t), resolve()));
    }),
};

const account: PerpAccount = {
  venue: "phoenix", status: "active", delegate: "x", equity_usd: 30, available_usd: 18,
  positions: [{ symbol: "SOL", side: "long", size: 0.27, entry: 55.2, mark: 56.4, uPnl: 0.32, margin: 5, liqPx: 38.1 }],
  open_orders: [
    { symbol: "SOL", side: "sell", size: 0.27, status: "open", orderType: "take_profit_market", triggerPrice: 60, venueOrderId: "tp" },
    { symbol: "SOL", side: "buy", price: 52.5, size: 0.2, status: "open", orderType: "limit", venueOrderId: "o1" },
  ],
  images: {},
};

export default function Preview() {
  const [mounted, setMounted] = useState(false);
  const [mark, setMark] = useState<number>();
  const [pick, setPick] = useState<LimitPick | null>(null);
  const [perp, setPerp] = useState<PerpSheetTarget | null>(null);
  const [intent, setIntent] = useState<TradeIntent | null>(null);
  const [tok, setTok] = useState<TokenSheetTarget | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[40] overflow-auto bg-background p-6">
      <div className="max-w-xl">
        <p id="mark">{mark ?? "-"}</p>
        <p id="pick">{pick ? `${pick.side}@${pick.price.toFixed(2)}` : "-"}</p>
        <CandleChart
          source={fake}
          onMark={setMark}
          last={mark}
          onPickLimit={setPick}
          lines={(c) => orderLines(account.positions[0], account.open_orders!, { entry: c.muted, liq: c.downColor, tp: c.upColor, sl: c.warn, limit: c.accent }, (n) => n.toFixed(2))}
        />
        <button id="perp" onClick={() => setPerp({ venue: "phoenix", symbol: "SOL" })}>open perp</button>
        <button id="tok" onClick={() => setTok({ mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbol: "BONK", name: "Bonk", balance: 1200000, position: "You hold 1.2M BONK" })}>tok</button>
        <button id="confirm" onClick={() => setIntent({ command: "p c SOL 50%", title: "Close 50% of SOL" })}>confirm</button>
      </div>
      <PerpSheet target={perp} accounts={[account]} onClose={() => setPerp(null)} onTrade={setIntent} />
      <TokenSheet target={tok} onClose={() => setTok(null)} onTrade={setIntent} />
      <ConfirmTrade intent={intent} onClose={() => setIntent(null)} />
    </div>,
    document.body,
  );
}
