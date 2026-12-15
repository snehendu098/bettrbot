// Mirrors the bot's grammar (server/src/services/intent.rs):
//   s b <token> <sol>|$<usd> [slip<n>%] [lim<price>|mc<cap>] [tp<price>] [sl<price>]
//   s s <token> <qty>|<n>%|all [slip<n>%]   ·   s x <token>          (<token> may be `this`)
//   p l|s <coin> <usd margin> <lev>x [lim<price>] [tp<price|±n%>] [sl<price|±n%>] [ts<n>%] [pac|phx]
//   p c <coin> [<n>%] · p x <coin> · p t <coin> tp… sl…
//   d b <token> <sol total> <buys> <every> · d x <token>
//   bal · pos · pnl · orders · help · copy [<n>x|$<usd>]

export const BOT = "bettrbot0";
const MENTION = new RegExp(`@${BOT}(?![A-Za-z0-9_])`, "gi");

/** A command template offered right after the mention. */
export type Template = { insert: string; label: string; example: string };
export const TEMPLATES: Template[] = [
  { insert: "s b ", label: "Buy a token (SOL or $)", example: "s b BONK 0.1" },
  { insert: "s s ", label: "Sell a token", example: "s s BONK all" },
  { insert: "s x ", label: "Cancel waiting spot orders", example: "s x BONK" },
  { insert: "p l ", label: "Open a perp long", example: "p l SOL 10 5x" },
  { insert: "p s ", label: "Open a perp short", example: "p s BTC 10 3x" },
  { insert: "p c ", label: "Close a perp", example: "p c SOL" },
  { insert: "p t ", label: "Set perp TP/SL", example: "p t SOL tp+20%" },
  { insert: "d b ", label: "DCA into a token", example: "d b BONK 1 4 1h" },
  { insert: "d x ", label: "Stop a DCA", example: "d x BONK" },
  { insert: "copy", label: "Copy a bettr trade (reply)", example: "copy 0.5x" },
  { insert: "bal", label: "Your balances", example: "bal" },
  { insert: "pos", label: "Your perp positions", example: "pos" },
  { insert: "pnl", label: "Your PnL", example: "pnl" },
  { insert: "orders", label: "Your waiting orders", example: "orders" },
  { insert: "help", label: "All commands", example: "help" },
];

/**
 * What to suggest at the caret. `start`/`end` is the span (in the text before the caret) that a
 * pick replaces; `end` is always the caret.
 */
export type Context =
  | { kind: "template"; q: string; start: number; end: number }
  | { kind: "token"; q: string; start: number; end: number }
  | { kind: "perp"; q: string; start: number; end: number }
  | { kind: "leverage"; q: string; symbol: string; side: "l" | "s"; margin: number | null; start: number; end: number }
  | { kind: "amount"; slot: AmountSlot; subject: string; q: string; start: number; end: number }
  | { kind: "option"; product: OptionProduct; subject: string; side: "l" | "s"; used: OptionKey[]; q: string; start: number; end: number }
  | { kind: "hint"; text: string };

/** Optional words after a full command: spot buy/sell options, perp open options, perp exits (`p t`). */
export type OptionProduct = "buy" | "sell" | "perp" | "exits";
export type OptionKey = "slip" | "lim" | "mc" | "tp" | "sl" | "ts" | "venue";
/** Which option a typed word is (`slip` before `sl`); null for anything else. */
export const optionKey = (w: string): OptionKey | null =>
  (["slip", "lim", "mc", "tp", "sl", "ts"] as const).find((p) => w.toLowerCase().startsWith(p)) ?? (/^[a-z]+$/i.test(w) ? "venue" : null);

/** buy = SOL to spend · sell = tokens to sell · margin = perp USD margin. */
export type AmountSlot = "buy" | "sell" | "margin";

/** "$12.5" / "12.5" → 12.5; anything else (letters, "", "0.") → null. */
export function amountOf(word: string): number | null {
  const m = /^\$?(\d*\.?\d+)$/.exec(word.trim());
  const n = m ? Number(m[1]) : NaN;
  return n > 0 ? n : null;
}

/** Start index of the command text after the last @bettrbot0 mention (before the caret). */
function commandStart(before: string): number | null {
  let at: number | null = null;
  for (const m of before.matchAll(MENTION)) at = m.index! + m[0].length;
  return at;
}


export function parseContext(before: string): Context | null {
  const at = commandStart(before);
  if (at === null || !/^\s/.test(before.slice(at))) return null;
  const tail = before.slice(at);
  const words = tail.trim() ? tail.trim().split(/\s+/) : [];
  const atSpace = /\s$/.test(tail);
  const partial = atSpace ? "" : (words.pop() ?? "");
  const partialStart = before.length - partial.length;
  const [product, verb] = words.map((w) => w.toLowerCase());
  const n = words.length;
  const end = before.length;
  const option = (product: OptionProduct, subject: string, from: number, side: "l" | "s" = "l"): Context => ({
    kind: "option",
    product,
    subject,
    side,
    used: words.slice(from).map(optionKey).filter((k): k is OptionKey => k !== null),
    q: partial.toLowerCase(),
    start: partialStart,
    end,
  });
  const token = (): Context => (partial ? { kind: "token", q: partial.replace(/^\$/, ""), start: partialStart, end } : { kind: "hint", text: "Token symbol, contract address, or this" });

  // "@bettrbot0 ", "@bettrbot0 s", "@bettrbot0 s " → command templates.
  if (n === 0 || (n === 1 && ["s", "p", "d"].includes(product) && partial.length <= 1)) {
    const typed = [...words, partial].join(" ").toLowerCase();
    const cmdStart = before.length - tail.trimStart().length;
    return { kind: "template", q: typed, start: cmdStart, end };
  }

  if (product === "copy") return n === 1 ? { kind: "hint", text: "Reply to a bettr trade · optional size: 0.5x (0.1–10x) or $5" } : null;

  if (product === "s" && verb === "x") return n === 2 ? token() : null;
  if (product === "s" && (verb === "b" || verb === "s")) {
    if (n === 2) return token();
    if (n === 3) return { kind: "amount", slot: verb === "b" ? "buy" : "sell", subject: words[2].replace(/^\$/, ""), q: partial, start: partialStart, end };
    return option(verb === "b" ? "buy" : "sell", words[2].replace(/^\$/, ""), 4);
  }

  if (product === "d" && verb === "x") return n === 2 ? token() : null;
  if (product === "d" && verb === "b") {
    if (n === 2) return token();
    return [null, null, null, { kind: "hint", text: "Total SOL to spend, e.g. 1" }, { kind: "hint", text: "Number of buys, 2–48" }, { kind: "hint", text: "Time between buys, 5m–7d, e.g. 1h" }][n] as Context | null;
  }

  if (product === "p" && ["l", "s", "c", "x", "t"].includes(verb)) {
    if (n === 2) return { kind: "perp", q: partial.replace(/^\$/, "").toUpperCase(), start: partialStart, end };
    if (verb === "c") return n === 3 ? { kind: "hint", text: "Optional: 50% · venue pac or phx" } : null;
    if (verb === "x") return n === 3 ? { kind: "hint", text: "Optional venue: pac or phx" } : null;
    if (verb === "t") return option("exits", words[2].replace(/^\$/, "").toUpperCase(), 3);
    const side = verb as "l" | "s";
    const coin = words[2].replace(/^\$/, "").toUpperCase();
    if (n === 3) return { kind: "amount", slot: "margin", subject: coin, q: partial, start: partialStart, end };
    if (n === 4) return { kind: "leverage", q: partial.toLowerCase(), symbol: coin, side, margin: amountOf(words[3]), start: partialStart, end };
    return option("perp", coin, 5, side);
  }

  return null;
}

/** How a spot amount was given. */
export type SpotAmount = { unit: "sol" | "usd" | "units" | "pct"; value: number };

/** A full command, as the bot would read it (shape checked here; prices, sizes and tokens are the server's call). */
export type Command =
  | { kind: "spot"; verb: "b" | "s"; subject: string; amount: SpotAmount; waits: boolean }
  | { kind: "spot-cancel"; subject: string }
  | { kind: "perp"; side: "l" | "s"; coin: string; margin: number; lev: number }
  | { kind: "perp-other"; action: "c" | "x" | "t"; coin: string }
  | { kind: "dca"; subject: string; sol: number; buys: number; every: number }
  | { kind: "dca-stop"; subject: string }
  | { kind: "account"; query: "bal" | "pos" | "pnl" | "orders" | "help" }
  | { kind: "copy" };

/** The server's parse_amount: digits and a dot, > 0. */
const amt = (w: string | undefined) => (w !== undefined && /^(\d+\.?\d*|\.\d+)$/.test(w) && Number(w) > 0 ? Number(w) : null);
const pct = (w: string | undefined, max: number, inclusive = true) => {
  const n = amt(w);
  return n !== null && (inclusive ? n <= max : n < max) ? n : null;
};
const subjectOf = (w: string | undefined) => {
  if (!w) return null;
  if (/^this$/i.test(w)) return "this";
  const t = w.replace(/^\$/, "");
  return /^[A-Za-z0-9]{1,44}$/.test(t) ? t : null;
};
const coinOf = (w: string | undefined) => {
  const t = w?.replace(/^\$/, "");
  return t && /^[A-Za-z0-9]{1,12}$/.test(t) ? t.toUpperCase() : null;
};
/** `1m` / `500k` / `2.5b` / a number. */
const compactAmt = (w: string) => amt(/[kmb]$/.test(w) ? w.slice(0, -1) : w);

/** Each option word once, by prefix; `slip` before `sl`. Null on any unknown or repeated word. */
function options(words: string[], prefixes: string[]): Map<string, string> | null {
  const out = new Map<string, string>();
  for (const w of words.map((x) => x.toLowerCase())) {
    const p = prefixes.find((x) => w.startsWith(x)) ?? (/^[a-z]+$/.test(w) && prefixes.includes("venue") ? "venue" : null);
    if (!p || out.has(p)) return null;
    out.set(p, p === "venue" ? w : w.slice(p.length));
  }
  return out;
}
const exitOk = (v: string) => (v.endsWith("%") ? pct(v.slice(0, -1).replace(/^[+-]/, ""), 100, false) !== null : amt(v) !== null);
const venueOk = (v: string) => ["pac", "pacifica", "phx", "phoenix"].includes(v);

function perpOptions(words: string[], allowed: string[]): Map<string, string> | null {
  const o = options(words, ["lim", "ts", "tp", "sl", "venue"]);
  if (!o) return null;
  for (const [k, v] of o) {
    if (!allowed.includes(k)) return null;
    const ok = { lim: () => amt(v) !== null, ts: () => v.endsWith("%") && pct(v.slice(0, -1), 50, false) !== null, tp: () => exitOk(v), sl: () => exitOk(v), venue: () => venueOk(v) }[k]!();
    if (!ok) return null;
  }
  return o;
}

function spot(verb: string, rest: string[]): Command | null {
  const [tok, amount, ...opts] = rest;
  const subject = subjectOf(tok);
  if (!subject || amount === undefined || (verb !== "b" && verb !== "s")) return null;
  const as = (unit: SpotAmount["unit"], value: number | null): SpotAmount | null => (value === null ? null : { unit, value });
  const a =
    verb === "b"
      ? amount.startsWith("$") ? as("usd", amt(amount.slice(1))) : as("sol", amt(amount))
      : /^all$/i.test(amount) ? as("pct", 100)
      : amount.endsWith("%") ? as("pct", pct(amount.slice(0, -1), 100))
      : as("units", amt(amount));
  const o = options(opts, ["slip", "lim", "mc", "tp", "sl"]);
  if (!a || !o) return null;
  for (const [k, v] of o) {
    const slip = amt(v.slice(0, -1));
    const ok = k === "slip" ? v.endsWith("%") && slip !== null && slip >= 0.01 && slip <= 50 : k === "mc" ? compactAmt(v) !== null : amt(v) !== null;
    if (!ok || (verb === "s" && k !== "slip")) return null;
  }
  if (o.has("lim") && o.has("mc")) return null;
  return { kind: "spot", verb: verb as "b" | "s", subject, amount: a, waits: o.has("lim") || o.has("mc") };
}

function perp(verb: string, rest: string[]): Command | null {
  const [c, ...more] = rest;
  const coin = coinOf(c);
  if (!coin) return null;
  if (verb === "l" || verb === "s") {
    const [margin, lev, ...opts] = more;
    const m = amt(margin?.replace(/^\$/, ""));
    const l = /^(\d{1,3})x$/i.exec(lev ?? "");
    const levN = l ? Number(l[1]) : 0;
    if (m === null || levN < 1 || levN > 100 || !perpOptions(opts, ["lim", "ts", "tp", "sl", "venue"])) return null;
    return { kind: "perp", side: verb, coin, margin: m, lev: levN };
  }
  if (verb === "c") {
    const opts = more[0]?.endsWith("%") ? (pct(more[0].slice(0, -1), 100) === null ? null : more.slice(1)) : more;
    return opts && perpOptions(opts, ["venue"]) ? { kind: "perp-other", action: "c", coin } : null;
  }
  if (verb === "x") return perpOptions(more, ["venue"]) ? { kind: "perp-other", action: "x", coin } : null;
  if (verb === "t") {
    const o = perpOptions(more, ["tp", "sl", "venue"]);
    return o && (o.has("tp") || o.has("sl")) ? { kind: "perp-other", action: "t", coin } : null;
  }
  return null;
}

function dca(verb: string, rest: string[]): Command | null {
  if (verb === "x") return rest.length === 1 && subjectOf(rest[0]) ? { kind: "dca-stop", subject: subjectOf(rest[0])! } : null;
  if (verb !== "b" || rest.length !== 4) return null;
  const [tok, total, buys, every] = rest;
  const subject = subjectOf(tok);
  const sol = amt(total);
  const n = /^\d+$/.test(buys) ? Number(buys) : 0;
  const iv = /^(\d+)([mhd])$/i.exec(every);
  const secs = iv ? Number(iv[1]) * { m: 60, h: 3600, d: 86_400 }[iv[2].toLowerCase() as "m" | "h" | "d"] : 0;
  if (!subject || sol === null || n < 2 || n > 48 || secs < 300 || secs > 7 * 86_400) return null;
  return { kind: "dca", subject, sol, buys: n, every: secs };
}

export function parseCommand(text: string): Command | null {
  const at = commandStart(text);
  if (at === null) return null;
  const words = text.slice(at).trim().split(/\s+/).filter(Boolean);
  const [product = "", verb = "", ...rest] = words;
  const p = product.toLowerCase();
  const v = verb.toLowerCase();
  if (p === "s" && v === "x") return rest.length === 1 && subjectOf(rest[0]) ? { kind: "spot-cancel", subject: subjectOf(rest[0])! } : null;
  if (p === "s") return spot(v, rest);
  if (p === "p") return perp(v, rest);
  if (p === "d") return dca(v, rest);
  if (p === "copy") {
    if (!verb) return { kind: "copy" };
    if (rest.length) return null;
    if (verb.startsWith("$")) return amt(verb.slice(1)) !== null ? { kind: "copy" } : null;
    const f = /x$/i.test(verb) ? amt(verb.slice(0, -1)) : null;
    return f !== null && f >= 0.1 && f <= 10 ? { kind: "copy" } : null;
  }
  if (words.length === 1) {
    const q = { bal: "bal", balance: "bal", pos: "pos", positions: "pos", pnl: "pnl", orders: "orders", help: "help" }[p] as Extract<Command, { kind: "account" }>["query"] | undefined;
    return q ? { kind: "account", query: q } : null;
  }
  return null;
}

/** True when the whole command after the mention has the shape of a full command (server validates values). */
export const isComplete = (text: string) => parseCommand(text) !== null;

export const LEVERAGES = [2, 3, 5, 10, 20];
