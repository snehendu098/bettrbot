"use client";

import { useLogout, usePrivy } from "@privy-io/react-auth";
import { UserSearch } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cn } from "cn";

import { AccountMenu } from "@/components/account-menu";
import { Logo } from "@/components/logo";
import { BotSignerForm, Onboarding, RulesForm, useOnboarding } from "@/components/onboarding/onboarding";
import { Modal } from "@/components/ui/modal";
import { useAccount } from "@/hooks/use-account";
import { SOL_MINT } from "@/lib/api";

const NAV = [
  { href: "/", label: "Portfolio" },
  { href: "/trades", label: "Trades" },
  { href: "/invocations", label: "Invocations" },
  { href: "/history", label: "History" },
  { href: "/following", label: "Following" },
  { href: "/wallets", label: "Wallets" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user } = usePrivy();
  const accountState = useAccount();
  const { account } = accountState;
  const onboarding = useOnboarding(accountState);
  const { logout } = useLogout();
  const pathname = usePathname();
  const [rulesOpen, setRulesOpen] = useState(false);
  const [botOpen, setBotOpen] = useState(false);
  const { rules, save, holdings } = onboarding;

  // Always render children: Next drops segments a layout omits (instant-navigation validation).
  const isIn = onboarding.step === null;

  return (
    <>
      <Onboarding state={onboarding} />
      <header hidden={!isIn} className="sticky top-0 z-40 px-4 pt-4">
        <nav className="mx-auto max-w-6xl h-14 pl-5 pr-2 flex items-center rounded-full border bg-card/80 backdrop-blur shadow-xs">
          <Link href="/" aria-label="bettr home">
            <Logo />
          </Link>
          <ul className="hidden md:flex flex-1 justify-center gap-1 text-sm">
            {NAV.map(({ href, label }) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={pathname === href ? "page" : undefined}
                  className={cn(
                    "relative block rounded-full px-4 py-2 text-muted-foreground transition-colors hover:text-foreground",
                    pathname === href && "text-foreground font-medium",
                  )}
                >
                  {pathname === href && (
                    <motion.span
                      layoutId="nav-pill"
                      className="absolute inset-0 rounded-full bg-muted"
                      transition={{ type: "spring", duration: 0.35, bounce: 0.2 }}
                    />
                  )}
                  <span className="relative">{label}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="ml-auto flex items-center gap-1 md:ml-0">
            {/* Wallet lookup shortcut; the only way there on phones (the page links are desktop-only). */}
            <Link
              href="/wallets"
              aria-label="Look up a wallet"
              title="Look up a wallet"
              className="grid size-10 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:hidden"
            >
              <UserSearch className="size-5" />
            </Link>
            <AccountMenu
              username={user?.twitter?.username ?? account?.x_username ?? "account"}
              avatar={user?.twitter?.profilePictureUrl}
              wallet={account?.wallet_address ?? undefined}
              onLogout={logout}
              onEditRules={rules ? () => setRulesOpen(true) : undefined}
              botOn={account?.bot_signer_enabled}
              onEditBot={account?.wallet_address ? () => setBotOpen(true) : undefined}
            />
          </div>
        </nav>
      </header>
      {rules && (
        <Modal open={rulesOpen} onOpenChange={setRulesOpen} title="Trading rules" description="Limits the bot can never go past.">
          {/* Keyed so reopening starts from the saved rules, not abandoned edits. */}
          <RulesForm
            key={String(rulesOpen)}
            rules={rules}
            save={save}
            price={holdings.data?.tokens.find((t) => t.mint === SOL_MINT)?.price_usd}
            onSaved={() => setRulesOpen(false)}
            submitLabel="Save"
          />
        </Modal>
      )}
      <Modal open={botOpen} onOpenChange={setBotOpen} title="Bettr bot" description="Lets the bot sign trades from your tweets.">
        <BotSignerForm key={String(botOpen)} state={onboarding} onDone={() => setBotOpen(false)} />
      </Modal>
      <main hidden={!isIn} className="mx-auto w-full max-w-6xl px-4 py-8">
        {children}
      </main>
    </>
  );
}
