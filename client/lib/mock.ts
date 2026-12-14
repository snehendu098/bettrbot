// Mock data until backend endpoints exist.

export type Range = "1D" | "1W" | "1M" | "1Y";

// Deterministic random walk so SSR/CSR match.
const END = Date.parse("2026-12-14T13:00:00Z");
const HOUR = 3_600_000;

function series(points: number, stepMs: number, start: number, seed: number) {
  let s = seed;
  let v = start;
  return Array.from({ length: points }, (_, i) => {
    s = (s * 9301 + 49297) % 233280;
    v = Math.max(1, v + (s / 233280 - 0.48) * start * 0.02);
    return { t: END - (points - 1 - i) * stepMs, v };
  });
}

export type Point = { t: number; v: number };

export const PORTFOLIO_SERIES: Record<Range, Point[]> = {
  "1D": series(96, HOUR / 4, 812, 7),
  "1W": series(84, 2 * HOUR, 760, 3),
  "1M": series(90, 8 * HOUR, 640, 11),
  "1Y": series(122, 72 * HOUR, 300, 5),
};

const cg = (path: string) => `https://coin-images.coingecko.com/coins/images/${path}`;

// inset: transparent edge-to-edge marks that need padding inside the avatar disc.
export const LOGOS: Record<string, { image: string; inset?: boolean }> = {
  SOL: { image: cg("4128/large/solana.png"), inset: true },
  USDC: { image: cg("6319/large/usdc.png") },
  JUP: { image: cg("34188/large/jup.png") },
  BONK: { image: cg("28600/large/bonk.jpg") },
  WIF: { image: cg("33566/large/dogwifhat.jpg") },
  BTC: { image: cg("1/large/bitcoin.png") },
  ETH: { image: cg("279/large/ethereum.png") },
};

// Deterministic fake base58 tx signatures (88 chars) for mock links.
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const sig = (seed: number) => {
  let x = seed * 2654435761;
  return Array.from({ length: 88 }, () => B58[(x = (x * 1103515245 + 12345) >>> 0) % 58]).join("");
};
export const SOL_PRICE = 142.31;

export type Token = { symbol: string; name: string; price: number; balance: number; change: number };

export const TOKENS: Token[] = [
  { symbol: "SOL", name: "Solana", price: SOL_PRICE, balance: 3.214, change: 2.4 },
  { symbol: "USDC", name: "USD Coin", price: 1, balance: 187.56, change: 0 },
  { symbol: "JUP", name: "Jupiter", price: 0.812, balance: 120.4, change: -1.8 },
  { symbol: "BONK", name: "Bonk", price: 0.0000214, balance: 2_450_000, change: 6.1 },
  { symbol: "WIF", name: "dogwifhat", price: 1.94, balance: 12.5, change: -3.2 },
];

export type Venue = "jupiter" | "meteora" | "orca" | "raydium" | "drift" | "phoenix";

export const VENUES: Record<Venue, { name: string; logo: string }> = {
  jupiter: { name: "Jupiter", logo: "/dex/jupiter.jpg" },
  meteora: { name: "Meteora", logo: "/dex/meteora.jpg" },
  orca: { name: "Orca", logo: "/dex/orca.jpg" },
  raydium: { name: "Raydium", logo: "/dex/raydium.jpg" },
  drift: { name: "Drift", logo: "/dex/drift.jpg" },
  phoenix: { name: "Phoenix", logo: "/dex/phoenix.jpg" },
};

/** What an avatar shows: token logos (0–2) plus the protocol. No tokens → protocol logo alone (predictions). */
// Phoenix keeps collateral in its own trader account, so it needs explicit deposits/withdrawals.
export const PHOENIX = { collateralUsd: 120.5 };

export type Assets = { tokens: string[]; venue?: Venue };

type Leg = { symbol: string; amount: string };

export type Trade = { id: string; date: string; venue: Venue; pnl: number | null; signature: string; tweetId?: string } & (
  | { kind: "swap"; from: Leg; to: Leg; valueUsd: number }
  | { kind: "perp"; market: string; side: "long" | "short"; leverage: number; sizeUsd: number; entry: number; status: "open" | "closed" }
  | { kind: "prediction"; question: string; outcome: "Yes" | "No"; stakeUsd: number; priceCents: number; status: "open" | "won" | "lost" }
);

export const TRADES: Trade[] = [
  { id: "t1", signature: sig(1), kind: "swap", venue: "jupiter", from: { symbol: "SOL", amount: "0.5" }, to: { symbol: "USDC", amount: "71.2" }, valueUsd: 71.2, pnl: 3.12, date: "2026-12-14T11:20:00Z", tweetId: "1867000000000007919" },
  { id: "t2", signature: sig(2), kind: "perp", venue: "jupiter", market: "SOL", side: "long", leverage: 5, sizeUsd: 250, entry: 138.2, status: "open", pnl: 12.4, date: "2026-12-14T08:05:00Z", tweetId: "1867000000000039595" },
  { id: "t3", signature: sig(3), kind: "prediction", venue: "jupiter", question: "Will SOL close above $150 on Dec 31?", outcome: "Yes", stakeUsd: 20, priceCents: 42, status: "open", pnl: null, date: "2026-12-13T21:40:00Z", tweetId: "1867000000000047514" },
  { id: "t4", signature: sig(4), kind: "swap", venue: "meteora", from: { symbol: "USDC", amount: "40" }, to: { symbol: "JUP", amount: "49.2" }, valueUsd: 40, pnl: -0.42, date: "2026-12-13T18:02:00Z", tweetId: "1867000000000015838" },
  { id: "t5", signature: sig(5), kind: "perp", venue: "drift", market: "BTC", side: "short", leverage: 3, sizeUsd: 150, entry: 104_250, status: "closed", pnl: -6.3, date: "2026-12-12T16:30:00Z", tweetId: "1867000000000055433" },
  { id: "t6", signature: sig(6), kind: "swap", venue: "raydium", from: { symbol: "SOL", amount: "0.2" }, to: { symbol: "BONK", amount: "1.3M" }, valueUsd: 28.5, pnl: 1.7, date: "2026-12-11T15:12:00Z", tweetId: "1867000000000023757" },
  { id: "t7", signature: sig(7), kind: "prediction", venue: "jupiter", question: "Will ETH flip $4k this week?", outcome: "No", stakeUsd: 15, priceCents: 58, status: "won", pnl: 10.86, date: "2026-12-10T10:15:00Z", tweetId: "1867000000000063352" },
  { id: "t8", signature: sig(8), kind: "swap", venue: "orca", from: { symbol: "WIF", amount: "10" }, to: { symbol: "SOL", amount: "0.14" }, valueUsd: 20.1, pnl: 0.7, date: "2026-12-09T13:30:00Z", tweetId: "1867000000000031676" },
];

export const tradeSize = (t: Trade) => (t.kind === "swap" ? t.valueUsd : t.kind === "perp" ? t.sizeUsd : t.stakeUsd);

export const tradeAssets = (t: Trade): Assets => ({
  venue: t.venue,
  tokens: t.kind === "swap" ? [t.from.symbol, t.to.symbol] : t.kind === "perp" ? [t.market] : [],
});

export type ActivityKind = "swap" | "send" | "receive" | "perp" | "prediction";
export type Activity = Assets & { id: string; kind: ActivityKind; summary: string; date: string; signature: string; tweetId?: string };

export const ACTIVITY: Activity[] = [
  { id: "a1", signature: sig(9), kind: "swap", summary: "0.5 SOL → 71.2 USDC", tokens: ["SOL", "USDC"], venue: "jupiter", date: "2026-12-14T11:20:00Z", tweetId: "1867000000000007919" },
  { id: "a2", signature: sig(10), kind: "perp", summary: "Long SOL 5× · $250", tokens: ["SOL"], venue: "jupiter", date: "2026-12-14T08:05:00Z", tweetId: "1867000000000039595" },
  { id: "a3", signature: sig(11), kind: "prediction", summary: "Yes · SOL above $150 on Dec 31", tokens: [], venue: "jupiter", date: "2026-12-13T21:40:00Z", tweetId: "1867000000000047514" },
  { id: "a4", signature: sig(12), kind: "swap", summary: "40 USDC → 49.2 JUP", tokens: ["USDC", "JUP"], venue: "meteora", date: "2026-12-13T18:02:00Z", tweetId: "1867000000000015838" },
  { id: "a5", signature: sig(13), kind: "perp", summary: "Short BTC 3× · $150", tokens: ["BTC"], venue: "drift", date: "2026-12-12T16:30:00Z", tweetId: "1867000000000055433" },
  { id: "a6", signature: sig(14), kind: "receive", summary: "1.2 SOL from 7xKX…gAsU", tokens: ["SOL"], date: "2026-12-12T09:41:00Z" },
  { id: "a7", signature: sig(15), kind: "swap", summary: "0.2 SOL → 1.3M BONK", tokens: ["SOL", "BONK"], venue: "raydium", date: "2026-12-11T15:12:00Z", tweetId: "1867000000000023757" },
  { id: "a8", signature: sig(16), kind: "send", summary: "25 USDC to 9WzD…AWWM", tokens: ["USDC"], date: "2026-12-10T21:55:00Z" },
  { id: "a9", signature: sig(17), kind: "swap", summary: "10 WIF → 0.14 SOL", tokens: ["WIF", "SOL"], venue: "orca", date: "2026-12-09T13:30:00Z", tweetId: "1867000000000031676" },
];

export type Invocation = Assets & {
  id: string;
  text: string;
  status: "executed" | "rejected" | "failed" | "processing";
  reason?: string;
  date: string;
  tweetId: string;
  signature?: string; // absent when rejected before sending
  feeSol: number; // network + priority fee paid
};

export const INVOCATIONS: Invocation[] = [
  { id: "i1", tweetId: "1867000000000007919", signature: sig(101), feeSol: 8.5e-05, text: "@bettrbot0 sell 0.5 SOL for USDC", status: "executed", tokens: ["SOL", "USDC"], venue: "jupiter", date: "2026-12-14T11:19:00Z" },
  { id: "i2", tweetId: "1867000000000039595", signature: sig(105), feeSol: 0.00012, text: "@bettrbot0 long SOL 5x with $50", status: "executed", tokens: ["SOL"], venue: "jupiter", date: "2026-12-14T08:04:00Z" },
  { id: "i3", tweetId: "1867000000000047514", signature: sig(106), feeSol: 9.5e-05, text: "@bettrbot0 bet $20 YES on SOL > $150 by Dec 31", status: "executed", tokens: [], venue: "jupiter", date: "2026-12-13T21:39:00Z" },
  { id: "i4", tweetId: "1867000000000015838", signature: sig(102), feeSol: 8.5e-05, text: "@bettrbot0 buy $40 of JUP", status: "executed", tokens: ["USDC", "JUP"], venue: "meteora", date: "2026-12-13T18:01:00Z" },
  { id: "i5", tweetId: "1867000000000071271", feeSol: 0, text: "@bettrbot0 ape 5 SOL into BONK", status: "rejected", reason: "Exceeds max SOL per trade", tokens: ["SOL", "BONK"], date: "2026-12-12T08:10:00Z" },
  { id: "i6", tweetId: "1867000000000079190", feeSol: 0, text: "@bettrbot0 short BTC 20x", status: "rejected", reason: "Leverage above 10× limit", tokens: ["BTC"], venue: "drift", date: "2026-12-11T19:45:00Z" },
  { id: "i7", tweetId: "1867000000000031676", signature: sig(104), feeSol: 0.000105, text: "@bettrbot0 swap my WIF to SOL", status: "failed", reason: "Slippage exceeded", tokens: ["WIF", "SOL"], venue: "orca", date: "2026-12-09T13:20:00Z" },
];

export const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumSignificantDigits: n < 1 ? 3 : undefined });

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
