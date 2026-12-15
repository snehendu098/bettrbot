import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import { call, type CallError, errorText } from "./api";
import phoenix from "./assets/phoenix.png";
import { qty } from "./estimate";
import { BOT } from "./parse";
import type { Holding, Holdings, Msg, Status, XTheme } from "./types";
import { CoinGeckoAttribution } from "./ui/coingecko";
import { Badge, Button, Skeleton } from "./ui/components";
import { ThemeRoot } from "./ui/mount";

declare const __CSS__: string;
declare const __CLIENT_URL__: string;

const sheet = new CSSStyleSheet();
sheet.replaceSync(__CSS__);
document.adoptedStyleSheets = [sheet];

const send = <T,>(msg: Msg) => chrome.runtime.sendMessage(msg) as Promise<T>;
const systemTheme = (): XTheme => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

const COMMANDS = [
  ["s b BONK 0.1", "buy with SOL"],
  ["p l SOL 10 5x", "perp long"],
  ["m y bitcoin…", "pick a market"],
];

function Popup() {
  const [status, setStatus] = useState<Status | null>(null);
  const [theme, setTheme] = useState<XTheme>(systemTheme);

  useEffect(() => {
    chrome.storage.local.get("theme").then(({ theme }) => theme && setTheme(theme as XTheme));
    const refresh = () => send<Status>({ type: "status" }).then(setStatus);
    refresh();
    chrome.storage.session.onChanged.addListener(refresh); // token arriving while open
    return () => chrome.storage.session.onChanged.removeListener(refresh);
  }, []);

  const label = !status ? "Checking…" : status.connected ? "Connected" : status.needsReconnect ? "Session expired" : "Not connected";
  const dot = status?.connected ? "bg-success" : status?.needsReconnect ? "bg-destructive" : "bg-muted-foreground";

  return (
    <ThemeRoot theme={theme} className="flex w-[320px] flex-col gap-4 bg-background p-5 text-[15px]">
      <header className="flex items-center gap-2">
        <img src="icon-48.png" alt="" className="size-7 rounded-lg" />
        <span className="text-xl font-extrabold tracking-tight">bettr</span>
      </header>

      <div className="flex items-center gap-2 rounded-card bg-muted px-4 py-3 font-bold" role="status">
        <span className={`size-2 rounded-full ${dot}`} />
        {label}
      </div>

      {status?.connected && <Balances />}

      <div className="flex flex-col gap-2 text-[14px] text-muted-foreground">
        <p>
          Type <span className="font-bold text-primary">@{BOT}</span> in any post. bettr suggests tokens, perps and markets, and previews the bot’s reply before you post.
        </p>
        <ul className="flex flex-col gap-1.5">
          {COMMANDS.map(([cmd, what]) => (
            <li key={cmd} className="flex items-center justify-between">
              <Badge>{cmd}</Badge>
              <span className="text-[13px]">{what}</span>
            </li>
          ))}
        </ul>
      </div>

      {status && !status.connected && (
        <Button
          onClick={async () => {
            await send({ type: "connect" });
            window.close();
          }}
        >
          {status.needsReconnect ? "Reconnect" : "Connect bettr"}
        </Button>
      )}
      {status?.connected && (
        <Button variant="ghost" size="sm" onClick={async () => setStatus(await send<Status>({ type: "disconnect" }))}>
          Disconnect
        </Button>
      )}
      <CoinGeckoAttribution variant="compact" label="Prices by" className="self-center" />
    </ThemeRoot>
  );
}

const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const money = (n: number) => `$${n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Wallet SOL/USDC, Phoenix collateral and the total, from GET /holdings (refreshed on open). */
function Balances() {
  const [state, setState] = useState<{ data?: Holdings; error?: CallError; loading: boolean }>({ loading: true });
  const load = () => {
    setState((s) => ({ ...s, loading: true }));
    call<Holdings>("/holdings").then((r) => setState(r.ok ? { data: r.data, loading: false } : { error: r.error, loading: false }));
  };
  useEffect(load, []);

  const { data, error, loading } = state;
  const token = (mint: string) => data?.tokens.find((t) => t.mint === mint);
  const perps = data?.perps_collateral_usd;
  return (
    <section aria-label="Balances" aria-busy={loading} className="flex flex-col gap-2.5 rounded-card border border-border px-4 py-3">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-bold text-muted-foreground">Balances</span>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          aria-label="Refresh balances"
          className="grid size-7 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground disabled:cursor-default"
        >
          <svg viewBox="0 0 24 24" className={`size-4 ${loading ? "animate-spin" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
            <path d="M21 3v5h-5" />
          </svg>
        </button>
      </div>
      {error && !data ? (
        <p className="flex items-center justify-between text-[14px] text-muted-foreground">
          {error === "network" ? "Couldn’t load balances" : errorText[error]}
          <Button variant="ghost" size="xs" onClick={load}>
            Retry
          </Button>
        </p>
      ) : !data ? (
        <div className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-2.5">
              <Skeleton className="size-6 rounded-full" />
              <Skeleton className="h-3.5 flex-1" />
              <Skeleton className="h-3.5 w-14" />
            </div>
          ))}
        </div>
      ) : (
        <ul className="flex flex-col gap-2 text-[14px]">
          <TokenRow symbol="SOL" holding={token(SOL_MINT)} />
          <TokenRow symbol="USDC" holding={token(USDC_MINT)} />
          <li className="flex items-center gap-2.5">
            <img src={phoenix} alt="" className="size-6 rounded-full" />
            <span className="flex-1 font-semibold">Phoenix</span>
            {perps == null ? (
              <span className="text-muted-foreground">unavailable</span>
            ) : perps === 0 ? (
              <span className="text-muted-foreground">
                $0.00 ·{" "}
                <a href={__CLIENT_URL__} target="_blank" rel="noreferrer" className="font-semibold text-primary hover:underline">
                  Set up in bettr
                </a>
              </span>
            ) : (
              <span className="font-semibold tabular-nums">{money(perps)}</span>
            )}
          </li>
          <li className="mt-1 flex items-center justify-between border-t border-border pt-2.5">
            <span className="font-bold">Total</span>
            <span className="font-bold tabular-nums">{money(data.total_usd)}</span>
          </li>
        </ul>
      )}
    </section>
  );
}

function TokenRow({ symbol, holding }: { symbol: string; holding?: Holding }) {
  const [broken, setBroken] = useState(false);
  return (
    <li className="flex items-center gap-2.5">
      {holding?.image && !broken ? (
        <img src={holding.image} alt="" className="size-6 rounded-full bg-muted object-cover" onError={() => setBroken(true)} />
      ) : (
        <span className="grid size-6 place-items-center rounded-full bg-muted text-[9px] font-bold">{symbol.slice(0, 3)}</span>
      )}
      <span className="flex-1 font-semibold">{symbol}</span>
      <span className="tabular-nums">{qty(holding?.balance ?? 0)}</span>
      <span className="w-16 text-right text-muted-foreground tabular-nums">≈ {money(holding?.value_usd ?? 0)}</span>
    </li>
  );
}

createRoot(document.getElementById("root")!).render(<Popup />);
