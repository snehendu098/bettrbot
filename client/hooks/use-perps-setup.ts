import { usePrivy } from "@privy-io/react-auth";
import { useSignAndSendTransaction, useSignTransaction, useWallets } from "@privy-io/react-auth/solana";
import { getBase58Decoder, getBase64Decoder, getBase64Encoder } from "@solana/kit";
import { useCallback } from "react";

import { api, type PerpSetupStep, type PerpVenue } from "@/lib/api";

const base64ToBytes = (b64: string) => new Uint8Array(getBase64Encoder().encode(b64));
const bytesToBase64 = (bytes: Uint8Array) => getBase64Decoder().decode(bytes);
const bytesToBase58 = (bytes: Uint8Array) => getBase58Decoder().decode(bytes);

/**
 * Walks perps setup to the end: each step's transaction is signed by the user's own wallet; the
 * server only ever holds a trade-only delegate key. Phoenix: register (Phoenix co-signs), then
 * delegate + optional USDC deposit. Resumable: call `setup` again after any failure.
 */
export function usePerpsSetup() {
  const { getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const { signTransaction } = useSignTransaction();
  const { signAndSendTransaction } = useSignAndSendTransaction();

  const run = useCallback(
    async (walletAddress: string, step: PerpSetupStep): Promise<PerpSetupStep> => {
      const wallet = wallets.find((w) => w.address === walletAddress);
      if (!wallet) throw new Error("wallet not connected");
      while (step.step !== "done") {
        const transaction = base64ToBytes(step.transaction);
        if (step.step === "register") {
          const { signedTransaction } = await signTransaction({ transaction, wallet });
          step = await api.registerPhoenix(getAccessToken, bytesToBase64(signedTransaction));
        } else {
          const { signature } = await signAndSendTransaction({ transaction, wallet, options: { optimisticBroadcast: true } });
          step = await api.confirmPhoenix(getAccessToken, bytesToBase58(signature));
        }
      }
      return step;
    },
    [wallets, signTransaction, signAndSendTransaction, getAccessToken],
  );

  const setup = useCallback(
    async (walletAddress: string, venue: PerpVenue, depositUsdc?: string) =>
      run(walletAddress, await api.perpSetup(getAccessToken, venue, depositUsdc)),
    [run, getAccessToken],
  );

  /** Deposit or withdraw USDC (withdraw pays out to this wallet; Phoenix charges 0.50 USDC). */
  const moveFunds = useCallback(
    async (walletAddress: string, venue: PerpVenue, direction: "deposit" | "withdraw", usdc: string) => {
      const wallet = wallets.find((w) => w.address === walletAddress);
      if (!wallet) throw new Error("wallet not connected");
      const { transaction } = await api.perpFunds(getAccessToken, venue, direction, usdc);
      const { signature } = await signAndSendTransaction({ transaction: base64ToBytes(transaction), wallet, options: { optimisticBroadcast: true } });
      return bytesToBase58(signature);
    },
    [wallets, signAndSendTransaction, getAccessToken],
  );

  const deposit = useCallback(
    (walletAddress: string, venue: PerpVenue, usdc: string) => moveFunds(walletAddress, venue, "deposit", usdc),
    [moveFunds],
  );
  const withdraw = useCallback(
    (walletAddress: string, venue: PerpVenue, usdc: string) => moveFunds(walletAddress, venue, "withdraw", usdc),
    [moveFunds],
  );

  return { setup, deposit, withdraw };
}
