/** A coin (token logo in /public/tokens); `tag` marks the ones with perps too. */
export type Market = { name: string; logo: string; tag?: string };

export const MARKETS: Market[] = [
  { name: "SOL", logo: "/tokens/sol.png", tag: "Perp" },
  { name: "BTC", logo: "/tokens/btc.png", tag: "Perp" },
  { name: "ETH", logo: "/tokens/eth.png", tag: "Perp" },
  { name: "JUP", logo: "/tokens/jup.png" },
  { name: "BONK", logo: "/tokens/bonk.jpg" },
  { name: "WIF", logo: "/tokens/wif.jpg" },
  { name: "PUMP", logo: "/tokens/pump.jpg" },
  { name: "HYPE", logo: "/tokens/hype.jpg", tag: "Perp" },
  { name: "DOGE", logo: "/tokens/doge.png", tag: "Perp" },
  { name: "SUI", logo: "/tokens/sui.png", tag: "Perp" },
  { name: "XRP", logo: "/tokens/xrp.png", tag: "Perp" },
  { name: "LINK", logo: "/tokens/link.png", tag: "Perp" },
  { name: "AVAX", logo: "/tokens/avax.png", tag: "Perp" },
  { name: "PEPE", logo: "/tokens/pepe.jpg", tag: "Perp" },
  { name: "ADA", logo: "/tokens/ada.png", tag: "Perp" },
];
