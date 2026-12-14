"use client";

import { PrivyProvider } from "@privy-io/react-auth";
import { MotionConfig } from "motion/react";

import { PRIVY_APP_ID } from "@/lib/config";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        loginMethods: ["twitter"],
        appearance: { walletChainType: "solana-only" },
        embeddedWallets: {
          ethereum: { createOnLogin: "off" },
          solana: { createOnLogin: "users-without-wallets" },
        },
      }}
    >
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </PrivyProvider>
  );
}
