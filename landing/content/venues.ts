export type Venue = { name: string; logo: string; url?: string };

/** Where trades settle (spot routes across the DEXes, perps on Phoenix), plus the data every buy is checked against. */
export const VENUES = {
  jupiter: { name: "Jupiter", logo: "/venues/jupiter.jpg", url: "https://jup.ag" },
  meteora: { name: "Meteora", logo: "/venues/meteora.jpg", url: "https://meteora.ag" },
  raydium: { name: "Raydium", logo: "/venues/raydium.jpg", url: "https://raydium.io" },
  phoenix: { name: "Phoenix", logo: "/venues/phoenix.png", url: "https://phoenix.trade" },
  orca: { name: "Orca", logo: "/venues/orca.jpg", url: "https://www.orca.so" },
  pumpswap: { name: "PumpSwap", logo: "/venues/pumpswap.jpg", url: "https://swap.pump.fun" },
  solana: { name: "Solana", logo: "/venues/solana.png" },
  // official CoinGecko mark, unmodified, linked to the API it powers bettr with
  coingecko: { name: "CoinGecko", logo: "/brand/coingecko-mark.svg", url: "https://www.coingecko.com/en/api" },
} satisfies Record<string, Venue>;
