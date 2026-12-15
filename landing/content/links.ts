import { VENUES } from "./venues";

export type Link = { label: string; href: string; external?: boolean };

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3002";
/** The web app (portfolio, rules, orders) and the docs site; set per deployment. */
export const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
export const DOCS_URL = process.env.NEXT_PUBLIC_DOCS_URL ?? "http://localhost:3001";
export const docs = (slug = "") => `${DOCS_URL}/${slug}`;

export const BOT_HANDLE = "bettrbot0";
export const X_URL = `https://x.com/${BOT_HANDLE}`;
export const COINGECKO_API_URL = "https://www.coingecko.com/en/api";

export const NAV_LINKS: Link[] = [
  { label: "Venues", href: "/#venues" },
  { label: "Safety", href: "/#security" },
  { label: "Docs", href: docs() },
];

export const FOOTER_COLUMNS: { title: string; links: Link[] }[] = [
  {
    title: "Venues",
    links: [
      { label: "Jupiter", href: VENUES.jupiter.url, external: true },
      { label: "Phoenix", href: VENUES.phoenix.url, external: true },
      { label: "Pacifica", href: VENUES.pacifica.url, external: true },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "Quickstart", href: docs("quickstart") },
      { label: "Commands", href: docs("grammar") },
      { label: "Safety & limits", href: docs("safety") },
    ],
  },
  {
    title: "Data",
    links: [
      { label: "CoinGecko API", href: COINGECKO_API_URL, external: true },
      { label: "How bettr uses it", href: docs("coingecko") },
    ],
  },
];
