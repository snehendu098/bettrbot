import { useMemo } from "react";

import type { TokenRef } from "@/components/asset-avatar";
import { useHoldings } from "@/hooks/use-data";

/** Resolves activity symbols to logos via current holdings (tokens no longer held show initials). */
export function useTokenRefs() {
  const { data } = useHoldings();
  const images = useMemo(() => new Map(data?.tokens.map((t) => [t.symbol, t.image]) ?? []), [data]);
  return (symbols: string[]): TokenRef[] => symbols.map((symbol) => ({ symbol, image: images.get(symbol) }));
}
