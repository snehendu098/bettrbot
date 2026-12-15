import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";

import { SERVER_URL } from "@/lib/config";

// Used to fetch blockhashes for client-built txs, and by Privy to simulate and broadcast.
// Defaults to the API's proxy: the public RPC rejects browser origins, and the server's own RPC
// key must not ship to the client.
export const SOLANA_RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? `${SERVER_URL}/rpc`;
// Public WS rejects browsers too: every signAndSendTransaction passes `optimisticBroadcast` so
// Privy never waits on it; callers confirm over HTTP (server-side or by refetching).
const wsUrl = process.env.NEXT_PUBLIC_SOLANA_WS_URL ?? "wss://api.mainnet-beta.solana.com";

export const rpc = createSolanaRpc(SOLANA_RPC_URL);
export const rpcSubscriptions = createSolanaRpcSubscriptions(wsUrl);
