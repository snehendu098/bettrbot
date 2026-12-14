import { usePrivy } from "@privy-io/react-auth";
import { useCallback, useEffect, useRef, useState } from "react";

import { type LiveKind, useLiveRefetch } from "@/hooks/use-live";
import type { GetToken } from "@/lib/api";

type State<T> = { key: string; data?: T; error?: string };

/**
 * Live server data: refetched on matching SSE events, every 30 s and on focus (via useLiveRefetch).
 * `key` identifies the query (e.g. chart range); changing it refetches and hides the old data.
 * A failed refetch keeps the last good data; `error` only shows when there is nothing to show.
 */
export function useLiveData<T>(kinds: LiveKind[], fetcher: (t: GetToken) => Promise<T>, key = "") {
  const { ready, authenticated, getAccessToken } = usePrivy();
  const enabled = ready && authenticated;
  const [state, setState] = useState<State<T>>({ key });
  const fetchRef = useRef(fetcher);
  useEffect(() => {
    fetchRef.current = fetcher;
  }, [fetcher]);

  const load = useCallback(async () => {
    try {
      const data = await fetchRef.current(getAccessToken);
      setState({ key, data });
    } catch (e) {
      setState((s) => (s.key === key ? { ...s, error: e instanceof Error ? e.message : "Request failed" } : { key, error: "Request failed" }));
    }
  }, [getAccessToken, key]);

  useLiveRefetch(kinds, load, enabled);

  // useLiveRefetch only reruns on events; a new key needs its own fetch.
  const firstKey = useRef(key);
  useEffect(() => {
    if (enabled && key !== firstKey.current) load();
  }, [enabled, key, load]);

  const current = state.key === key ? state : { key };
  return {
    data: current.data,
    error: current.data === undefined ? current.error : undefined,
    loading: current.data === undefined && !current.error,
    retry: () => {
      setState({ key });
      load();
    },
  };
}
