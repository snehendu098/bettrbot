"use client";

import Link from "next/link";
import { useState } from "react";

import { ConfirmTrade, type TradeIntent } from "@/components/confirm-trade";
import { FollowingTable } from "@/components/following-table";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Empty, ErrorState, SkeletonRows } from "@/components/ui/states";
import { WalletSheet } from "@/components/wallet-sheet";
import { useHoldings } from "@/hooks/use-data";
import { useFollows } from "@/hooks/use-follows";

export default function Following() {
  const { data, error, loading, retry } = useFollows();
  const holdings = useHoldings();
  const [wallet, setWallet] = useState<string | null>(null);
  const [intent, setIntent] = useState<TradeIntent | null>(null);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Following" subtitle="Wallets you follow: their PnL and latest trades.">
        <Button variant="outline" className="h-10 rounded-full px-4" nativeButton={false} render={<Link href="/wallets" />}>
          Look up a wallet
        </Button>
      </PageHeader>
      {loading ? (
        // PnL is fetched per wallet on a cold cache, so this can take a few seconds.
        <SkeletonRows rows={6} />
      ) : error ? (
        <ErrorState what="followed wallets" onRetry={retry} />
      ) : !data?.length ? (
        <Empty
          title="Follow wallets to watch their trades."
          hint={
            <Link href="/wallets" className="font-medium text-foreground underline-offset-4 hover:underline">
              Look up a wallet
            </Link>
          }
        />
      ) : (
        <FollowingTable rows={data} onOpen={setWallet} full />
      )}
      <WalletSheet address={wallet} holdings={holdings.data?.tokens ?? []} onClose={() => setWallet(null)} onTrade={setIntent} />
      <ConfirmTrade intent={intent} onClose={() => setIntent(null)} />
    </div>
  );
}
