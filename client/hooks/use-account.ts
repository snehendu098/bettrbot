import { usePrivy } from "@privy-io/react-auth";
import { useCallback, useEffect, useState } from "react";

import { api, type Account } from "@/lib/api";

/** Mirrors the Privy user into the backend after login, and again once the embedded wallet exists. */
export function useAccount() {
  const { ready, authenticated, user, getAccessToken } = usePrivy();
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const solanaWallet = user?.linkedAccounts.find(
    (a) => a.type === "wallet" && a.chainType === "solana" && a.walletClientType === "privy",
  );
  const walletAddress = solanaWallet && "address" in solanaWallet ? solanaWallet.address : null;

  const sync = useCallback(
    () => api.syncAccount(getAccessToken).then(setAccount, setError),
    [getAccessToken],
  );

  useEffect(() => {
    if (ready && authenticated) sync();
  }, [ready, authenticated, walletAddress, sync]);

  return {
    isReady: ready,
    isAuthenticated: authenticated,
    account: authenticated ? account : null,
    error,
    setAccount,
    refresh: sync,
  };
}
