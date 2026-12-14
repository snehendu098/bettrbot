// Mirrors the bot's grammar (server/src/services/intent.rs):
//   s b|s <token> <amount>
//   p l|s <coin> <usd margin> <lev>x [pac|phx]   ·   p c <coin> [pac|phx]
//   m y|n <code> $<usd>                           ·   m c <code>

export const BOT = "bettrbot0";
export const CODE = /^[0-9A-HJKMNP-TV-Z]{4}$/;
const MENTION = new RegExp(`@${BOT}(?![A-Za-z0-9_])`, "gi");

/** A command template offered right after the mention. */
export type Template = { insert: string; label: string; example: string };
export const TEMPLATES: Template[] = [
  { insert: "s b ", label: "Buy a token with SOL", example: "s b BONK 0.1" },
  { insert: "s s ", label: "Sell a token", example: "s s BONK 1000000" },
  { insert: "p l ", label: "Open a perp long", example: "p l SOL 10 5x" },
  { insert: "p s ", label: "Open a perp short", example: "p s BTC 10 3x" },
  { insert: "p c ", label: "Close a perp", example: "p c SOL" },
  { insert: "m y ", label: "Bet Yes on a market", example: "m y K7Q2 $5" },
  { insert: "m n ", label: "Bet No on a market", example: "m n K7Q2 $5" },
  { insert: "m c ", label: "Sell a prediction", example: "m c K7Q2" },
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
  | { kind: "amount"; slot: AmountSlot; subject: string; side?: "y" | "n"; q: string; start: number; end: number }
  | { kind: "market"; q: string; start: number; end: number }
  | { kind: "hint"; text: string };

/** buy = SOL to spend · sell = tokens to sell · margin = perp USD margin · stake = prediction USD. */
export type AmountSlot = "buy" | "sell" | "margin" | "stake";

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
  if (n === 0 || (n === 1 && "spm".includes(product) && partial.length <= 1)) {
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

  if (product === "m" && (verb === "y" || verb === "n" || verb === "c")) {
    // A code was picked or typed: the next slot is the stake (y/n); closing takes nothing more.
    if (n >= 3 && CODE.test(words[2].toUpperCase())) {
      const code = words[2].toUpperCase();
      if (verb === "c") return n > 3 || partial ? { kind: "hint", text: "Close sells your whole position, no amount needed" } : null;
      return n === 3 ? { kind: "amount", slot: "stake", subject: code, side: verb, q: partial, start: partialStart, end: before.length } : null;
    }
    if (n === 2 && CODE.test(partial.toUpperCase())) return null; // a code is being typed, not a search
    // Market search spans several words.
    const rest = [...words.slice(2), partial].join(" ").trim();
    if (rest.includes("$")) return null;
    if (!rest) return { kind: "hint", text: "A few words about the market, e.g. bitcoin 100k" };
    if (rest.length < 2) return null;
    const restStart = before.trimEnd().length - rest.length;
    return { kind: "market", q: rest, start: restStart, end: before.length };
  }

  return null;
}

/** A full command, as the bot would read it (values unvalidated; the server is the judge). */
export type Command =
  | { kind: "spot"; verb: "b" | "s"; subject: string; amount: number }
  | { kind: "perp"; side: "l" | "s"; coin: string; margin: number; lev: number }
  | { kind: "perp-close"; coin: string }
  | { kind: "predict"; side: "y" | "n"; code: string; usd: number }
  | { kind: "predict-close"; code: string };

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
  if ((m = new RegExp(`^m ([yn]) ([0-9A-Za-z]{4}) ${NUM}$`, "i").exec(cmd)))
    return { kind: "predict", side: m[1].toLowerCase() as "y" | "n", code: m[2].toUpperCase(), usd: Number(m[3]) };
  if ((m = /^m c ([0-9A-Za-z]{4})$/i.exec(cmd))) return { kind: "predict-close", code: m[1].toUpperCase() };
  return null;
}

/** True when the whole command after the mention has the shape of a full command (server validates values). */
export const isComplete = (text: string) => parseCommand(text) !== null;

export const LEVERAGES = [2, 3, 5, 10, 20];
