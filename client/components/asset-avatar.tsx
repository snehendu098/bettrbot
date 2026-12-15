/* eslint-disable @next/next/no-img-element -- remote token/protocol logos, tiny and pre-sized */
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight } from "lucide-react";
import { cn } from "cn";

import { venueOf } from "@/lib/venues";

export type TokenRef = { symbol: string; image?: string | null };

export function TokenLogo({ symbol, image, className }: TokenRef & { className?: string }) {
  // SOL's logo is a transparent edge-to-edge mark; inset it so the disc doesn't crop it.
  const inset = symbol === "SOL";
  return (
    <span className={cn("grid place-items-center overflow-hidden rounded-full bg-black ring-2 ring-background", className)}>
      {image ? (
        <img src={image} alt={symbol} className={inset ? "size-[65%] object-contain" : "size-full object-cover"} />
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
export function AssetAvatar({
  tokens,
  venue,
  transfer,
  swap,
}: {
  tokens: TokenRef[];
  venue?: string | null;
  transfer?: keyof typeof ARROW;
  /** No tokens and no venue: show a swap icon instead of a blank disc. */
  swap?: boolean;
}) {
  const v = venueOf(venue);
  const Arrow = transfer && ARROW[transfer];
  return (
    <span className="relative size-10 shrink-0">
      {tokens.length > 1 ? (
        <>
          <TokenLogo {...tokens[0]} className="absolute left-0 top-0 size-7" />
          <TokenLogo {...tokens[1]} className="absolute bottom-0 right-0 size-7" />
        </>
      ) : tokens.length === 1 ? (
        <TokenLogo {...tokens[0]} className="absolute inset-0" />
      ) : v ? (
        <img src={v.logo} alt={v.name} className="absolute inset-0 size-10 rounded-full" />
      ) : swap ? (
        <span className="absolute inset-0 grid place-items-center rounded-full bg-muted text-muted-foreground">
          <ArrowLeftRight className="size-4" />
        </span>
      ) : (
        <span className="absolute inset-0 rounded-full bg-muted" />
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
