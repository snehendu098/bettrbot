export const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumSignificantDigits: Math.abs(n) < 1 && n !== 0 ? 3 : undefined });

export const signedUsd = (n: number) => `${n >= 0 ? "+" : "−"}${usd(Math.abs(n))}`;

export const cents = (p: number) => `${Math.round(p * 100)}¢`;

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
