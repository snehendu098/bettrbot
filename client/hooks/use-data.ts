import { useEffect, useState } from "react";

import { useLiveData } from "@/hooks/use-live-data";
import { api, type GetToken, type PortfolioRange, publicConfig } from "@/lib/api";

// Many components watch the same resource; refetches fire together (SSE/interval/focus), so share one request.
const inflight = new Map<string, Promise<unknown>>();
function shared<T>(key: string, fetcher: (t: GetToken) => Promise<T>) {
  return (t: GetToken) => {
    let p = inflight.get(key) as Promise<T> | undefined;
    if (!p) {
      p = fetcher(t).finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    return p;
  };
}

const holdings = shared("holdings", api.holdings);
const activity = shared("activity", (t) => api.activity(t, { limit: 50 }));
const posts = shared("posts", api.listPosts);
const perps = shared("perps", api.perpAccounts);
const predictions = shared("predictions", api.predictPositions);

export const useHoldings = () => useLiveData(["holdings"], holdings);
export const useActivity = () => useLiveData(["activity"], activity);
export const usePortfolio = (range: PortfolioRange) => useLiveData(["holdings"], (t) => api.portfolio(t, range), range);
export const usePosts = () => useLiveData(["posts"], posts);
export const usePerpAccounts = () => useLiveData(["positions"], perps);
export const usePredictPositions = () => useLiveData(["positions"], predictions);

/** Server's public flags. Unknown until loaded; money actions stay disabled until then. */
export function usePublicConfig() {
  const [dryRun, setDryRun] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    publicConfig().then(
      (c) => setDryRun(c.dry_run),
      () => setDryRun(true), // fail closed: never enable money buttons on an unknown config
    );
  }, []);
  return { dryRun };
}
