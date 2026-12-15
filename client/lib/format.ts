export const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumSignificantDigits: Math.abs(n) < 1 && n !== 0 ? 3 : undefined });

export const signedUsd = (n: number) => `${n >= 0 ? "+" : "−"}${usd(Math.abs(n))}`;

/** "3m", "5h", "2d" ago from an ISO time. */
export const ago = (iso: string, now = Date.now()) => {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  return s < 3600 ? `${Math.max(1, Math.floor(s / 60))}m` : s < 86_400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86_400)}d`;
};

/** "in 3m", "in 5h", "in 2d" until an ISO time; "now" once it's (about) passed. */
export const until = (iso: string, now = Date.now()) => {
  const s = (new Date(iso).getTime() - now) / 1000;
  return s <= 30 ? "now" : `in ${s < 3600 ? `${Math.max(1, Math.round(s / 60))}m` : s < 86_400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86_400)}d`}`;
};

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
