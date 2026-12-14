// Composer co-pilot: autocomplete for every @bettrbot0 command, plus a live preview of the bot's reply.
// It only edits the draft; nothing here trades.
import { useEffect, useRef, useState } from "react";

import { call, type CallError, errorText, send } from "./api";
import { anchors, type Editor, editorOf, readEditor, replaceText } from "./editor";
import { type Context, isComplete, LEVERAGES, parseContext, TEMPLATES } from "./parse";
import type { Market, PerpMarket, Preview, Token } from "./types";
import { cn } from "./ui/cn";
import { Badge, Button, Card, Command, CommandItem, CommandList, Skeleton } from "./ui/components";

declare const __CLIENT_URL__: string;

type Item = { id: string; title: string; subtitle?: string; right?: React.ReactNode; image?: string | null; badge?: string; text: string };
type Suggest = { items: Item[]; loading: boolean; error?: CallError };
type PreviewState = { loading: boolean; data?: Preview; error?: CallError };

const SEARCH_MS = 250;
const PREVIEW_MS = 600;
const cents = (p: number) => `${Math.round(p * 100)}¢`;
const price = (n: number) => (n >= 1 ? `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : `$${n.toPrecision(3)}`);

// Perp markets change rarely: fetch once per page session, filter locally.
let perpMarkets: Promise<PerpMarket[] | CallError> | null = null;
const loadPerps = () =>
  (perpMarkets ??= call<PerpMarket[]>("/perps/markets").then((r) => {
    if (r.ok) return Array.isArray(r.data) ? r.data : [];
    perpMarkets = null; // retry next time
    return r.error;
  }));

async function suggest(ctx: Exclude<Context, { kind: "hint" }>): Promise<Item[] | CallError> {
  const at = (text: string) => text; // items carry the inserted text; span comes from ctx
  switch (ctx.kind) {
    case "template":
      return TEMPLATES.filter((t) => t.insert.startsWith(ctx.q)).map((t) => ({
        id: t.insert,
        title: t.label,
        right: <Badge>{t.example}</Badge>,
        text: at(t.insert),
      }));
    case "token": {
      const r = await call<Token[]>(`/tokens/search?q=${encodeURIComponent(ctx.q)}`);
      if (!r.ok) return r.error;
      const tokens = Array.isArray(r.data) ? r.data.slice(0, 8) : [];
      // The bot trades the FIRST match for a symbol; for any other match insert the mint so the trade is exact.
      const seen = new Set<string>();
      return tokens.map((t) => {
        const sym = t.symbol.toUpperCase();
        const first = !seen.has(sym);
        seen.add(sym);
        return {
          id: t.mint,
          title: t.symbol,
          subtitle: `${t.name ? `${t.name} · ` : ""}${t.mint.slice(0, 4)}…${t.mint.slice(-4)}`,
          image: t.image,
          right: <span className="text-[13px] text-muted-foreground">${Intl.NumberFormat("en", { notation: "compact" }).format(t.liquidity_usd)} liq</span>,
          text: `${first ? t.symbol : t.mint} `,
        };
      });
    }
    case "perp":
    case "leverage": {
      const markets = await loadPerps();
      if (typeof markets === "string") return markets;
      if (ctx.kind === "perp")
        return markets
          .filter((m) => m.symbol.startsWith(ctx.q))
          .slice(0, 8)
          .map((m) => ({
            id: m.symbol,
            title: m.symbol,
            subtitle: m.max_leverage ? `Up to ${m.max_leverage}x` : undefined,
            right: m.price !== null && <span className="text-[13px] text-muted-foreground">{price(m.price)}</span>,
            text: `${m.symbol} `,
          }));
      const max = markets.find((m) => m.symbol === ctx.symbol)?.max_leverage ?? 100; // unknown → let the server judge
      return LEVERAGES.filter((x) => x <= max && `${x}x`.startsWith(ctx.q)).map((x) => ({ id: `${x}x`, title: `${x}x`, subtitle: "leverage", text: `${x}x ` }));
    }
    case "market": {
      const r = await call<Market[]>(`/predict/search?q=${encodeURIComponent(ctx.q)}`);
      if (!r.ok) return r.error;
      return (Array.isArray(r.data) ? r.data.slice(0, 8) : []).map((m) => ({
        id: m.code,
        title: m.title,
        subtitle: m.event_title,
        badge: m.code,
        right: (
          <span className="flex gap-2 text-[13px] font-semibold">
            <span className="text-success">Yes {cents(m.yes_price)}</span>
            <span className="text-destructive">No {cents(m.no_price)}</span>
          </span>
        ),
        text: `${m.code} `,
      }));
    }
  }
}

export function Composer() {
  const editorRef = useRef<Editor | null>(null);
  const [ctx, setCtx] = useState<Context | null>(null);
  const [full, setFull] = useState("");
  const [, setTick] = useState(0); // re-measure anchors
  const [list, setList] = useState<Suggest>({ items: [], loading: false });
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);

  const ctxKey = ctx && ctx.kind !== "hint" ? `${ctx.kind}:${ctx.start}:${ctx.q}` : null;
  const open = !!ctx && ctxKey !== dismissed && (ctx.kind === "hint" ? !isComplete(full) : list.loading || !!list.error || list.items.length > 0);
  const hasItems = open && ctx?.kind !== "hint" && list.items.length > 0;

  // Track the focused compose box.
  useEffect(() => {
    const sync = (e?: Event) => {
      const editor = editorOf(e?.target as Node) ?? editorOf(document.activeElement) ?? editorOf(getSelection()?.anchorNode);
      if (!editor || editor !== document.activeElement && !editor.contains(document.activeElement)) {
        if (!editorOf(document.activeElement)) {
          editorRef.current = null;
          setCtx(null);
          setFull("");
        }
        return;
      }
      editorRef.current = editor;
      const read = readEditor(editor);
      setCtx(read ? parseContext(read.before) : null);
      setFull(read?.full ?? "");
      setTick((t) => t + 1);
    };
    const remeasure = () => editorRef.current && setTick((t) => t + 1);
    // X's editor may cancel beforeinput, so also follow the caret (selectionchange) and keys.
    document.addEventListener("input", sync, true);
    document.addEventListener("selectionchange", sync);
    document.addEventListener("keyup", sync, true);
    document.addEventListener("focusin", sync, true);
    const blur = () => setTimeout(sync, 100);
    document.addEventListener("focusout", blur, true);
    addEventListener("scroll", remeasure, true);
    addEventListener("resize", remeasure);
    return () => {
      document.removeEventListener("input", sync, true);
      document.removeEventListener("selectionchange", sync);
      document.removeEventListener("keyup", sync, true);
      document.removeEventListener("focusin", sync, true);
      document.removeEventListener("focusout", blur, true);
      removeEventListener("scroll", remeasure, true);
      removeEventListener("resize", remeasure);
    };
  }, []);

  // Suggestions for the current context (debounced; stale results dropped).
  useEffect(() => {
    if (!ctx || ctx.kind === "hint") return setList({ items: [], loading: false });
    let live = true;
    const instant = ctx.kind === "template" || ctx.kind === "leverage" || ctx.kind === "perp";
    if (!instant) setList((l) => ({ ...l, loading: true, error: undefined }));
    const run = () =>
      suggest(ctx).then((r) => {
        if (!live) return;
        setActive(0);
        setList(typeof r === "string" ? { items: [], loading: false, error: r } : { items: r, loading: false });
      });
    const t = setTimeout(run, instant ? 0 : SEARCH_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctxKey]);

  // Live preview of the bot's reply once the draft holds a complete command.
  useEffect(() => {
    if (!isComplete(full) || full.length > 280) return setPreview(null);
    let live = true;
    setPreview((p) => ({ loading: true, data: p?.data }));
    const t = setTimeout(async () => {
      const r = await call<Preview>("/preview", { method: "POST", body: { text: full }, key: "preview" });
      if (!live || (!r.ok && r.error === "aborted")) return;
      setPreview(r.ok ? { loading: false, data: r.data } : { loading: false, error: r.error });
    }, PREVIEW_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [full]);

  const pick = (i: number) => {
    const item = list.items[i];
    const editor = editorRef.current;
    if (!item || !editor || !ctx || ctx.kind === "hint") return;
    replaceText(editor, ctx.start, ctx.end, item.text);
  };

  // Keyboard: ↑ ↓ Enter Tab Esc, captured before X's editor sees them.
  const keys = useRef({ hasItems, open, pick, n: list.items.length, ctxKey });
  keys.current = { hasItems, open, pick, n: list.items.length, ctxKey };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current;
      if (!k.open || !editorOf(e.target as Node)) return;
      if (e.key === "Escape") return (e.preventDefault(), e.stopImmediatePropagation(), setDismissed(k.ctxKey));
      if (!k.hasItems) return;
      const fns: Record<string, () => void> = {
        ArrowDown: () => setActive((a) => (a + 1) % k.n),
        ArrowUp: () => setActive((a) => (a - 1 + k.n) % k.n),
        Enter: () => setActive((a) => (k.pick(a), a)),
        Tab: () => setActive((a) => (k.pick(a), a)),
      };
      const fn = fns[e.key];
      if (!fn || e.isComposing) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      fn();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  const editor = editorRef.current;
  if (!editor || !document.contains(editor)) return null;
  const a = anchors(editor);
  const showPreview = !!preview && !hasItems;
  const left = Math.min(Math.max(8, a.toolbar.left), innerWidth - a.width - 8);

  return (
    <>
      {open && ctx && (
        <Card
          className="fixed z-[2147483647] w-[min(420px,calc(100vw-16px))] overflow-hidden p-0"
          style={{ top: Math.min(a.text.bottom + 6, innerHeight - 120), left: Math.min(Math.max(8, a.text.left - 12), innerWidth - 428) }}
          onMouseDown={(e) => e.preventDefault()} // keep focus and caret in the compose box
        >
          <div className="flex items-center gap-1.5 px-4 pt-2.5 pb-1 text-[13px] text-muted-foreground">
            <b className="text-foreground">bettr</b>
            {ctx.kind === "hint" ? "next" : ctx.kind === "template" ? "commands" : ctx.kind === "market" ? "prediction markets" : ctx.kind === "leverage" ? "leverage" : ctx.kind === "perp" ? "perp markets" : "tokens"}
          </div>
          {ctx.kind === "hint" ? (
            <p className="px-4 pb-3 text-[15px]">{ctx.text}</p>
          ) : list.error ? (
            <Message error={list.error} />
          ) : list.loading && !list.items.length ? (
            <div className="flex flex-col gap-3 px-4 py-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="size-8 rounded-full" />
                  <div className="flex flex-1 flex-col gap-1.5">
                    <Skeleton className="h-3.5 w-1/2" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Command shouldFilter={false} value={list.items[active]?.id ?? ""} label="bettr suggestions">
              <CommandList>
                {list.items.map((it, i) => (
                  <CommandItem key={it.id} value={it.id} onSelect={() => pick(i)} onMouseMove={() => active !== i && setActive(i)}>
                    {it.image !== undefined &&
                      (it.image ? (
                        <img src={it.image} alt="" className="size-8 shrink-0 rounded-full bg-muted object-cover" />
                      ) : (
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-bold">{it.title.slice(0, 3)}</span>
                      ))}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-bold">{it.title}</span>
                        {it.badge && <Badge className="bg-foreground text-background">{it.badge}</Badge>}
                      </div>
                      {it.subtitle && <p className="truncate text-[13px] text-muted-foreground">{it.subtitle}</p>}
                    </div>
                    {it.right}
                  </CommandItem>
                ))}
              </CommandList>
              <p className="border-t border-border px-4 py-2 text-[12px] text-muted-foreground">↑↓ to move · Enter to insert · Esc to close</p>
            </Command>
          )}
        </Card>
      )}

      {showPreview && (
        <Card className="fixed z-[2147483646] p-4" style={{ top: Math.min(a.toolbar.bottom + 8, innerHeight - 140), left, width: a.width }} onMouseDown={(e) => e.preventDefault()}>
          <PreviewBody state={preview!} />
        </Card>
      )}
    </>
  );
}

const TONE: Record<Preview["status"], { dot: string; label: string }> = {
  ok: { dot: "bg-success", label: "Looks good" },
  blocked: { dot: "bg-warning", label: "The bot would refuse this" },
  invalid: { dot: "bg-muted-foreground", label: "Not a valid command yet" },
  not_set_up: { dot: "bg-muted-foreground", label: "Trading isn’t set up" },
};

function PreviewBody({ state }: { state: PreviewState }) {
  if (state.error) return <Message error={state.error} compact />;
  if (!state.data)
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  const { status, reply } = state.data;
  const tone = TONE[status] ?? TONE.invalid;
  return (
    <div className={cn("flex flex-col gap-1.5 transition-opacity", state.loading && "opacity-60")} aria-live="polite">
      <p className="flex items-center gap-2 text-[13px] font-bold text-muted-foreground">
        <span className={cn("size-2 rounded-full", tone.dot)} />
        {tone.label} · bettr would reply
      </p>
      <p className={cn("text-[15px] leading-snug", status === "ok" ? "text-foreground" : status === "blocked" ? "text-warning" : "text-muted-foreground")}>{reply}</p>
      {status === "not_set_up" && (
        <Button variant="link" className="h-auto self-start p-0 text-[13px]" onClick={() => send({ type: "open", url: __CLIENT_URL__ })}>
          Set up in bettr
        </Button>
      )}
    </div>
  );
}

function Message({ error, compact }: { error: CallError; compact?: boolean }) {
  const action =
    error === "disconnected" ? "Connect bettr" : error === "unauthorized" ? "Reconnect" : null;
  return (
    <div className={cn("flex items-center justify-between gap-3 text-[14px] text-muted-foreground", !compact && "px-4 pb-3")}>
      <span>{errorText[error]}</span>
      {action && (
        <Button size="sm" onClick={() => send({ type: "connect" })}>
          {action}
        </Button>
      )}
    </div>
  );
}
