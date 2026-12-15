/** How bettr keeps a trade from going wrong; each heads a docs page. */
export const NOTES: { tag: string; title: string; slug: string }[] = [
  { tag: "SAFETY", title: "Checking every buy against CoinGecko onchain data before it's signed", slug: "safety" },
  { tag: "CUSTODY", title: "A scoped signer that trades only inside your limits", slug: "quickstart" },
  { tag: "ROUTING", title: "Quoting Jupiter, Meteora, Orca, Raydium and PumpSwap from the deepest pool", slug: "spot" },
  { tag: "ORDERS", title: "Limit, market-cap and TP/SL orders that wait for their price", slug: "waiting-orders" },
];

/** Brick colour pairs for the bands under the notes, one per note. */
export const NOTE_BANDS: [string, string][] = [
  ["#1d4ed8", "#f9a8d4"],
  ["#f9a8d4", "#ef1f3a"],
  ["#facc15", "#16a34a"],
  ["#16a34a", "#1d4ed8"],
];
