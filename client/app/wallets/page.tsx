"use client";

// Look up any wallet: its PnL and latest swaps, with Copy this buy / Sell and Follow. The address
// lives in the URL (?address=…), so a lookup is shareable and the back button works.
import { Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { cn } from "cn";

import { ConfirmTrade, type TradeIntent } from "@/components/confirm-trade";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { WalletView } from "@/components/wallet-sheet";
import { useHoldings } from "@/hooks/use-data";
import { useFollows } from "@/hooks/use-follows";
import { shortAddress } from "@/lib/format";
import { isSolanaAddress } from "@/lib/wallet";

export default function Wallets() {
  return (
    <Suspense>
      <Lookup />
    </Suspense>
  );
}

function Lookup() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const address = params.get("address")?.trim() ?? "";
  const holdings = useHoldings();
  const [intent, setIntent] = useState<TradeIntent | null>(null);
  const go = (a: string) => router.push(`${pathname}?address=${encodeURIComponent(a)}`);

  if (!address) return <Start onSubmit={go} />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Wallets" subtitle="PnL and latest swaps for any Solana wallet.">
        <SearchForm key={address} initial={address} onSubmit={go} compact />
      </PageHeader>
      {isSolanaAddress(address) ? (
        <WalletView key={address} address={address} holdings={holdings.data?.tokens ?? []} onTrade={setIntent} />
      ) : (
        <p role="alert" className="text-sm text-destructive">
          That link doesn&apos;t contain a Solana address.
        </p>
      )}
      <ConfirmTrade intent={intent} onClose={() => setIntent(null)} />
    </div>
  );
}

/** Before a lookup: a centered search and the user's followed wallets as quick picks. */
function Start({ onSubmit }: { onSubmit: (address: string) => void }) {
  const { data } = useFollows();
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-5 py-10 text-center sm:py-16">
      <div>
        <h1 className="text-2xl font-semibold">Look up a wallet</h1>
        <p className="mt-1 text-sm text-muted-foreground">Paste any Solana address to see its PnL and latest swaps, and copy its buys.</p>
      </div>
      <SearchForm initial="" onSubmit={onSubmit} autoFocus />
      {!!data?.length && (
        <nav aria-label="Wallets you follow" className="flex flex-col items-center gap-2">
          <p className="text-xs text-muted-foreground">Wallets you follow</p>
          <ul className="flex flex-wrap justify-center gap-2">
            {data.slice(0, 12).map((f) => (
              <li key={f.address}>
                <Link
                  href={`/wallets?address=${f.address}`}
                  className="inline-flex h-8 items-center rounded-full border px-3 text-xs font-medium transition-colors hover:bg-muted"
                  title={f.address}
                >
                  {f.label ?? <span className="font-mono">{shortAddress(f.address)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

function SearchForm({ initial, onSubmit, compact, autoFocus }: { initial: string; onSubmit: (address: string) => void; compact?: boolean; autoFocus?: boolean }) {
  const [value, setValue] = useState(initial);
  const [touched, setTouched] = useState(false);
  const address = value.trim();
  const valid = isSolanaAddress(address);
  const invalid = touched && !valid;
  return (
    <form
      role="search"
      noValidate
      className={cn("flex w-full flex-col gap-1.5 text-left", compact && "sm:w-96")}
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (valid) onSubmit(address);
      }}
    >
      <label htmlFor="wallet-search" className="sr-only">
        Wallet address
      </label>
      <div className="flex gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border px-3 focus-within:border-ring has-[[aria-invalid=true]]:border-destructive">
          <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <input
            id="wallet-search"
            autoFocus={autoFocus}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Paste a Solana address"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={invalid}
            aria-describedby={invalid ? "wallet-search-error" : undefined}
            className={cn("min-w-0 flex-1 bg-transparent font-mono text-sm outline-none placeholder:font-sans", compact ? "h-10" : "h-11")}
          />
        </div>
        <Button type="submit" className={cn("cursor-pointer rounded-xl px-4", compact ? "h-10" : "h-11")}>
          Look up
        </Button>
      </div>
      <p id="wallet-search-error" role="alert" className={invalid ? "text-xs text-destructive" : "sr-only"}>
        {invalid ? "That isn't a Solana address." : ""}
      </p>
    </form>
  );
}
