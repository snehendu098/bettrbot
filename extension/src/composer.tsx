// Composer co-pilot: autocomplete for every @bettrbot0 command, plus a live preview of the bot's reply.
// It only edits the draft; nothing here trades.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { call, type CallError, errorText, send } from "./api";
import { anchors, type Editor, editorOf, readEditor, replaceText } from "./editor";
import { type Context, isComplete, parseCommand, parseContext } from "./parse";
import { type Estimate, estimateCommand, type Item, slotLabel, suggest } from "./suggest";
import type { Preview } from "./types";
import { cn } from "./ui/cn";
import { Button, Card, Command, CommandItem, CommandList, Skeleton } from "./ui/components";

declare const __CLIENT_URL__: string;

type Suggest = { items: Item[]; loading: boolean; error?: CallError };
type PreviewState = { loading: boolean; data?: Preview; error?: CallError; est?: Estimate | null };

const SEARCH_MS = 250;
const PREVIEW_MS = 600;

export function Composer() {
  const editorRef = useRef<Editor | null>(null);
  const [ctx, setCtx] = useState<Context | null>(null);
  const [full, setFull] = useState("");
  const [, setTick] = useState(0); // re-measure anchors
  const [list, setList] = useState<Suggest>({ items: [], loading: false });
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  // The preview stacks under the dropdown when both show (e.g. while typing the last amount).
  const dropRef = useRef<HTMLDivElement>(null);
  const [dropBottom, setDropBottom] = useState(0);
  useLayoutEffect(() => {
    const b = dropRef.current?.getBoundingClientRect().bottom ?? 0;
    if (b !== dropBottom) setDropBottom(b);
  });

  const ctxKey = !ctx ? null : ctx.kind === "hint" ? `hint:${ctx.text}` : `${ctx.kind}:${ctx.start}:${ctx.q}`;
  // Amount and leverage slots always open: the header says what to enter even before rows arrive.
  const slot = ctx?.kind === "amount" || ctx?.kind === "leverage";
  const open = !!ctx && ctxKey !== dismissed && (ctx.kind === "hint" ? !isComplete(full) : slot || list.loading || !!list.error || list.items.length > 0);
  const hasItems = open && ctx?.kind !== "hint" && list.items.some((it) => !it.disabled);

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
    const instant = ctx.kind === "template" || ctx.kind === "leverage" || ctx.kind === "perp" || ctx.kind === "amount";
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

  // Once the draft holds a complete command: the local estimate at once, then the server's verdict.
  useEffect(() => {
    const cmd = parseCommand(full);
    if (!cmd || full.length > 280) return setPreview(null);
    let live = true;
    setPreview({ loading: true });
    estimateCommand(cmd).then((est) => live && setPreview((p) => p && { ...p, est }));
    const t = setTimeout(async () => {
      const r = await call<Preview>("/preview", { method: "POST", body: { text: full }, key: "preview" });
      if (!live || (!r.ok && r.error === "aborted")) return;
      setPreview((p) => ({ est: p?.est, loading: false, ...(r.ok ? { data: r.data } : { error: r.error }) }));
    }, PREVIEW_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [full]);

  const pick = (i: number) => {
    const item = list.items[i];
    const editor = editorRef.current;
    if (!item || item.disabled || !editor || !ctx || ctx.kind === "hint") return;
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
  const showPreview = !!preview;
  const left = Math.min(Math.max(8, a.toolbar.left), innerWidth - a.width - 8);

  return (
    <>
      {open && ctx && (
        <Card
          ref={dropRef}
          className="fixed z-[2147483647] w-[min(420px,calc(100vw-16px))] overflow-hidden p-0"
          style={{ top: Math.min(a.text.bottom + 6, innerHeight - 120), left: Math.min(Math.max(8, a.text.left - 12), innerWidth - 428) }}
          onMouseDown={(e) => e.preventDefault()} // keep focus and caret in the compose box
        >
          <div className="flex items-center gap-1.5 px-4 pt-2.5 pb-1 text-[13px] text-muted-foreground">
            <b className="text-foreground">bettr</b>
            {ctx.kind === "hint" ? "next" : slotLabel(ctx)}
          </div>
          {ctx.kind === "hint" ? (
            <p className="px-4 pb-3 text-[15px]">{ctx.text}</p>
          ) : list.error ? (
            <Message error={list.error} />
          ) : slot && !list.items.length ? null : list.loading && !list.items.length ? (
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
                  <CommandItem
                    key={it.id}
                    value={it.id}
                    onSelect={() => pick(i)}
                    onMouseMove={() => active !== i && setActive(i)}
                    aria-disabled={it.disabled || undefined}
                    className={cn(it.disabled && "cursor-default data-[selected=true]:bg-transparent")}
                  >
                    {it.logo}
                    <div className="min-w-0 flex-1">
                      <span className={cn("block truncate font-bold", it.disabled && "font-medium text-muted-foreground")}>{it.title}</span>
                      {it.subtitle && (
                        <div className={cn("truncate text-[13px]", it.tone === "destructive" ? "text-destructive" : it.tone === "warning" ? "text-warning" : "text-muted-foreground")}>
                          {it.subtitle}
                        </div>
                      )}
                    </div>
                    {it.right}
                  </CommandItem>
                ))}
              </CommandList>
              {hasItems && <p className="border-t border-border px-4 py-2 text-[12px] text-muted-foreground">↑↓ to move · Enter to insert · Esc to close</p>}
            </Command>
          )}
        </Card>
      )}

      {showPreview && (
        <Card className="fixed z-[2147483646] p-4" style={{ top: Math.min(Math.max(a.toolbar.bottom, dropBottom) + 8, innerHeight - 140), left, width: a.width }} onMouseDown={(e) => e.preventDefault()}>
          <PreviewBody state={preview!} />
        </Card>
      )}
    </>
  );
}

const TONE: Record<Preview["status"], { dot: string; label: string }> = {
  ok: { dot: "bg-success", label: "Looks good" },
  blocked: { dot: "bg-warning", label: "The bot would refuse this" },
  invalid: { dot: "bg-muted-foreground", label: "Not a valid command" },
  not_set_up: { dot: "bg-muted-foreground", label: "Trading isn’t set up" },
};

function PreviewBody({ state }: { state: PreviewState }) {
  const { loading, data, error, est } = state;
  const tone = data ? (TONE[data.status] ?? TONE.invalid) : null;
  return (
    <div className="flex flex-col gap-1.5" aria-live="polite" aria-busy={loading}>
      {error ? (
        <Message error={error} compact />
      ) : loading || !data || !tone ? (
        <Skeleton className="h-3.5 w-44" />
      ) : (
        <p className="flex items-center gap-2 text-[13px] font-bold text-muted-foreground">
          <span className={cn("size-2 rounded-full", tone.dot)} />
          {tone.label} · bettr would reply
        </p>
      )}
      {!loading && data ? (
        <p className={cn("text-[15px] leading-snug", data.status === "ok" ? "text-foreground" : data.status === "blocked" ? "text-warning" : "text-muted-foreground")}>{data.reply}</p>
      ) : loading && !est?.text ? (
        <Skeleton className="h-4 w-2/3" />
      ) : null}
      {est?.text && <p className={cn("leading-snug", loading ? "text-[15px] text-foreground" : "text-[13px] text-muted-foreground")}>{est.text}</p>}
      {est?.warn && <p className="text-[13px] font-semibold text-warning">{est.warn}</p>}
      {data?.status === "not_set_up" && !loading && (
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
