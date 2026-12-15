import { usePrivy } from "@privy-io/react-auth";
import { useEffect, useMemo, useRef, useState } from "react";

import type { TokenRef } from "@/components/asset-avatar";
import { useHoldings } from "@/hooks/use-data";
import { api, type GetToken } from "@/lib/api";

// CoinGecko logos for symbols no longer held, shared across pages for the session. null = looked up, none found.
const searched = new Map<string, Promise<string | null>>();

/** Logo of the deepest-liquidity CoinGecko match for the symbol (search returns deepest first). */
function lookupLogo(t: GetToken, symbol: string): Promise<string | null> {
  let p = searched.get(symbol);
  if (!p) {
    p = api.searchTokens(t, symbol).then(
      (rows) => {
        const exact = rows.filter((r) => r.symbol.toUpperCase() === symbol.toUpperCase());
        return (exact.length ? exact : rows).find((r) => r.image)?.image ?? null;
      },
      () => {
        searched.delete(symbol); // network/server error: allow a retry later
        return null;
      },
    );
    searched.set(symbol, p);
  }
  return p;
}

/**
 * Resolves activity symbols to logos: current holdings first, then a CoinGecko lookup for tokens no longer
 * held (sold, sent away). Symbols with no match keep their initials.
 */
export function useTokenRefs() {
  const { getAccessToken } = usePrivy();
  const { data } = useHoldings();
  const held = useMemo(() => new Map(data?.tokens.map((t) => [t.symbol, t.image]) ?? []), [data]);
  const [found, setFound] = useState<Record<string, string | null>>({});
  // symbols asked for during render that holdings couldn't resolve; looked up after render
  const missing = useRef(new Set<string>());

  useEffect(() => {
    if (!data) return; // wait for holdings so held tokens never trigger a search
    const todo = [...missing.current].filter((s) => !(s in found));
    missing.current.clear();
    for (const symbol of todo) {
      lookupLogo(getAccessToken, symbol).then((image) => setFound((prev) => ({ ...prev, [symbol]: image })));
    }
  });

  return (symbols: string[]): TokenRef[] =>
    symbols.map((symbol) => {
      const image = held.get(symbol) ?? found[symbol];
      if (image === undefined) missing.current.add(symbol);
      return { symbol, image };
    });
}
