/* eslint-disable @next/next/no-img-element -- official brand SVGs, used unmodified at their own aspect */
// CoinGecko attribution per their guide: official lockup, unmodified, linked. Light lockup on light, dark on dark.

const CG_URL = "https://www.coingecko.com/en/api?utm_source=bettr&utm_medium=referral";

export function CoinGeckoAttribution() {
  return (
    <a
      href={CG_URL}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
    >
      Market data by
      <img src="/brand/coingecko-light.svg" alt="CoinGecko" className="h-3.5 w-auto dark:hidden" />
      <img src="/brand/coingecko-dark.svg" alt="CoinGecko" className="hidden h-3.5 w-auto dark:block" />
    </a>
  );
}
