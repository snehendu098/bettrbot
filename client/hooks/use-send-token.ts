import { useSignAndSendTransaction, useWallets } from "@privy-io/react-auth/solana";
import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getBase58Decoder,
  getTransactionEncoder,
  type Instruction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
} from "@solana-program/token";
import { useCallback } from "react";

import { type Holding, SOL_MINT } from "@/lib/api";
import { rpc } from "@/lib/solana";
import { toBaseUnits } from "@/lib/units";

type SendInput = { from: string; to: string; token: Holding; amount: string };

/**
 * Builds a SOL or SPL (Token or Token-2022) transfer client-side and has the user's Privy wallet
 * sign and broadcast it. Creates the recipient's token account if missing (sender pays rent).
 * Returns the base58 signature.
 */
export function useSendToken() {
  const { wallets } = useWallets();
  const { signAndSendTransaction } = useSignAndSendTransaction();

  return useCallback(
    async ({ from, to, token, amount }: SendInput) => {
      const wallet = wallets.find((w) => w.address === from);
      if (!wallet) throw new Error("Wallet not connected");

      const owner = address(from);
      const recipient = address(to);
      const signer = createNoopSigner(owner); // the real signature comes from Privy below
      const units = toBaseUnits(amount, token.decimals);
      if (units <= BigInt(0)) throw new Error("Amount must be greater than 0");

      let instructions: Instruction[];
      if (token.mint === SOL_MINT) {
        instructions = [getTransferSolInstruction({ source: signer, destination: recipient, amount: units })];
      } else {
        const mint = address(token.mint);
        const tokenProgram = address(token.token_program);
        const [source] = await findAssociatedTokenPda({ owner, mint, tokenProgram });
        const [destination] = await findAssociatedTokenPda({ owner: recipient, mint, tokenProgram });
        instructions = [
          getCreateAssociatedTokenIdempotentInstruction({ payer: signer, ata: destination, owner: recipient, mint, tokenProgram }),
          getTransferCheckedInstruction(
            { source, mint, destination, authority: signer, amount: units, decimals: token.decimals },
            { programAddress: tokenProgram },
          ),
        ];
      }

      const { value: blockhash } = await rpc.getLatestBlockhash().send();
      const message = pipe(
        createTransactionMessage({ version: 0 }),
        (m) => setTransactionMessageFeePayer(owner, m),
        (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
        (m) => appendTransactionMessageInstructions(instructions, m),
      );
      const transaction = new Uint8Array(getTransactionEncoder().encode(compileTransaction(message)));
      const { signature } = await signAndSendTransaction({ transaction, wallet, chain: "solana:mainnet", options: { optimisticBroadcast: true } });
      return getBase58Decoder().decode(signature);
    },
    [wallets, signAndSendTransaction],
  );
}
