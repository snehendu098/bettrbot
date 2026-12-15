// Data for the composer dropdown: lookups (cached per page session), rows for each slot, and the
// local "≈" estimate of a finished command.
import { type ReactNode, useState } from "react";

import { call, type CallError } from "./api";
import jupiter from "./assets/jupiter.png";
import phoenix from "./assets/phoenix.png";
import {
  amountText,
  buyEstimate,
  cents,
  perpEstimate,
  perpLine,
  PREDICT_MIN_USD,
  type Priced,
  qty,
  resolvesLabel,
  sellEstimate,
  stakeEstimate,
  usd,
} from "./estimate";
import { amountOf, type Command, type Context, LEVERAGES, TEMPLATES } from "./parse";
import type { Holdings, Market, PerpMarket, Token } from "./types";
import { cn } from "./ui/cn";
import { Badge } from "./ui/components";

export type Item = {
  id: string;
  /** Inserted in place of the context span. */
  text: string;
  title: string;
  logo?: ReactNode;
  chip?: string;
  subtitle?: ReactNode;
  right?: ReactNode;
  disabled?: boolean;
  tone?: "warning" | "destructive";
};

/** Dropdown header: what's listed, or what to enter next. */
export function slotLabel(ctx: Exclude<Context, { kind: "hint" }>): string {
  if (ctx.kind === "amount")
    return { buy: "Enter amount in SOL", sell: `Enter ${ctx.subject.toUpperCase()} to sell`, margin: "Enter margin in USD", stake: "Enter amount in USD" }[ctx.slot];
  return { template: "commands", token: "tokens", perp: "perp markets", market: "prediction markets", leverage: "Pick leverage" }[ctx.kind];
}

const SOL_MINT = "So11111111111111111111111111111111111111112";
/** SOL is what spot trades are paid in, never the token traded (the server refuses it). */
const isSol = (subject: string) => subject === SOL_MINT || ["SOL", "WSOL"].includes(subject.toUpperCase());

// ---- Lookups, cached for the page session (prices come from the earlier search) ----

const tokens = new Map<string, Token | null>(); // by mint, and by symbol → the first match (what the bot trades)
const markets = new Map<string, Market>();
let perpLoad: Promise<PerpMarket[] | CallError> | null = null;
let held: { at: number; p: Promise<Holdings | CallError> } | null = null;
const HOLDINGS_TTL = 30_000;

const loadPerps = () =>
  (perpLoad ??= call<PerpMarket[]>("/perps/markets").then((r) => {
    if (r.ok) return Array.isArray(r.data) ? r.data : [];
    perpLoad = null; // retry next time
    return r.error;
  }));

const loadHoldings = () => {
  if (!held || Date.now() - held.at > HOLDINGS_TTL)
    held = {
      at: Date.now(),
      p: call<Holdings>("/holdings").then((r) => {
        if (r.ok) return r.data;
        held = null;
        return r.error;
      }),
    };
  return held.p;
};

async function searchTokens(q: string): Promise<Token[] | CallError> {
  const r = await call<Token[]>(`/tokens/search?q=${encodeURIComponent(q)}`);
  if (!r.ok) return r.error;
  const list = (Array.isArray(r.data) ? r.data : []).filter((t) => t.mint !== SOL_MINT).slice(0, 8);
  const seen = new Set<string>();
  for (const t of list) {
    tokens.set(t.mint, t);
    const sym = t.symbol.toUpperCase();
    if (!seen.has(sym)) tokens.set(sym, t);
    seen.add(sym);
  }
  return list;
}

/** The token a command names: cached from the search the user picked it from, else one lookup. */
async function tokenFor(subject: string): Promise<Token | null> {
  const key = subject.length > 20 ? subject : subject.toUpperCase();
  if (!tokens.has(key) && key.length <= 20) {
    await searchTokens(key);
    if (!tokens.has(key)) tokens.set(key, null); // don't look it up again
  }
  return tokens.get(key) ?? null;
}

/** What the user holds of `subject`, priced in SOL; null when not held. */
async function holdingOf(subject: string) {
  const h = await loadHoldings();
  if (typeof h === "string") return h;
  const s = subject.toUpperCase();
  const mine = h.tokens.find((t) => t.mint === subject || t.symbol.toUpperCase() === s);
  if (!mine || mine.balance <= 0) return null;
  const solUsd = h.tokens.find((t) => t.mint === SOL_MINT)?.price_usd;
  const priced: Priced = { symbol: mine.symbol, price_usd: mine.price_usd || null, price_sol: solUsd && mine.price_usd ? mine.price_usd / solUsd : null };
  return { ...mine, priced };
}

// ---- Logos ----

function Monogram({ label, className }: { label: string; className?: string }) {
  return <span className={cn("grid size-8 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-bold", className)}>{label.slice(0, 3)}</span>;
}

function TokenLogo({ src, label }: { src: string | null; label: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <Monogram label={label} />;
  return <img src={src} alt="" className="size-8 shrink-0 rounded-full bg-muted object-cover" onError={() => setBroken(true)} />;
}

const PerpLogo = ({ coin }: { coin: string }) => (
  <span className="relative shrink-0">
    <Monogram label={coin} />
    <img src={phoenix} alt="Phoenix" title="Phoenix" className="absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full ring-2 ring-background" />
  </span>
);

const JupiterLogo = () => <img src={jupiter} alt="Jupiter" title="Jupiter" className="size-8 shrink-0 rounded-full" />;

const muted = (s: string) => <span className="text-[13px] text-muted-foreground">{s}</span>;

// ---- Rows per context ----

/** The typed amount first (if it's a number), then the presets it doesn't duplicate. */
function amounts(q: string, presets: number[], presetText: (n: number) => string) {
  const typed = amountOf(q);
  return [
    ...(typed !== null ? [{ n: typed, text: q.trim(), typed: true }] : []),
    ...presets.filter((n) => n !== typed).map((n) => ({ n, text: presetText(n), typed: false })),
  ];
}

export async function suggest(ctx: Exclude<Context, { kind: "hint" }>): Promise<Item[] | CallError> {
  switch (ctx.kind) {
    case "template":
      return TEMPLATES.filter((t) => t.insert.startsWith(ctx.q)).map((t) => ({ id: t.insert, title: t.label, right: <Badge>{t.example}</Badge>, text: t.insert }));

    case "token": {
      const list = await searchTokens(ctx.q);
      if (typeof list === "string") return list;
      // The bot trades the FIRST match for a symbol; for any other match insert the mint so the trade is exact.
      const seen = new Set<string>();
      return list.map((t) => {
        const sym = t.symbol.toUpperCase();
        const first = !seen.has(sym);
        seen.add(sym);
        return {
          id: t.mint,
          title: t.symbol,
          subtitle: `${t.name ? `${t.name} · ` : ""}${t.mint.slice(0, 4)}…${t.mint.slice(-4)}`,
          logo: <TokenLogo src={t.image} label={t.symbol} />,
          right: muted(`${t.price_usd ? `${usd(t.price_usd)} · ` : ""}${usd(t.liquidity_usd)} liq`),
          text: `${first ? t.symbol : t.mint} `,
        };
      });
    }

    case "perp": {
      const list = await loadPerps();
      if (typeof list === "string") return list;
      return list
        .filter((m) => m.symbol.startsWith(ctx.q))
        .slice(0, 8)
        .map((m) => ({
          id: m.symbol,
          title: m.symbol,
          subtitle: `Phoenix${m.max_leverage ? ` · up to ${m.max_leverage}x` : ""}`,
          logo: <PerpLogo coin={m.symbol} />,
          right: m.price !== null && muted(usd(m.price)),
          text: `${m.symbol} `,
        }));
    }

    case "leverage": {
      const list = await loadPerps();
      if (typeof list === "string") return list;
      const market = list.find((m) => m.symbol === ctx.symbol) ?? null;
      const max = market?.max_leverage ?? 100; // unknown → let the server judge
      const typed = /^(\d{1,3})x?$/.exec(ctx.q)?.[1];
      const t = typed ? Number(typed) : null;
      const levs = [...(t && !LEVERAGES.includes(t) ? [t] : []), ...LEVERAGES.filter((x) => x <= max && (!typed || `${x}`.startsWith(typed)))];
      return levs.map((x) => {
        const over = x > max;
        const e = ctx.margin !== null ? perpEstimate(ctx.margin, x, ctx.side, market) : null;
        const tooSmall = !!e?.tooSmall;
        return {
          id: `${x}x`,
          title: `${x}x`,
          subtitle: over ? `${ctx.symbol} allows up to ${max}x` : e ? `${perpLine(e, ctx.symbol)}${tooSmall ? " · below Phoenix minimum" : ""}` : "leverage",
          disabled: over || tooSmall,
          tone: over || tooSmall ? ("destructive" as const) : undefined,
          text: `${x}x `,
        };
      });
    }

    case "market": {
      const r = await call<Market[]>(`/predict/search?q=${encodeURIComponent(ctx.q)}`);
      if (!r.ok) return r.error;
      return (Array.isArray(r.data) ? r.data.slice(0, 8) : []).map((m) => {
        markets.set(m.code, m);
        const outcome = m.title.trim() !== m.event_title.trim() ? m.title : null;
        return {
          id: m.code,
          title: m.event_title || m.title,
          logo: <JupiterLogo />,
          subtitle: (
            <span className="flex min-w-0 items-center gap-1.5">
              {outcome && <span className="truncate font-semibold text-foreground">{outcome}</span>}
              <Badge className="bg-foreground text-background">{m.code}</Badge>
              <span className="shrink-0">{resolvesLabel(m.closes_at)}</span>
            </span>
          ),
          right: (
            <span className="flex shrink-0 gap-2 text-[13px] font-semibold">
              <span className="text-success">Yes {cents(m.yes_price)}</span>
              <span className="text-destructive">No {cents(m.no_price)}</span>
            </span>
          ),
          text: `${m.code} `,
        };
      });
    }

    case "amount":
      return amountItems(ctx);
  }
}

async function amountItems(ctx: Extract<Context, { kind: "amount" }>): Promise<Item[] | CallError> {
  const subject = ctx.subject.toUpperCase();
  if ((ctx.slot === "buy" || ctx.slot === "sell") && isSol(ctx.subject))
    return [{ id: "sol", title: "SOL is what you trade with", subtitle: "Pick another token, e.g. BONK", text: "", disabled: true }];
  switch (ctx.slot) {
    case "buy": {
      const t = await tokenFor(ctx.subject);
      return amounts(ctx.q, [0.01, 0.05, 0.1, 0.25], String).map(({ n, text }) => ({
        id: `a:${text}`,
        title: `${qty(n)} SOL`,
        subtitle: buyEstimate(n, t) ?? undefined,
        text: `${text} `,
      }));
    }
    case "sell": {
      const h = await holdingOf(ctx.subject);
      if (typeof h === "string") return h;
      if (!h) return [{ id: "none", title: `You don’t hold ${subject}`, text: "", disabled: true }];
      const sym = h.symbol;
      const typed = amountOf(ctx.q);
      const rows: Item[] = [];
      if (typed !== null) {
        const over = typed > h.balance;
        rows.push({
          id: `a:${ctx.q}`,
          title: `${qty(typed)} ${sym}`,
          subtitle: over ? `More than you hold (${qty(h.balance)})` : (sellEstimate(typed, h.priced) ?? undefined),
          tone: over ? "warning" : undefined,
          text: `${ctx.q.trim()} `,
        });
      }
      for (const [label, f] of [["25%", 0.25], ["50%", 0.5], ["Max", 1]] as const) {
        const n = Number(amountText(h.balance * f, h.decimals));
        if (n > 0) rows.push({ id: `p:${label}`, title: `${label} · ${qty(n)} ${sym}`, subtitle: sellEstimate(n, h.priced) ?? undefined, text: `${amountText(n, h.decimals)} ` });
      }
      return rows;
    }
    case "margin":
      return amounts(ctx.q, [10, 20, 50, 100], String).map(({ n, text }) => ({ id: `a:${text}`, title: `${usd(n)} margin`, text: `${text} ` }));
    case "stake": {
      const market = markets.get(subject) ?? null;
      return amounts(ctx.q, [5, 10, 25, 50], (n) => `$${n}`).map(({ n, text }) => {
        const low = n < PREDICT_MIN_USD;
        return {
          id: `a:${text}`,
          title: usd(n),
          subtitle: low ? `min ${usd(PREDICT_MIN_USD)}` : (stakeEstimate(n, ctx.side ?? "y", market) ?? undefined),
          disabled: low,
          tone: low ? ("destructive" as const) : undefined,
          text: `${text} `,
        };
      });
    }
  }
}

// ---- Estimate of a finished command (shown before the server's verdict) ----

export type Estimate = { text: string; warn?: string };

export async function estimateCommand(cmd: Command): Promise<Estimate | null> {
  switch (cmd.kind) {
    case "spot": {
      if (isSol(cmd.subject)) return null; // the server's reply explains
      if (cmd.verb === "b") {
        const e = buyEstimate(cmd.amount, await tokenFor(cmd.subject));
        return e ? { text: `${qty(cmd.amount)} SOL ${e}` } : null;
      }
      const h = await holdingOf(cmd.subject);
      if (typeof h === "string") return null;
      if (!h) return { text: "", warn: `You don’t hold ${cmd.subject.toUpperCase()}` };
      const e = sellEstimate(cmd.amount, h.priced);
      return { text: `${qty(cmd.amount)} ${h.symbol}${e ? ` ${e}` : ""}`, warn: cmd.amount > h.balance ? `More than you hold (${qty(h.balance)})` : undefined };
    }
    case "perp": {
      const list = await loadPerps();
      const market = typeof list === "string" ? null : (list.find((m) => m.symbol === cmd.coin) ?? null);
      const e = perpEstimate(cmd.margin, cmd.lev, cmd.side, market);
      return { text: `${usd(cmd.margin)} × ${cmd.lev}x · ${perpLine(e, cmd.coin)}`, warn: e.tooSmall ? "Below Phoenix minimum" : undefined };
    }
    case "predict": {
      if (cmd.usd < PREDICT_MIN_USD) return { text: "", warn: `min ${usd(PREDICT_MIN_USD)}` };
      const e = stakeEstimate(cmd.usd, cmd.side, markets.get(cmd.code) ?? null);
      return e ? { text: `${usd(cmd.usd)} ${e}` } : null;
    }
    default:
      return null;
  }
}
