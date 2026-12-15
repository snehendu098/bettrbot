"use client";

import { usePrivy } from "@privy-io/react-auth";
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, AtSign, Wallet, X } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";

import { ActivityList } from "@/components/activity-list";
import { PortfolioChart } from "@/components/portfolio-chart";
import { Positions } from "@/components/positions";
import { DepositDialog, SwapDialog, type Target, WithdrawDialog } from "@/components/wallet-dialogs";
import { BOT_USERNAME } from "@/lib/config";
import { Cmd, Empty, ErrorState, SkeletonRows } from "@/components/ui/states";
import { useActivity, useHoldings } from "@/hooks/use-data";
import { useStoredFlag } from "@/hooks/use-stored-flag";
import { SOL_MINT, type SwapAsset } from "@/lib/api";
import { useTokenRefs } from "@/hooks/use-token-images";

const focus = "outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2 ring-offset-background";
const press = { whileTap: { scale: 0.98 }, transition: { type: "spring", duration: 0.25, bounce: 0.3 } } as const;
const tile = `flex h-32 cursor-pointer bg-primary transition-colors duration-150 hover:bg-primary/90 dark:bg-neutral-800 dark:text-neutral-50 dark:hover:bg-neutral-700 flex-col items-start justify-between rounded-3xl p-4 text-base font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60 ${focus}`;
// Icon disc inside each tile.
const orb = "grid size-11 place-items-center rounded-full bg-primary-foreground/10 dark:bg-white/10 [&_svg]:size-5 [&_svg]:stroke-[1.5]";

export default function Portfolio() {
  const { user } = usePrivy();
  const wallet = user?.wallet?.address;
  const [dialog, setDialog] = useState<"deposit" | "withdraw" | "swap" | null>(null);
  const [depositTarget, setDepositTarget] = useState<Target>("wallet");
  const [swapFrom, setSwapFrom] = useState<SwapAsset>("SOL");
  const openSwap = (from: SwapAsset) => {
    setSwapFrom(from);
    setDialog("swap");
  };
  const openDeposit = (target: Target) => {
    setDepositTarget(target);
    setDialog("deposit");
  };
  const onOpenChange = (o: boolean) => !o && setDialog(null);

  return (
    <>
    <EmptyWalletBanner wallet={wallet} onAddFunds={() => openDeposit("wallet")} />
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section aria-label="Portfolio value" className="min-w-0">
        <PortfolioChart />
      </section>

      <section aria-label="Actions" className="flex flex-col gap-2.5 self-start">
        <div className="grid grid-cols-2 gap-3">
          <motion.button {...press} className={tile} onClick={() => openDeposit("wallet")}>
            <span className={orb}>
              <ArrowDownToLine />
            </span>
            Deposit
          </motion.button>
          <motion.button {...press} className={tile} onClick={() => setDialog("withdraw")}>
            <span className={orb}>
              <ArrowUpFromLine />
            </span>
            Withdraw
          </motion.button>
          <motion.button {...press} className={tile} onClick={() => openSwap("SOL")}>
            <span className={orb}>
              <ArrowLeftRight />
            </span>
            Swap
          </motion.button>
          <motion.a
            {...press}
            className={tile}
            href={`https://x.com/intent/post?text=${encodeURIComponent(`@${BOT_USERNAME} `)}`}
            target="_blank"
            rel="noreferrer"
          >
            <span className={orb}>
              <AtSign />
            </span>
            Trade on X
          </motion.a>
        </div>
        <DepositDialog key={depositTarget} initialTarget={depositTarget} open={dialog === "deposit"} onOpenChange={onOpenChange} wallet={wallet} />
        <WithdrawDialog open={dialog === "withdraw"} onOpenChange={onOpenChange} wallet={wallet} />
        <SwapDialog key={swapFrom} initialFrom={swapFrom} open={dialog === "swap"} onOpenChange={onOpenChange} wallet={wallet} />
      </section>

      <Positions onSetupPhoenix={() => openDeposit("phoenix")} onSwap={openSwap} />

      <section aria-labelledby="activity-h">
        <div className="flex items-baseline justify-between">
          <h2 id="activity-h" className="text-lg font-semibold">Recent activity</h2>
          <Link href="/history" className="text-sm text-muted-foreground hover:text-foreground">
            View all
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">Latest swaps, positions and transfers</p>
        <div className="mt-2">
          <RecentActivity />
        </div>
      </section>
    </div>
    </>
  );
}

function EmptyWalletBanner({ wallet, onAddFunds }: { wallet?: string; onAddFunds: () => void }) {
  const sol = useHoldings().data?.tokens.find((t) => t.mint === SOL_MINT)?.balance;
  const [dismissed, dismiss] = useStoredFlag(wallet ? `bettr:empty-banner-dismissed:${wallet}` : null);
  if (sol !== 0 || dismissed) return null;
  return (
    <div role="status" className="mb-6 flex items-center gap-3 rounded-2xl border bg-muted/60 py-2 pl-4 pr-2 text-sm">
      <Wallet className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex-1">
        <span className="font-medium">Wallet empty:</span> add funds to start trading.
      </span>
      <button onClick={onAddFunds} className={`cursor-pointer rounded-full bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 ${focus}`}>
        Add funds
      </button>
      <button onClick={dismiss} aria-label="Dismiss" className={`grid size-8 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground ${focus}`}>
        <X className="size-4" />
      </button>
    </div>
  );
}

function RecentActivity() {
  const { data, error, loading, retry } = useActivity();
  const refs = useTokenRefs();
  if (loading) return <SkeletonRows rows={5} />;
  if (error) return <ErrorState what="activity" onRetry={retry} />;
  if (!data?.length)
    return <Empty title="No activity yet" hint={<>Tweet <Cmd>@{BOT_USERNAME} s b BONK 0.1</Cmd> to make your first trade.</>} />;
  return <ActivityList items={data.slice(0, 8)} refs={refs} />;
}
