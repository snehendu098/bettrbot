export type Venue = { name: string; logo: string; url?: string };

/** Where trades settle: spot routes across the DEXes, perps on Phoenix and Pacifica. */
export const VENUES = {
  jupiter: { name: "Jupiter", logo: "/venues/jupiter.jpg", url: "https://jup.ag" },
  meteora: { name: "Meteora", logo: "/venues/meteora.jpg", url: "https://meteora.ag" },
  raydium: { name: "Raydium", logo: "/venues/raydium.jpg", url: "https://raydium.io" },
  phoenix: { name: "Phoenix", logo: "/venues/phoenix.png", url: "https://phoenix.trade" },
  pacifica: { name: "Pacifica", logo: "/venues/pacifica.png", url: "https://pacifica.fi" },
  orca: { name: "Orca", logo: "/venues/orca.jpg", url: "https://www.orca.so" },
  pumpswap: { name: "PumpSwap", logo: "/venues/pumpswap.jpg", url: "https://swap.pump.fun" },
  solana: { name: "Solana", logo: "/venues/solana.png" },
} satisfies Record<string, Venue>;
