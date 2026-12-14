import { usePrivy, useSigners } from "@privy-io/react-auth";
import { useCallback } from "react";

import { api, type Account } from "@/lib/api";
import { PRIVY_SIGNER_ID } from "@/lib/config";

/**
 * Grants or revokes the bot's signer on the user's embedded wallet. The signer is always bound
 * to the user's trading-rules policy, so save rules first; the server verifies the grant with Privy.
 */
export function useBotSigner() {
  const { getAccessToken } = usePrivy();
  const { addSigners, removeSigners } = useSigners();

  const enable = useCallback(
    async (walletAddress: string, policyId: string): Promise<Account> => {
      await addSigners({ address: walletAddress, signers: [{ signerId: PRIVY_SIGNER_ID, policyIds: [policyId] }] });
      return api.setBotSigner(getAccessToken, true);
    },
    [addSigners, getAccessToken],
  );

  const disable = useCallback(
    async (walletAddress: string): Promise<Account> => {
      await removeSigners({ address: walletAddress });
      return api.setBotSigner(getAccessToken, false);
    },
    [removeSigners, getAccessToken],
  );

  return { enable, disable };
}
