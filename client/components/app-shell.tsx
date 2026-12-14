"use client";

import { useLogin, useLogout, usePrivy } from "@privy-io/react-auth";
import { motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";

import { AccountMenu } from "@/components/account-menu";
import { Button } from "@/components/ui/button";
import { useAccount } from "@/hooks/use-account";

const NAV = [
  { href: "/", label: "Portfolio" },
  { href: "/trades", label: "Trades" },
  { href: "/invocations", label: "Invocations" },
  { href: "/history", label: "History" },
];

function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="flex items-center gap-2">
      <Image src="/logo.png" alt="" width={size} height={size} priority />
      <span className="text-xl font-semibold tracking-tight text-brand">bettr</span>
    </span>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user } = usePrivy();
  const { isReady, isAuthenticated, account } = useAccount();
  const { login } = useLogin();
  const { logout } = useLogout();
  const pathname = usePathname();

  // Always render children: Next drops segments a layout omits (instant-navigation validation).
  const isIn = isReady && isAuthenticated;

  return (
    <>
      {isReady && !isAuthenticated && (
        <div className="flex-1 flex flex-col items-center justify-center gap-6">
          <Logo size={48} />
          <Button size="lg" className="rounded-full px-5" onClick={() => login()}>
            Log in with X
          </Button>
        </div>
      )}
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
          <div className="ml-auto md:ml-0">
            <AccountMenu
              username={user?.twitter?.username ?? account?.x_username ?? "account"}
              avatar={user?.twitter?.profilePictureUrl}
              wallet={account?.wallet_address ?? undefined}
              onLogout={logout}
            />
          </div>
        </nav>
      </header>
      <main hidden={!isIn} className="mx-auto w-full max-w-6xl px-4 py-8">
        {children}
      </main>
    </>
  );
}
