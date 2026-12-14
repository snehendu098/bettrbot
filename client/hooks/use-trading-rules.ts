import { usePrivy } from "@privy-io/react-auth";
import { useCallback, useEffect, useState } from "react";

import { api, type TradingRules, type TradingRulesInput } from "@/lib/api";

export function useTradingRules(isEnabled: boolean) {
  const { getAccessToken } = usePrivy();
  const [rules, setRules] = useState<TradingRules | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () => api.getTradingRules(getAccessToken).then(setRules, (e) => setError(e instanceof Error ? e.message : "Request failed")),
    [getAccessToken],
  );

  useEffect(() => {
    if (isEnabled) load();
  }, [isEnabled, load]);

  /** Also creates/updates the user's Privy policy server-side; throws ApiError on invalid rules. */
  const save = useCallback(
    async (input: TradingRulesInput) => {
      const saved = await api.putTradingRules(getAccessToken, input);
      setRules(saved);
      return saved;
    },
    [getAccessToken],
  );

  return { rules: isEnabled ? rules : null, error: isEnabled ? error : null, retry: () => {
      setError(null);
      load();
    }, save };
}
