import { usePrivy } from "@privy-io/react-auth";
import { useEffect, useState } from "react";

import { api, type GetToken, type PerpAccount, type PredictPosition } from "@/lib/api";

type Slice<T> = { data?: T; error?: string };
type Positions = { loading: boolean; perps: Slice<PerpAccount[]>; predictions: Slice<PredictPosition[]> };

const settle = <T,>(r: PromiseSettledResult<T>): Slice<T> =>
  r.status === "fulfilled" ? { data: r.value } : { error: r.reason instanceof Error ? r.reason.message : "Request failed" };

async function load(t: GetToken): Promise<Positions> {
  const [perps, predictions] = await Promise.allSettled([api.perpAccounts(t), api.predictPositions(t)]);
  return { loading: false, perps: settle(perps), predictions: settle(predictions) };
}

/** Live perp accounts + prediction positions. Each slice fails independently. */
export function usePositions() {
  const { ready, authenticated, getAccessToken } = usePrivy();
  const [state, setState] = useState<Positions>({ loading: true, perps: {}, predictions: {} });

  useEffect(() => {
    if (!ready || !authenticated) return;
    let live = true;
    load(getAccessToken).then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, [ready, authenticated, getAccessToken]);

  const retry = () => {
    setState((s) => ({ ...s, loading: true }));
    load(getAccessToken).then(setState);
  };

  return { ...state, retry };
}
