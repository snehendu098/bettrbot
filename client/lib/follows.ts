import type { Follow } from "@/lib/api";

/** The shared followed-wallets cache, owned by one signed-in user (`owner` = Privy user id). */
export type FollowsSnap = { owner: string | null; data?: Follow[]; error?: string; loading: boolean; at: number };

export const emptyFollows = (owner: string | null): FollowsSnap => ({ owner, loading: true, at: 0 });

/** The cache for `user`: the same one if they own it, else a fresh empty one (sign-out or account switch). */
export const followsFor = (snap: FollowsSnap, user: string | null): FollowsSnap => (snap.owner === user ? snap : emptyFollows(user));
