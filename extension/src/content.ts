import { parseCommand } from "./parse";
import type { Market, Msg, SearchResponse } from "./types";

/**
 * Autocompletes prediction-market codes in the X compose box.
 * "@bettrbot0 m y bitcoin 100k" -> dropdown -> pick -> "@bettrbot0 m y K7Q2 "
 */

const EDITOR = '[contenteditable="true"][role="textbox"]';
const DEBOUNCE_MS = 300;

type Query = { editor: HTMLElement; words: string; start: number; end: number };

let query: Query | null = null;
let markets: Market[] = [];
let active = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let seq = 0;

// ---------- UI (shadow DOM so X's CSS can't touch it, and ours can't leak) ----------

const host = document.createElement("div");
host.style.cssText = "position:fixed;z-index:2147483647;top:0;left:0;";
const root = host.attachShadow({ mode: "closed" });
root.innerHTML = `
<style>
  :host { all: initial; }
  .box { display:none; width:360px; max-height:340px; overflow:auto; background:#fff; color:#0a0a0a;
    border:1px solid #e5e5e5; border-radius:14px; box-shadow:0 12px 32px -8px rgb(0 0 0/.18);
    font:13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; padding:4px;
    opacity:0; transform:translateY(-4px); transition:opacity .12s ease, transform .12s ease; }
  .box.open { display:block; }
  .box.shown { opacity:1; transform:none; }
  .head { display:flex; align-items:center; gap:6px; padding:6px 8px 4px; color:#737373; font-size:11px; }
  .head b { color:#292521; }
  .row { display:block; width:100%; text-align:left; border:0; background:none; padding:8px; border-radius:10px; cursor:pointer; font:inherit; color:inherit; }
  .row[aria-selected="true"] { background:#f5f5f5; }
  .top { display:flex; justify-content:space-between; gap:8px; }
  .title { font-weight:600; }
  .code { font:600 11px ui-monospace,SFMono-Regular,Menlo,monospace; background:#292521; color:#fff; border-radius:6px; padding:2px 6px; height:fit-content; }
  .meta { display:flex; gap:10px; margin-top:3px; color:#737373; font-size:12px; }
  .yes { color:#16a34a; font-weight:600; } .no { color:#dc2626; font-weight:600; }
  .msg { padding:14px 10px; color:#737373; text-align:center; }
  .btn { margin-top:8px; border:0; border-radius:999px; background:#292521; color:#fff; padding:6px 14px; font:600 12px inherit; cursor:pointer; }
  .foot { padding:4px 8px 6px; color:#a3a3a3; font-size:11px; }
</style>
<div class="box" role="listbox" aria-label="bettr markets"></div>`;
const box = root.querySelector<HTMLDivElement>(".box")!;
document.documentElement.append(host);

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text; // textContent only: server strings are never parsed as HTML
  return n;
};

const cents = (p: number) => `${Math.round(p * 100)}¢`;
const closes = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `Closes ${d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
};

function header() {
  const h = el("div", "head");
  h.append(el("b", undefined, "bettr"), document.createTextNode("prediction markets"));
  return h;
}

function showMessage(text: string, action?: { label: string; onClick: () => void }) {
  markets = [];
  box.replaceChildren(header());
  const m = el("div", "msg", text);
  if (action) {
    m.append(el("br"));
    const b = el("button", "btn", action.label);
    b.addEventListener("mousedown", (e) => {
      e.preventDefault();
      action.onClick();
    });
    m.append(b);
  }
  box.append(m);
  open();
}

function render() {
  box.replaceChildren(header());
  markets.forEach((mk, i) => {
    const row = el("button", "row");
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(i === active));
    const top = el("div", "top");
    top.append(el("span", "title", mk.title), el("span", "code", mk.code));
    const meta = el("div", "meta");
    meta.append(el("span", undefined, mk.event_title), el("span", "yes", `Yes ${cents(mk.yes_price)}`), el("span", "no", `No ${cents(mk.no_price)}`));
    const date = el("div", "meta", closes(mk.closes_at));
    row.append(top, meta, date);
    row.addEventListener("mousedown", (e) => {
      e.preventDefault(); // keep focus (and caret) in the compose box
      pick(i);
    });
    row.addEventListener("mousemove", () => {
      if (active !== i) {
        active = i;
        render();
      }
    });
    box.append(row);
  });
  box.append(el("div", "foot", "Enter inserts the code · then add an amount, e.g. $5 (min $5)"));
  open();
  box.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
}

function open() {
  place();
  box.classList.add("open");
  requestAnimationFrame(() => box.classList.add("shown"));
}

function close() {
  box.classList.remove("open", "shown");
  markets = [];
  query = null;
  clearTimeout(timer);
  seq++;
}

const isOpen = () => box.classList.contains("open");

/** Anchor under the caret; flip above when there's no room below. */
function place() {
  const sel = getSelection();
  const rect = sel?.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : query?.editor.getBoundingClientRect();
  if (!rect) return;
  const h = Math.min(box.scrollHeight || 200, 340);
  const below = rect.bottom + 8 + h < innerHeight;
  host.style.top = `${below ? rect.bottom + 8 : Math.max(8, rect.top - 8 - h)}px`;
  host.style.left = `${Math.min(Math.max(8, rect.left - 12), innerWidth - 368)}px`;
}

// ---------- Reading / writing the compose box ----------

function editorOf(node: EventTarget | null): HTMLElement | null {
  return node instanceof Element ? node.closest<HTMLElement>(EDITOR) : null;
}

/** Text from editor start to caret, matching Range.toString (no newlines between blocks). */
function readQuery(editor: HTMLElement): Query | null {
  const sel = getSelection();
  if (!sel?.rangeCount || !sel.isCollapsed || !editor.contains(sel.anchorNode)) return null;
  const r = document.createRange();
  r.selectNodeContents(editor);
  r.setEnd(sel.anchorNode!, sel.anchorOffset);
  const parsed = parseCommand(r.toString());
  return parsed && { editor, ...parsed };
}

/** Map character offsets (Range.toString space) to a DOM range over text nodes. */
function rangeAt(editor: HTMLElement, start: number, end: number): Range | null {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const r = document.createRange();
  let pos = 0;
  let startSet = false;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = n.textContent?.length ?? 0;
    if (!startSet && start <= pos + len) {
      r.setStart(n, start - pos);
      startSet = true;
    }
    if (startSet && end <= pos + len) {
      r.setEnd(n, end - pos);
      return r;
    }
    pos += len;
  }
  return null;
}

function pick(i: number) {
  const mk = markets[i];
  const q = query;
  if (!mk || !q) return;
  const r = rangeAt(q.editor, q.start, q.end);
  close();
  if (!r) return;
  q.editor.focus();
  const sel = getSelection()!;
  sel.removeAllRanges();
  sel.addRange(r);
  // insertText goes through beforeinput, so X's editor (Draft.js) updates its own state.
  document.execCommand("insertText", false, `${mk.code} `);
}

// ---------- Search ----------

const send = <T>(msg: Msg) => chrome.runtime.sendMessage(msg) as Promise<T>;

function schedule(q: Query) {
  query = q;
  clearTimeout(timer);
  const id = ++seq;
  timer = setTimeout(async () => {
    let res: SearchResponse;
    try {
      res = await send<SearchResponse>({ type: "search", q: q.words });
    } catch {
      return; // extension reloaded; this content script is orphaned
    }
    if (id !== seq || !query) return; // stale
    if (res.ok) {
      markets = res.markets;
      active = 0;
      if (markets.length) render();
      else showMessage(`No open markets match “${q.words}”`);
    } else if (res.error === "disconnected") {
      showMessage("Connect the bettr extension to search markets.", { label: "Connect", onClick: () => send({ type: "connect" }) });
    } else if (res.error === "unauthorized") {
      showMessage("Your bettr session expired.", { label: "Reconnect", onClick: () => send({ type: "connect" }) });
    } else {
      showMessage("Couldn’t reach bettr. Try again in a moment.");
    }
  }, DEBOUNCE_MS);
}

function onEdit(e: Event) {
  const editor = editorOf(e.target) ?? editorOf(document.activeElement);
  if (!editor) return;
  const q = readQuery(editor);
  if (!q) return close();
  if (q.words !== query?.words) schedule(q);
  else query = q;
}

document.addEventListener("input", onEdit, true);
document.addEventListener("keyup", (e) => {
  if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) onEdit(e);
}, true);
document.addEventListener("focusout", (e) => {
  if (editorOf(e.target)) setTimeout(() => !editorOf(document.activeElement) && close(), 100);
}, true);
addEventListener("scroll", () => isOpen() && place(), true);
addEventListener("resize", () => isOpen() && place());

// Capture phase so X's editor doesn't also act on the keys we handle.
document.addEventListener(
  "keydown",
  (e) => {
    if (!isOpen() || !markets.length) {
      if (isOpen() && e.key === "Escape") close();
      return;
    }
    const keys: Record<string, () => void> = {
      ArrowDown: () => ((active = (active + 1) % markets.length), render()),
      ArrowUp: () => ((active = (active - 1 + markets.length) % markets.length), render()),
      Enter: () => pick(active),
      Tab: () => pick(active),
      Escape: close,
    };
    const fn = keys[e.key];
    if (!fn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn();
  },
  true,
);
