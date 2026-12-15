import { usePrivy } from "@privy-io/react-auth";
import { useCallback, useEffect, useSyncExternalStore } from "react";

import { api, type Follow, type GetToken } from "@/lib/api";
import { emptyFollows, followsFor, type FollowsSnap } from "@/lib/follows";

// Followed wallets, shared by every view (Positions tab, /following, /wallets, WalletSheet), so a
// follow in one shows everywhere. Mutations are optimistic and roll back on error.

const STALE_MS = 30_000; // the server caches PnL 30–60 s; refetch on mount after this
let snap: FollowsSnap = emptyFollows(null);
let inflight: Promise<void> | null = null;
const subs = new Set<() => void>();
const set = (s: Partial<FollowsSnap>) => {
  snap = { ...snap, ...s };
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
const message = (e: unknown) => (e instanceof Error ? e.message : "Request failed");

/** Switch the cache to `user` (clears it on sign-out or account switch). */
function own(user: string | null) {
  const next = followsFor(snap, user);
  if (next === snap) return;
  inflight = null; // a load for the previous user may still resolve: `load` drops it
  snap = next;
  subs.forEach((f) => f());
}

function load(t: GetToken) {
  if (inflight) return inflight;
  const owner = snap.owner;
  if (!snap.data) set({ loading: true, error: undefined });
  const req: Promise<void> = api
    .follows(t)
    .then(
      (data) => snap.owner === owner && set({ data, error: undefined, loading: false, at: Date.now() }),
      (e) => snap.owner === owner && set({ error: snap.data ? undefined : message(e), loading: false }), // keep last good data
    )
    .then(() => undefined)
    .finally(() => inflight === req && (inflight = null));
  inflight = req;
  return req;
}

/** Placeholder row until the server's PnL comes back. */
const pending = (address: string, label: string | null): Follow => ({
  address,
  label,
  followed_at: new Date().toISOString(),
  realized_pnl_usd: null,
  unrealized_pnl_usd: null,
  last_trade_at: null,
});

export function useFollows() {
  const { ready, authenticated, user, getAccessToken } = usePrivy();
  const userId = authenticated ? (user?.id ?? null) : null;
  const stored = useSyncExternalStore(subscribe, () => snap, () => snap);
  // Until the effect below re-owns the cache, never render another user's list.
  const s = followsFor(stored, userId);

  useEffect(() => {
    if (!ready) return;
    own(userId);
    if (userId && Date.now() - snap.at > STALE_MS) void load(getAccessToken);
  }, [ready, userId, getAccessToken]);

  /** Follow, or relabel when already followed. Throws the server's message (e.g. the 50-wallet cap). */
  const follow = useCallback(
    async (address: string, label?: string) => {
      const before = snap.data;
      const existing = before?.find((f) => f.address === address);
      const next = existing
        ? before!.map((f) => (f.address === address && label !== undefined ? { ...f, label: label || null } : f))
        : [pending(address, label || null), ...(before ?? [])];
      set({ data: next });
      try {
        await api.follow(getAccessToken, address, label);
        if (!existing) {
          // Fetch its PnL; if the list comes back without it yet (cache lag), keep the placeholder.
          await load(getAccessToken);
          if (snap.data && !snap.data.some((f) => f.address === address)) set({ data: [pending(address, label || null), ...snap.data] });
        }
      } catch (e) {
        set({ data: before });
        throw e;
      }
    },
    [getAccessToken],
  );

  const unfollow = useCallback(
    async (address: string) => {
      const before = snap.data;
      set({ data: before?.filter((f) => f.address !== address) });
      try {
        await api.unfollow(getAccessToken, address);
      } catch (e) {
        set({ data: before });
        throw e;
      }
    },
    [getAccessToken],
  );

  const retry = useCallback(() => void load(getAccessToken), [getAccessToken]);
  const isFollowing = (address: string) => !!s.data?.some((f) => f.address === address);

  return { data: s.data, error: s.error, loading: s.loading && !s.data, retry, follow, unfollow, isFollowing };
}
