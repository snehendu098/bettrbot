/* eslint-disable @next/next/no-img-element -- remote CoinGecko/protocol logos, tiny and pre-sized */
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { cn } from "cn";

import { type Assets, LOGOS, VENUES } from "@/lib/mock";

export function TokenLogo({ symbol, className }: { symbol: string; className?: string }) {
  const logo = LOGOS[symbol];
  return (
    <span className={cn("grid place-items-center overflow-hidden rounded-full bg-black ring-2 ring-background", className)}>
      {logo ? (
        <img src={logo.image} alt={symbol} className={logo.inset ? "size-[65%] object-contain" : "size-full object-cover"} />
      ) : (
        <span className="text-[10px] font-semibold text-white">{symbol.slice(0, 3)}</span>
      )}
    </span>
  );
}

const ARROW = { send: ArrowUpRight, receive: ArrowDownLeft };
const badge = "absolute size-4 rounded-full ring-2 ring-background";

/**
 * 40px avatar: 2 tokens stack diagonally, 1 token fills, none shows the protocol logo alone.
 * Protocol sits top-right as a badge when tokens are shown; transfers get an arrow bottom-right.
 */
export function AssetAvatar({ tokens, venue, transfer }: Assets & { transfer?: keyof typeof ARROW }) {
  const v = venue && VENUES[venue];
  const Arrow = transfer && ARROW[transfer];
  return (
    <span className="relative size-10 shrink-0">
      {tokens.length > 1 ? (
        <>
          <TokenLogo symbol={tokens[0]} className="absolute left-0 top-0 size-7" />
          <TokenLogo symbol={tokens[1]} className="absolute bottom-0 right-0 size-7" />
        </>
      ) : tokens.length === 1 ? (
        <TokenLogo symbol={tokens[0]} className="absolute inset-0" />
      ) : (
        v && <img src={v.logo} alt={v.name} className="absolute inset-0 size-10 rounded-full" />
      )}
      {v && tokens.length > 0 && <img src={v.logo} alt={v.name} className={`${badge} -right-0.5 -top-0.5`} />}
      {Arrow && (
        <span className={`${badge} -bottom-0.5 -right-0.5 grid place-items-center bg-black text-white`}>
          <Arrow className="size-3" />
        </span>
      )}
    </span>
  );
}
