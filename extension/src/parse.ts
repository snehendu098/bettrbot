// Mirrors the bot's grammar (server/src/services/intent.rs):
//   s b|s <token> <amount>
//   p l|s <coin> <usd margin> <lev>x [pac|phx]   ·   p c <coin> [pac|phx]

export const BOT = "bettrbot0";
const MENTION = new RegExp(`@${BOT}(?![A-Za-z0-9_])`, "gi");

/** A command template offered right after the mention. */
export type Template = { insert: string; label: string; example: string };
export const TEMPLATES: Template[] = [
  { insert: "s b ", label: "Buy a token with SOL", example: "s b BONK 0.1" },
  { insert: "s s ", label: "Sell a token", example: "s s BONK 1000000" },
  { insert: "p l ", label: "Open a perp long", example: "p l SOL 10 5x" },
  { insert: "p s ", label: "Open a perp short", example: "p s BTC 10 3x" },
  { insert: "p c ", label: "Close a perp", example: "p c SOL" },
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
  | { kind: "hint"; text: string };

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

  // "@bettrbot0 ", "@bettrbot0 s", "@bettrbot0 s " → command templates.
  if (n === 0 || (n === 1 && "sp".includes(product) && partial.length <= 1)) {
    const typed = [...words, partial].join(" ").toLowerCase();
    const cmdStart = before.length - tail.trimStart().length;
    return { kind: "template", q: typed, start: cmdStart, end: before.length };
  }

  if (product === "s" && (verb === "b" || verb === "s")) {
    if (n === 2) return partial ? { kind: "token", q: partial.replace(/^\$/, ""), start: partialStart, end: before.length } : { kind: "hint", text: "Token symbol or contract address" };
    if (n === 3) return { kind: "amount", slot: verb === "b" ? "buy" : "sell", subject: words[2].replace(/^\$/, ""), q: partial, start: partialStart, end: before.length };
    return null;
  }

  if (product === "p" && (verb === "l" || verb === "s" || verb === "c")) {
    if (n === 2) return { kind: "perp", q: partial.replace(/^\$/, "").toUpperCase(), start: partialStart, end: before.length };
    if (verb === "c") return n === 3 ? { kind: "hint", text: "Optional venue: pac or phx" } : null;
    const coin = words[2].replace(/^\$/, "").toUpperCase();
    if (n === 3) return { kind: "amount", slot: "margin", subject: coin, q: partial, start: partialStart, end: before.length };
    if (n === 4) return { kind: "leverage", q: partial.toLowerCase(), symbol: coin, side: verb, margin: amountOf(words[3]), start: partialStart, end: before.length };
    if (n === 5) return { kind: "hint", text: "Optional venue: pac or phx" };
    return null;
  }

  return null;
}

/** A full command, as the bot would read it (values unvalidated; the server is the judge). */
export type Command =
  | { kind: "spot"; verb: "b" | "s"; subject: string; amount: number }
  | { kind: "perp"; side: "l" | "s"; coin: string; margin: number; lev: number }
  | { kind: "perp-close"; coin: string };

const NUM = String.raw`\$?(\d*\.?\d+)`;
const VENUE = String.raw`(?: (?:pac|pacifica|phx|phoenix))?`;

export function parseCommand(text: string): Command | null {
  const at = commandStart(text);
  if (at === null) return null;
  const cmd = text.slice(at).trim().replace(/\s+/g, " ");
  let m: RegExpExecArray | null;
  if ((m = new RegExp(`^s ([bs]) \\$?([A-Za-z0-9]{1,44}) (\\d*\\.?\\d+)$`, "i").exec(cmd)))
    return { kind: "spot", verb: m[1].toLowerCase() as "b" | "s", subject: m[2], amount: Number(m[3]) };
  if ((m = new RegExp(`^p ([ls]) \\$?([A-Za-z0-9]{1,12}) ${NUM} (\\d{1,3})x${VENUE}$`, "i").exec(cmd)))
    return { kind: "perp", side: m[1].toLowerCase() as "l" | "s", coin: m[2].toUpperCase(), margin: Number(m[3]), lev: Number(m[4]) };
  if ((m = new RegExp(`^p c \\$?([A-Za-z0-9]{1,12})${VENUE}$`, "i").exec(cmd))) return { kind: "perp-close", coin: m[1].toUpperCase() };
  return null;
}

/** True when the whole command after the mention has the shape of a full command (server validates values). */
export const isComplete = (text: string) => parseCommand(text) !== null;

export const LEVERAGES = [2, 3, 5, 10, 20];
