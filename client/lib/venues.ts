// Static protocol assets (names + logos). Venue keys match the server's `venue` field.
export const VENUES = {
  jupiter: { name: "Jupiter", logo: "/dex/jupiter.jpg" },
  jupiter_predict: { name: "Jupiter Predict", logo: "/dex/jupiter.jpg" },
  meteora: { name: "Meteora", logo: "/dex/meteora.jpg" },
  orca: { name: "Orca", logo: "/dex/orca.jpg" },
  raydium: { name: "Raydium", logo: "/dex/raydium.jpg" },
  pumpswap: { name: "PumpSwap", logo: "/dex/pumpswap.jpg" },
  phoenix: { name: "Phoenix", logo: "/dex/phoenix.jpg" },
} as const;

export type Venue = keyof typeof VENUES;

/** Server sends venue as a plain string; unknown ones render without a logo. */
export const venueOf = (v: string | null | undefined) => (v && v in VENUES ? VENUES[v as Venue] : undefined);
