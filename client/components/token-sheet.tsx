"use client";

import { usePrivy } from "@privy-io/react-auth";
import { ArrowLeftRight, ArrowUpRight, AtSign, Globe, MessageCircle, Send } from "lucide-react";
import { useEffect, useReducer, useState } from "react";
import { cn } from "cn";

import { TokenLogo } from "@/components/asset-avatar";
import { CoinGeckoAttribution, GeckoTerminalAttribution } from "@/components/coingecko";
import type { TradeIntent } from "@/components/confirm-trade";
import { Button } from "@/components/ui/button";
import { NumberField } from "@/components/ui/number-field";
import { Segmented } from "@/components/ui/segmented";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { MoreButton } from "@/components/ui/states";
import { ValueArea } from "@/components/value-area";
import { usePhone } from "@/hooks/use-phone";
import { api, type TokenDetails, type TokenRange } from "@/lib/api";
import { useApi } from "@/hooks/use-api";
import { num, positive, spotBuy, spotSell } from "@/lib/commands";
import { shareText } from "@/lib/units";
import { BOT_USERNAME } from "@/lib/config";
import { shortAddress, signedUsd, usd } from "@/lib/format";

/** What the sheet shows before details load (from the row the user clicked). */
export type TokenSheetTarget = {
  mint: string;
  symbol: string;
  name: string;
  image?: string | null;
  /** "You hold …" line, e.g. "You hold 2 USDC ≈ $2.00". */
  position?: string;
  /** Wallet balance, for selling. */
  balance?: number;
  /** Token decimals: a percent chip fills the amount floored to these. */
  decimals?: number;
  /** Cost basis and unrealized PnL of the holding, when known. */
  avgBuy?: number | null;
  pnl?: number | null;
};

const RANGES: TokenRange[] = ["1D", "1W", "1M"];
const TICK: Record<TokenRange, Intl.DateTimeFormatOptions> = {
  "1D": { hour: "numeric" },
  "1W": { weekday: "short" },
  "1M": { month: "short", day: "numeric" },
};
const CACHE_MS = 60_000;

// ---- data: per mint+range, 60 s client cache ----

const cache = new Map<string, { at: number; data: TokenDetails }>();

function useTokenDetails(mint: string | null, range: TokenRange) {
  const { getAccessToken } = usePrivy();
  const key = mint ? `${mint}:${range}` : "";
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [attempt, retry] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (!mint) return;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return;
    let live = true;
    api.tokenDetails(getAccessToken, mint, range).then(
      (data) => {
        cache.set(key, { at: Date.now(), data });
        if (live) {
          setErrors((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== key)));
          rerender();
        }
      },
      (e) => live && setErrors((s) => ({ ...s, [key]: e instanceof Error ? e.message : "failed" })),
    );
    return () => {
      live = false;
    };
  }, [key, mint, range, attempt, getAccessToken]);

  const data = cache.get(key)?.data; // a stale entry still shows while it refreshes
  return { data, error: data ? undefined : errors[key], loading: !data && !errors[key], retry };
}

// ---- formatting ----

const compactUsd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2 });
const compact = (n: number) => n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 });
const scoreTone = (s: number) => (s >= 70 ? "text-gain" : s >= 40 ? "text-amber-500" : "text-destructive");
/** CoinGecko descriptions can carry HTML; show text only. */
const plain = (s: string) => s.replace(/<[^>]+>/g, "").trim();
/** Links may come as handles; make them URLs. */
const href = (v: string, base: string) => (/^https?:\/\//.test(v) ? v : `${base}${v.replace(/^@/, "")}`);

function Change({ pct }: { pct: number }) {
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium tabular-nums", pct >= 0 ? "bg-gain/10 text-gain" : "bg-destructive/10 text-destructive")}>
      {pct >= 0 ? "+" : ""}
      {pct.toFixed(1)}%
    </span>
  );
}

type Stat = [string, React.ReactNode];

function StatGrid({ stats }: { stats: Stat[] }) {
  if (!stats.length) return null;
  return (
    <dl className="grid grid-cols-2 gap-2">
      {stats.map(([label, value]) => (
        <div key={label} className="rounded-xl bg-muted/60 px-3 py-2.5">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const Block = ({ className }: { className?: string }) => <div className={cn("animate-pulse rounded-lg bg-muted", className)} />;

type Props = {
  target: TokenSheetTarget | null;
  onClose: () => void;
  /** Opens the swap dialog with this token (by mint) as "From". */
  onSwap?: (mint: string) => void;
  /** Buy/sell through the bot (ConfirmTrade). */
  onTrade?: (intent: TradeIntent) => void;
  /** Opens a top trader's wallet. */
  onOpenWallet?: (address: string) => void;
};

export function TokenSheet({ target: open, onClose, onSwap, onTrade, onOpenWallet }: Props) {
  // Keep the last token on screen while the sheet animates out.
  const [last, setLast] = useState(open);
  if (open && open !== last) setLast(open);
  const target = open ?? last;
  const [range, setRange] = useState<TokenRange>("1W");
  const [more, setMore] = useState(false);
  const phone = usePhone();
  const { data, error, loading, retry } = useTokenDetails(target?.mint ?? null, range);

  const symbol = (data?.symbol ?? target?.symbol ?? "").toUpperCase();
  const name = data?.name ?? target?.name ?? symbol;
  const series = (data?.chart ?? []).map((p) => ({ t: p.t * 1000, v: p.price }));
  const up = series.length > 1 ? series[series.length - 1].v >= series[0].v : (data?.change_24h ?? 0) >= 0;
  const description = data?.description ? plain(data.description) : "";

  // Market stats come from CoinGecko; pool and holder stats are on-chain (GeckoTerminal).
  const market: Stat[] = [];
  const onchain: Stat[] = [];
  if (data) {
    const add = (to: Stat[], label: string, v: number | null, show: (n: number) => React.ReactNode) => v !== null && to.push([label, show(v)]);
    add(market, "Market cap", data.market_cap_usd, compactUsd);
    add(market, "FDV", data.fdv_usd, compactUsd);
    add(market, "24h volume", data.volume_24h_usd, compactUsd);
    add(onchain, "Liquidity", data.liquidity_usd, compactUsd);
    add(onchain, "Holders", data.holders, compact);
    add(onchain, "Top 10 holders", data.top10_percent, (n) => `${n.toFixed(1)}%`);
    add(onchain, "GT score", data.gt_score, (n) => <span className={scoreTone(n)}>{Math.round(n)}/100</span>);
  }
  const links = data
    ? ([
        ["Website", data.links.website, "https://", Globe],
        ["X", data.links.twitter, "https://x.com/", AtSign],
        ["Telegram", data.links.telegram, "https://t.me/", Send],
        ["Discord", data.links.discord, "https://discord.gg/", MessageCircle],
      ] as const).filter(([, v]) => v)
    : [];

  return (
    <Sheet open={!!open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side={phone ? "bottom" : "right"}
        className={cn("gap-0 overflow-y-auto p-0", phone ? "max-h-[90dvh] rounded-t-3xl" : "w-full sm:max-w-md")}
      >
        {target && (
          <div className="flex flex-col gap-5 p-5 pb-4">
            {/* Header */}
            <div className="flex items-center gap-3 pr-8">
              <TokenLogo symbol={symbol} image={data?.image ?? target.image} className="size-11 shrink-0" />
              <div className="min-w-0">
                <SheetTitle className="truncate text-base font-semibold">{name}</SheetTitle>
                <SheetDescription className="text-xs">{symbol}</SheetDescription>
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              {data?.price_usd != null ? (
                <span className="text-3xl font-semibold tracking-tight tabular-nums">{usd(data.price_usd)}</span>
              ) : loading ? (
                <Block className="h-9 w-32" />
              ) : null}
              {data?.change_24h != null && <Change pct={data.change_24h} />}
              {data?.change_24h != null && <span className="text-xs text-muted-foreground">24h</span>}
            </div>
            {target.position && (
              <p className="-mt-3 text-sm text-muted-foreground tabular-nums">
                {target.position}
                {target.avgBuy != null && (
                  <>
                    <br />
                    Avg buy {usd(target.avgBuy)}
                    {target.pnl != null && (
                      <>
                        {" · PnL "}
                        <span className={cn("font-medium", target.pnl >= 0 ? "text-gain" : "text-destructive")}>{signedUsd(target.pnl)}</span>
                      </>
                    )}
                  </>
                )}
              </p>
            )}

            {error ? (
              <p className="rounded-2xl bg-muted/60 px-4 py-6 text-center text-sm text-muted-foreground">
                Couldn’t load token details.{" "}
                <button onClick={retry} className="cursor-pointer font-medium text-foreground hover:underline">
                  Retry
                </button>
              </p>
            ) : (
              <>
                {/* Chart */}
                <div className="flex flex-col gap-3">
                  <div className="h-44">
                    {loading ? (
                      <Block className="h-full rounded-xl" />
                    ) : series.length > 1 ? (
                      <ValueArea data={series} color={up ? "var(--gain)" : "var(--destructive)"} tick={TICK[range]} />
                    ) : (
                      <p className="grid h-full place-items-center rounded-xl bg-muted/40 text-sm text-muted-foreground">No price history</p>
                    )}
                  </div>
                  <div className="inline-flex self-start gap-1 rounded-full border bg-card p-1" role="group" aria-label="Chart range">
                    {RANGES.map((r) => (
                      <button
                        key={r}
                        onClick={() => setRange(r)}
                        aria-pressed={r === range}
                        className={cn(
                          "cursor-pointer rounded-full px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
                          r === range && "bg-muted text-foreground",
                        )}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Stats */}
                {loading ? (
                  <div className="grid grid-cols-2 gap-2">
                    {Array.from({ length: 6 }, (_, i) => (
                      <Block key={i} className="h-14 rounded-xl" />
                    ))}
                  </div>
                ) : (
                  <>
                    <StatGrid stats={market} />
                    {onchain.length > 0 && (
                      <div className="flex flex-col gap-2">
                        <GeckoTerminalAttribution />
                        <StatGrid stats={onchain} />
                      </div>
                    )}
                  </>
                )}

                <TopTraders key={target.mint} mint={target.mint} onOpen={onOpenWallet} />

                {/* About */}
                {description && (
                  <div>
                    <h3 className="text-sm font-semibold">About</h3>
                    <p className={cn("mt-1 text-sm leading-relaxed text-muted-foreground", !more && "line-clamp-4")}>{description}</p>
                    {description.length > 240 && (
                      <button onClick={() => setMore((m) => !m)} className="mt-1 cursor-pointer text-xs font-medium hover:underline">
                        {more ? "Less" : "More"}
                      </button>
                    )}
                  </div>
                )}

                {(links.length > 0 || data?.coingecko_url || data?.geckoterminal_url) && (
                  <div className="flex flex-wrap gap-2">
                    {links.map(([label, value, base, Icon]) => (
                      <a
                        key={label}
                        href={href(value!, base)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium hover:bg-muted"
                      >
                        <Icon className="size-3.5" />
                        {label}
                      </a>
                    ))}
                    {data?.coingecko_url && (
                      <a href={data.coingecko_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 px-1 py-1 text-xs text-muted-foreground hover:text-foreground">
                        View on CoinGecko <ArrowUpRight className="size-3" />
                      </a>
                    )}
                    {data?.geckoterminal_url && (
                      <a href={data.geckoterminal_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 px-1 py-1 text-xs text-muted-foreground hover:text-foreground">
                        GeckoTerminal <ArrowUpRight className="size-3" />
                      </a>
                    )}
                  </div>
                )}
              </>
            )}

            {/* The bot buys tokens with SOL, so SOL itself can't be bought or sold here. */}
            {onTrade && symbol !== "SOL" && (
              <TradeForm key={target.mint} mint={target.mint} symbol={symbol} balance={target.balance} decimals={target.decimals} onTrade={onTrade} />
            )}

            {/* Actions */}
            <div className="flex gap-2">
              {/* Any wallet token swaps; the Phoenix USDC row has no wallet balance. */}
              {onSwap && (target.balance ?? 0) > 0 && (
                <Button variant="outline" className="h-11 flex-1 cursor-pointer rounded-xl" onClick={() => onSwap(target.mint)}>
                  <ArrowLeftRight /> Swap
                </Button>
              )}
              {/* The bot buys tokens with SOL, so SOL itself can't be bought. */}
              {symbol !== "SOL" && (
                <Button
                  variant={onTrade ? "outline" : "default"}
                  className="h-11 flex-1 cursor-pointer rounded-xl"
                  render={<a href={`https://x.com/intent/post?text=${encodeURIComponent(`@${BOT_USERNAME} s b ${symbol} `)}`} target="_blank" rel="noreferrer" />}
                  nativeButton={false}
                >
                  <AtSign /> Trade on X
                </Button>
              )}
            </div>
            <CoinGeckoAttribution className="self-center" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

const BUY_PRESETS = [0.05, 0.1, 0.5];
const SELL_PRESETS = ["25%", "50%", "100%"] as const;
const chip = (on: boolean) =>
  cn("h-8 flex-1 cursor-pointer rounded-full border text-xs font-medium transition-colors hover:bg-muted", on && "border-foreground bg-muted");

type Share = (typeof SELL_PRESETS)[number];

/**
 * Buy with SOL / sell a share or an amount, by mint (symbols can be ambiguous). A percent chip fills
 * the amount with that share of the balance and stays selected while the amount matches it; a chip
 * still sends the percent (100% sells the exact balance, no dust).
 */
function TradeForm({ mint, symbol, balance = 0, decimals = 6, onTrade }: { mint: string; symbol: string; balance?: number; decimals?: number; onTrade: (i: TradeIntent) => void }) {
  const canSell = balance > 0;
  const shareOf = (p: Share) => shareText(balance, parseInt(p), decimals);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [sol, setSol] = useState("0.1");
  const [amount, setAmount] = useState(() => (canSell ? shareOf("100%") : ""));

  const buy = positive(sol);
  const sellAmount = positive(amount);
  // Largest share first: on a tiny balance two shares can floor to the same text.
  const share = [...SELL_PRESETS].reverse().find((p) => shareOf(p) === amount.trim()) ?? null;
  const sell = share ?? (sellAmount !== undefined && sellAmount <= balance ? sellAmount : undefined);
  const command = side === "buy" ? buy !== undefined && spotBuy(mint, buy) : sell !== undefined && spotSell(mint, sell);

  return (
    <section className="flex flex-col gap-3 rounded-2xl border p-4">
      {canSell ? (
        <Segmented
          value={side}
          onChange={setSide}
          options={[
            { value: "buy", label: "Buy" },
            { value: "sell", label: "Sell" },
          ]}
        />
      ) : (
        <h3 className="text-sm font-semibold">Buy {symbol}</h3>
      )}
      {side === "buy" ? (
        <>
          <NumberField label="Pay" suffix="SOL" value={sol} onChange={setSol} />
          <div className="flex gap-2">
            {BUY_PRESETS.map((p) => (
              <button key={p} type="button" className={chip(buy === p)} onClick={() => setSol(num(p))}>
                {p} SOL
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="flex gap-2">
            {SELL_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                className={chip(share === p)}
                aria-pressed={share === p}
                onClick={() => setAmount(shareOf(p))}
              >
                {p}
              </button>
            ))}
          </div>
          <NumberField
            label={`Or an amount (you hold ${shareOf("100%")})`}
            suffix={symbol}
            value={amount}
            onChange={setAmount}
          />
        </>
      )}
      <Button
        className="h-11 cursor-pointer rounded-xl"
        disabled={!command}
        onClick={() => command && onTrade({ command, title: side === "buy" ? `Buy ${symbol}` : `Sell ${symbol}` })}
      >
        {side === "buy" ? `Buy ${symbol}` : share ? `Sell ${share} of ${symbol}` : sellAmount !== undefined ? `Sell ${amount.trim()} ${symbol}` : `Sell ${symbol}`}
      </Button>
    </section>
  );
}

const TRADER_LIMIT = 4;

/** Most profitable traders of this token (GeckoTerminal). Hidden when the token isn't supported. */
function TopTraders({ mint, onOpen }: { mint: string; onOpen?: (address: string) => void }) {
  const { data, loading } = useApi(`top-traders:${mint}`, (t) => api.topTraders(t, mint));
  const [all, setAll] = useState(false);
  if (loading)
    return (
      <div className="flex flex-col gap-2">
        <Block className="h-4 w-24" />
        <Block className="h-24 rounded-xl" />
      </div>
    );
  // Errors (404/5xx for unsupported tokens) and empty lists hide the section.
  if (!data?.length) return null;
  const rows = all ? data : data.slice(0, TRADER_LIMIT);
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Top traders</h3>
        <GeckoTerminalAttribution />
      </div>
      <ul className="flex flex-col">
        {rows.map((t) => (
          <li key={t.address}>
            <button
              onClick={() => onOpen?.(t.address)}
              disabled={!onOpen}
              aria-label={`Open wallet ${t.label ?? t.address}`}
              className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-2 text-left text-sm transition-colors hover:bg-muted/50 disabled:cursor-default disabled:hover:bg-transparent"
            >
              <span className="min-w-0 truncate font-medium">{t.label ?? <span className="font-mono">{shortAddress(t.address)}</span>}</span>
              <span className="shrink-0 text-right tabular-nums">
                {t.realized_pnl_usd != null ? <span className={t.realized_pnl_usd >= 0 ? "text-gain" : "text-destructive"}>{signedUsd(t.realized_pnl_usd)}</span> : "—"}
                {t.token_balance != null && (
                  <span className="block text-xs text-muted-foreground">{t.token_balance > 0 ? `holds ${compact(t.token_balance)}` : "sold out"}</span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {data.length > TRADER_LIMIT && <MoreButton expanded={all} onToggle={() => setAll((a) => !a)} />}
    </section>
  );
}
