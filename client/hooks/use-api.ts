import { usePrivy } from "@privy-io/react-auth";
import { useEffect, useReducer, useState } from "react";

import { ApiError, type GetToken } from "@/lib/api";

type State<T> = { key: string; data?: T; error?: ApiError | Error };

/**
 * One-off authed GET keyed by `key` (null = idle). Refetches when the key changes or on retry.
 * For data that isn't pushed live (wallet trades, top traders, perp stats).
 */
export function useApi<T>(key: string | null, fetcher: (t: GetToken) => Promise<T>) {
  const { ready, authenticated, getAccessToken } = usePrivy();
  const [state, setState] = useState<State<T>>({ key: "" });
  const [attempt, retry] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (!key || !ready || !authenticated) return;
    let live = true;
    fetcher(getAccessToken).then(
      (data) => live && setState({ key, data }),
      (error) => live && setState({ key, error: error instanceof Error ? error : new Error("Request failed") }),
    );
    return () => {
      live = false;
    };
    // fetcher is a fresh closure each render; the key names the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt, ready, authenticated, getAccessToken]);

  const current = state.key === key ? state : undefined;
  const status = current?.error instanceof ApiError ? current.error.status : undefined;
  return { data: current?.data, error: current?.error, status, loading: !!key && !current, retry };
}
