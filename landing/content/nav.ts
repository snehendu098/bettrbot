import { APP_URL, BOT_HANDLE, docs, EXTENSION_URL, X_URL } from "./links";
import { VENUES } from "./venues";

export type NavItem = {
  name: string;
  desc: string;
  href: string;
  /** Three tones for the card visual: base, large circle, small circle. */
  colors: [string, string, string];
  /** Shown in the middle of the card visual (venue logos). */
  logo?: string;
};
export type NavGroup = { title?: string; items: NavItem[] };
export type NavMenu = { label: string; groups: NavGroup[] };

const YELLOW: NavItem["colors"] = ["#fcd116", "#e0a800", "#ffe680"];
const BLUE: NavItem["colors"] = ["#14bfe6", "#0b8fb3", "#8ee3f5"];
const PINK: NavItem["colors"] = ["#ff1f5a", "#c8103f", "#ff9db6"];

export const NAV_MENUS: NavMenu[] = [
  {
    label: "Venues",
    groups: [
      {
        title: "Spot",
        items: [
          { name: VENUES.jupiter.name, desc: "Routes a buy across every Solana DEX.", href: VENUES.jupiter.url, colors: YELLOW, logo: VENUES.jupiter.logo },
          { name: VENUES.meteora.name, desc: "Dynamic liquidity pools.", href: VENUES.meteora.url, colors: PINK, logo: VENUES.meteora.logo },
          { name: VENUES.orca.name, desc: "Concentrated liquidity pools.", href: VENUES.orca.url, colors: YELLOW, logo: VENUES.orca.logo },
          { name: VENUES.raydium.name, desc: "AMM and CLMM pools.", href: VENUES.raydium.url, colors: BLUE, logo: VENUES.raydium.logo },
          { name: VENUES.pumpswap.name, desc: "Pools for tokens launched on pump.fun.", href: VENUES.pumpswap.url, colors: BLUE, logo: VENUES.pumpswap.logo },
        ],
      },
      {
        title: "Perps",
        items: [
          { name: VENUES.phoenix.name, desc: "Longs and shorts with TP, SL and trailing stops.", href: VENUES.phoenix.url, colors: PINK, logo: VENUES.phoenix.logo },
        ],
      },
    ],
  },
  {
    label: "Products",
    groups: [
      {
        items: [
          { name: "X bot", desc: `Tag @${BOT_HANDLE} in a post to trade from your timeline.`, href: X_URL, colors: PINK },
          { name: "Web app", desc: "Portfolio, trades, rules and open orders in one place.", href: APP_URL, colors: YELLOW },
          { name: "Extension", desc: "Autocomplete and live previews for trade posts on x.com.", href: EXTENSION_URL, colors: BLUE },
        ],
      },
    ],
  },
  {
    label: "Docs",
    groups: [
      {
        items: [
          { name: "Documentation", desc: "How bettr works, from first post to fill.", href: docs(), colors: YELLOW },
          { name: "Grammar", desc: "Every command the bot understands.", href: docs("grammar"), colors: BLUE },
          { name: "Extension", desc: "Install the browser extension.", href: EXTENSION_URL, colors: PINK },
          { name: "Safety", desc: "Your limits and the CoinGecko checks on every buy.", href: docs("safety"), colors: YELLOW },
        ],
      },
    ],
  },
];
