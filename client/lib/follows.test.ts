import { expect, test } from "bun:test";

import { emptyFollows, followsFor, type FollowsSnap } from "./follows";

const alice: FollowsSnap = { owner: "did:privy:alice", data: [{ address: "A", label: "x", followed_at: "", realized_pnl_usd: 1, unrealized_pnl_usd: 0, last_trade_at: null }], loading: false, at: 123 };

test("follows cache never crosses users", () => {
  expect(followsFor(alice, "did:privy:alice")).toBe(alice); // same user: kept
  expect(followsFor(alice, "did:privy:bob")).toEqual(emptyFollows("did:privy:bob")); // account switch: cleared
  expect(followsFor(alice, null)).toEqual(emptyFollows(null)); // signed out: cleared
  expect(followsFor(alice, "did:privy:bob").data).toBeUndefined();
});
