"use client";

import { usePrivy } from "@privy-io/react-auth";
import { ArrowDownToLine, ArrowUpFromLine, AtSign } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";

import { ActivityList } from "@/components/activity-list";
import { TokenLogo } from "@/components/asset-avatar";
import { PortfolioChart } from "@/components/portfolio-chart";
import { DepositDialog, WithdrawDialog } from "@/components/wallet-dialogs";
import { BOT_USERNAME } from "@/lib/config";
import { rowIn } from "@/lib/motion";
import { ACTIVITY, TOKENS, usd } from "@/lib/mock";

const focus = "outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20 focus-visible:ring-offset-2";
const press = { whileTap: { scale: 0.98 }, transition: { type: "spring", duration: 0.25, bounce: 0.3 } } as const;
const tile = `flex h-32 cursor-pointer bg-brand transition-colors duration-150 hover:bg-brand/90 flex-col items-start justify-between rounded-3xl p-4 text-base font-medium text-neutral-50 disabled:cursor-not-allowed disabled:opacity-60 ${focus}`;
// Icon disc inside each tile.
const orb = "grid size-11 place-items-center rounded-full bg-white/10 [&_svg]:size-5 [&_svg]:stroke-[1.5]";

export default function Portfolio() {
  const { user } = usePrivy();
  const wallet = user?.wallet?.address;
  const [dialog, setDialog] = useState<"deposit" | "withdraw" | null>(null);
  const onOpenChange = (o: boolean) => !o && setDialog(null);

  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section aria-label="Portfolio value" className="min-w-0">
        <PortfolioChart />
      </section>

      <section aria-label="Actions" className="flex flex-col gap-2.5 self-start">
        <div className="grid grid-cols-2 gap-3">
          <motion.button {...press} className={tile} onClick={() => setDialog("deposit")}>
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
          <motion.a
            {...press}
            className={`${tile} col-span-2`}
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
        <DepositDialog open={dialog === "deposit"} onOpenChange={onOpenChange} wallet={wallet} />
        <WithdrawDialog open={dialog === "withdraw"} onOpenChange={onOpenChange} wallet={wallet} />
      </section>

      <section aria-labelledby="tokens-h">
        <h2 id="tokens-h" className="text-lg font-semibold">Tokens</h2>
        <p className="text-sm text-muted-foreground">{TOKENS.length} tokens</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground">
              <tr className="[&>th]:bg-neutral-100 [&>th]:px-4 [&>th]:py-3 [&>th]:font-normal">
                <th className="text-left rounded-l-xl">Token</th>
                <th className="text-right">Price</th>
                <th className="text-right">Balance</th>
                <th className="text-right rounded-r-xl">Value</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {TOKENS.map((t, i) => (
                <motion.tr key={t.symbol} {...rowIn(i)} className="[&>td]:px-4 [&>td]:py-3">
                  <td>
                    <div className="flex items-center gap-3">
                      <TokenLogo symbol={t.symbol} className="size-8" />
                      <div>
                        <p className="font-medium">{t.name}</p>
                        <p className="text-xs text-muted-foreground">{t.symbol}</p>
                      </div>
                    </div>
                  </td>
                  <td className="text-right">
                    {usd(t.price)}
                    <p className={t.change >= 0 ? "text-xs text-gain" : "text-xs text-destructive"}>
                      {t.change >= 0 ? "+" : ""}
                      {t.change}%
                    </p>
                  </td>
                  <td className="text-right">
                    {t.balance.toLocaleString()} {t.symbol}
                  </td>
                  <td className="text-right font-medium">{usd(t.price * t.balance)}</td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="activity-h">
        <div className="flex items-baseline justify-between">
          <h2 id="activity-h" className="text-lg font-semibold">Recent activity</h2>
          <Link href="/history" className="text-sm text-muted-foreground hover:text-foreground">
            View all
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">{ACTIVITY.length} transactions in the last 7 days</p>
        <div className="mt-2">
          <ActivityList items={ACTIVITY} />
        </div>
      </section>
    </div>
  );
}
