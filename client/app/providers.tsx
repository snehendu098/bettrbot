"use client";

import { PrivyProvider } from "@privy-io/react-auth";
import { MotionConfig } from "motion/react";
import { ThemeProvider, useTheme } from "next-themes";

import { SmoothScroll } from "@/components/smooth-scroll";
import { PRIVY_APP_ID } from "@/lib/config";
import { rpc, rpcSubscriptions } from "@/lib/solana";

function Privy({ children }: { children: React.ReactNode }) {
  const { resolvedTheme } = useTheme();
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        loginMethods: ["twitter"],
        appearance: { walletChainType: "solana-only", theme: resolvedTheme === "dark" ? "dark" : "light" },
        embeddedWallets: {
          ethereum: { createOnLogin: "off" },
          solana: { createOnLogin: "users-without-wallets" },
        },
        // Privy broadcasts signed txs through this RPC (sends, Phoenix deposit/withdraw).
        solana: { rpcs: { "solana:mainnet": { rpc, rpcSubscriptions, blockExplorerUrl: "https://solscan.io" } } },
      }}
    >
      {children}
    </PrivyProvider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <Privy>
        <MotionConfig reducedMotion="user">
          <SmoothScroll>{children}</SmoothScroll>
        </MotionConfig>
      </Privy>
    </ThemeProvider>
  );
}
