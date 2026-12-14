import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";

// Used to fetch blockhashes for client-built txs, and by Privy to broadcast signed ones.
export const SOLANA_RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
const wsUrl = SOLANA_RPC_URL.replace(/^http/, "ws");

export const rpc = createSolanaRpc(SOLANA_RPC_URL);
export const rpcSubscriptions = createSolanaRpcSubscriptions(wsUrl);
