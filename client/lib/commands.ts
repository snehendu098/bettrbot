// Bot commands the web app sends to /preview and /trade: the same text a user would tweet after
// the @mention (grammar in server/src/services/intent.rs).

/** Plain decimal, no trailing zeros or exponent ("56.2", "0.05"). */
export const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(10).replace(/0+$/, "").replace(/\.$/, ""));

export type PerpOrder = { side: "long" | "short"; symbol: string; margin: number; leverage: number; limit?: number; tp?: number; sl?: number };

const legs = (tp?: number, sl?: number) => [tp !== undefined && `tp${num(tp)}`, sl !== undefined && `sl${num(sl)}`].filter(Boolean);

export const perpOpen = (o: PerpOrder) =>
  ["p", o.side === "long" ? "l" : "s", o.symbol, num(o.margin), `${num(o.leverage)}x`, o.limit !== undefined && `lim${num(o.limit)}`, ...legs(o.tp, o.sl)]
    .filter(Boolean)
    .join(" ");

export const perpClose = (symbol: string, percent: 25 | 50 | 100) => (percent === 100 ? `p c ${symbol}` : `p c ${symbol} ${percent}%`);
export const perpCancel = (symbol: string) => `p x ${symbol}`;
/** Null when neither leg is set. */
export const perpTpsl = (symbol: string, tp?: number, sl?: number) => (tp === undefined && sl === undefined ? null : ["p t", symbol, ...legs(tp, sl)].join(" "));

/** Sells the whole prediction position (the grammar has no partial close). */
export const predictClose = (code: string) => `m c ${code}`;

/** `token` is a mint (preferred: symbols can be ambiguous) or a symbol. */
export const spotBuy = (token: string, sol: number) => `s b ${token} ${num(sol)}`;
export const spotSell = (token: string, amount: number | `${25 | 50 | 100}%`) => `s s ${token} ${typeof amount === "number" ? num(amount) : amount}`;

/** Positive number from a text input, else undefined. */
export const positive = (s: string) => {
  const n = Number(s);
  return s.trim() !== "" && Number.isFinite(n) && n > 0 ? n : undefined;
};
