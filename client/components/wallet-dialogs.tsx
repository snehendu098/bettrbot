"use client";

import { usePrivy } from "@privy-io/react-auth";
import { useSignAndSendTransaction, useWallets } from "@privy-io/react-auth/solana";
import { getBase58Decoder, getBase64Encoder } from "@solana/kit";
import { ArrowUpDown, ArrowUpRight, Check, ChevronDown, Copy, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";

import { TokenLogo } from "@/components/asset-avatar";
import { SafetyCheck } from "@/components/coingecko";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useHoldings, usePerpAccounts, usePublicConfig } from "@/hooks/use-data";
import { usePerpsSetup } from "@/hooks/use-perps-setup";
import { refreshLive } from "@/hooks/use-live";
import { useSendToken } from "@/hooks/use-send-token";
import { api, ApiError, type CoinGeckoCheck, type Holding, SOL_MINT, type SwapQuote, USDC_MINT } from "@/lib/api";
import { txUrl } from "@/lib/config";
import { usd } from "@/lib/format";
import { VENUES } from "@/lib/venues";

export type Target = "wallet" | "phoenix";
type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void; wallet?: string };
/** User-signed txs get no SSE event: refetch every live view now and again once the tx lands. */
export const refreshSoon = () => [0, 3_000, 10_000].forEach((ms) => setTimeout(() => refreshLive(), ms));

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const primary = "h-11 w-full rounded-xl text-sm";

// ---------- shared pieces ----------

function TargetTabs({ value, onChange }: { value: Target; onChange: (t: Target) => void }) {
  return (
    <Segmented
      className="mb-5"
      value={value}
      onChange={onChange}
      options={[
        { value: "wallet", label: "Wallet" },
        {
          value: "phoenix",
          label: (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={VENUES.phoenix.logo} alt="" className="size-4 rounded-full" />
              Phoenix
            </>
          ),
        },
      ]}
    />
  );
}

/** Cross-fades tab bodies in place (popLayout) while the modal springs to the new height. */
function Panel({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div
        key={id}
        initial={{ opacity: 0, filter: "blur(4px)" }}
        animate={{ opacity: 1, filter: "blur(0px)" }}
        exit={{ opacity: 0, filter: "blur(4px)" }}
        transition={{ duration: 0.2, ease: "easeOut" }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

function AmountField({ value, onChange, max, symbol }: { value: string; onChange: (v: string) => void; max: number; symbol: string }) {
  const over = value !== "" && Number(value) > max;
  return (
    <label className="block">
      <span className="flex justify-between text-xs text-muted-foreground">
        Amount
        <span className="tabular-nums">
          Available {max.toLocaleString(undefined, { maximumFractionDigits: 6 })} {symbol}
        </span>
      </span>
      <span className={`mt-1.5 flex items-center gap-2 rounded-xl border px-3 transition-colors focus-within:border-ring ${over ? "border-destructive" : ""}`}>
        <input
          inputMode="decimal"
          placeholder="0.00"
          value={value}
          onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && onChange(e.target.value)}
          className="h-11 min-w-0 flex-1 bg-transparent text-base tabular-nums outline-none"
          aria-invalid={over}
        />
        <span className="text-sm text-muted-foreground">{symbol}</span>
        <button
          type="button"
          onClick={() => onChange(String(max))}
          className="cursor-pointer rounded-md bg-muted px-2 py-1 text-xs font-medium hover:bg-foreground/10"
        >
          Max
        </button>
      </span>
      {over && <span className="mt-1 block text-xs text-destructive">Exceeds available balance</span>}
    </label>
  );
}

const validAmount = (v: string, max: number) => Number(v) > 0 && Number(v) <= max;

function Balance({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between rounded-xl bg-muted px-3 py-2.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}

const DryRun = () => (
  <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
    <TriangleAlert className="size-3.5" /> Dry run is on — no funds move
  </p>
);

/** One money action: pending → done (with signature) or error (message from wallet/server). */
function useTx() {
  const [state, setState] = useState<{ status: "idle" | "pending" | "done"; signature?: string; message?: string; error?: string }>({
    status: "idle",
  });
  const run = async (fn: () => Promise<{ signature?: string; message: string }>) => {
    setState({ status: "pending" });
    try {
      const { signature, message } = await fn();
      setState({ status: "done", signature, message });
    } catch (e) {
      setState({ status: "idle", error: e instanceof Error ? e.message : "Transaction failed" });
    }
  };
  return { ...state, run, reset: () => setState({ status: "idle" }) };
}

function Done({ message, signature, onClose }: { message: string; signature?: string; onClose: () => void }) {
  return (
    <div className="flex flex-col items-center py-4 text-center">
      <motion.span
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ type: "spring", bounce: 0.5, duration: 0.5 }}
        className="grid size-14 place-items-center rounded-full bg-gain/10 text-gain"
      >
        <Check className="size-7" />
      </motion.span>
      <p className="mt-4 font-medium">{message}</p>
      {signature && (
        <a
          href={txUrl(signature)}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-flex items-center gap-0.5 font-mono text-xs text-muted-foreground hover:text-foreground"
        >
          {signature.slice(0, 8)}…{signature.slice(-8)}
          <ArrowUpRight className="size-3" />
        </a>
      )}
      <Button variant="outline" className={`${primary} mt-6`} onClick={onClose}>
        Done
      </Button>
    </div>
  );
}

const TxError = ({ error }: { error?: string }) =>
  error ? (
    <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">
      {error}
    </p>
  ) : null;

function CopyAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <Button variant="outline" className={primary} onClick={copy}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={String(copied)}
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.8 }}
          transition={{ duration: 0.12 }}
          className="flex items-center gap-2"
        >
          {copied ? <Check className="size-4 text-gain" /> : <Copy className="size-4" />}
          {copied ? "Copied" : "Copy address"}
        </motion.span>
      </AnimatePresence>
    </Button>
  );
}

function TokenOption({ token, balance }: { token: Holding; balance?: boolean }) {
  return (
    <span className="flex w-full items-center gap-2.5">
      <TokenLogo symbol={token.symbol} image={token.image} className="size-6" />
      <span className="font-medium">{token.name}</span>
      <span className="text-muted-foreground">{token.symbol}</span>
      {balance && (
        <span className="ml-auto pl-4 text-xs tabular-nums text-muted-foreground">
          {token.balance.toLocaleString(undefined, { maximumFractionDigits: 6 })}
        </span>
      )}
    </span>
  );
}

function usePhoenix() {
  const perps = usePerpAccounts();
  const account = perps.data?.find((a) => a.venue === "phoenix");
  return { loading: perps.loading, account, active: account?.status === "active" };
}

// ---------- Deposit ----------

export function DepositDialog({ open, onOpenChange, wallet, initialTarget = "wallet" }: DialogProps & { initialTarget?: Target }) {
  const [target, setTarget] = useState<Target>(initialTarget);
  const [amount, setAmount] = useState("");
  const tx = useTx();
  const { dryRun } = usePublicConfig();
  const holdings = useHoldings();
  const phoenix = usePhoenix();
  const { setup, deposit } = usePerpsSetup();
  const usdc = holdings.data?.tokens.find((t) => t.mint === USDC_MINT)?.balance ?? 0;

  const close = () => {
    onOpenChange(false);
    tx.reset();
    setAmount("");
  };

  const submit = () =>
    tx.run(async () => {
      if (!wallet) throw new Error("Wallet not ready");
      // First deposit also registers the Phoenix account; setup is resumable if a step fails.
      if (!phoenix.active) {
        await setup(wallet, "phoenix", amount);
        refreshSoon();
        return { message: `Phoenix account ready, ${amount} USDC deposited` };
      }
      const signature = await deposit(wallet, "phoenix", amount);
      refreshSoon();
      return { signature, message: `Deposited ${amount} USDC to Phoenix` };
    });

  return (
    <Modal open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())} title="Deposit" description="Fund your bettr wallet, or move USDC into Phoenix.">
      {tx.status === "done" ? (
        <Done message={tx.message!} signature={tx.signature} onClose={close} />
      ) : (
        <>
          <TargetTabs value={target} onChange={setTarget} />
          <Panel id={target}>
            {target === "wallet" ? (
              wallet ? (
                <div className="flex flex-col items-center gap-4">
                  <div className="rounded-2xl border bg-white p-4">
                    <QRCodeSVG value={wallet} size={176} level="M" fgColor="#292521" />
                  </div>
                  <p className="w-full break-all rounded-xl bg-muted px-3 py-2.5 text-center font-mono text-xs">{wallet}</p>
                  <CopyAddress address={wallet} />
                  <p className="text-center text-xs text-muted-foreground">Send SOL or SPL tokens on Solana only. Other networks will be lost.</p>
                </div>
              ) : (
                <p className="py-10 text-center text-sm text-muted-foreground">Creating your wallet…</p>
              )
            ) : (
              <div className="flex flex-col gap-4">
                <Balance
                  label="Phoenix balance"
                  value={phoenix.loading ? "…" : phoenix.active ? usd(phoenix.account!.equity_usd ?? 0) : "Not set up"}
                />
                {!phoenix.loading && !phoenix.active && (
                  <p className="text-xs text-muted-foreground">Your first deposit also sets up your Phoenix account. You’ll sign twice.</p>
                )}
                <AmountField value={amount} onChange={setAmount} max={usdc} symbol="USDC" />
                <TxError error={tx.error} />
                <Button
                  className={primary}
                  disabled={dryRun !== false || !wallet || !validAmount(amount, usdc) || tx.status === "pending"}
                  onClick={submit}
                >
                  {tx.status === "pending" ? "Confirm in your wallet…" : phoenix.active ? "Deposit to Phoenix" : "Set up & deposit"}
                </Button>
                {dryRun && <DryRun />}
              </div>
            )}
          </Panel>
        </>
      )}
    </Modal>
  );
}

// ---------- Withdraw ----------

export function WithdrawDialog({ open, onOpenChange, wallet }: DialogProps) {
  const [target, setTarget] = useState<Target>("wallet");
  const [mint, setMint] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const tx = useTx();
  const { dryRun } = usePublicConfig();
  const holdings = useHoldings();
  const phoenix = usePhoenix();
  const { withdraw } = usePerpsSetup();
  const sendToken = useSendToken();

  const tokens = holdings.data?.tokens ?? [];
  const token = tokens.find((t) => t.mint === mint) ?? tokens[0];
  const phoenixFree = phoenix.account?.available_usd ?? 0;
  const max = target === "wallet" ? (token?.balance ?? 0) : phoenixFree;
  const badAddress = to !== "" && !BASE58_ADDRESS.test(to.trim());
  const ready =
    dryRun === false &&
    !!wallet &&
    validAmount(amount, max) &&
    tx.status !== "pending" &&
    (target === "phoenix" ? phoenix.active : !!token && BASE58_ADDRESS.test(to.trim()));

  const close = () => {
    onOpenChange(false);
    tx.reset();
    setAmount("");
    setTo("");
  };

  const submit = () =>
    tx.run(async () => {
      if (!wallet) throw new Error("Wallet not ready");
      if (target === "phoenix") {
        const signature = await withdraw(wallet, "phoenix", amount);
        refreshSoon();
        return { signature, message: `Withdrew ${amount} USDC from Phoenix` };
      }
      const signature = await sendToken({ from: wallet, to: to.trim(), token: token!, amount });
      refreshSoon();
      return { signature, message: `Sent ${amount} ${token!.symbol}` };
    });

  return (
    <Modal open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())} title="Withdraw" description="Send funds out of bettr, or pull USDC back from Phoenix.">
      {tx.status === "done" ? (
        <Done message={tx.message!} signature={tx.signature} onClose={close} />
      ) : (
        <>
          <TargetTabs
            value={target}
            onChange={(t) => {
              setTarget(t);
              setAmount("");
            }}
          />
          <Panel id={target}>
            <div className="flex flex-col gap-4">
              {target === "wallet" ? (
                holdings.loading ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">Loading balances…</p>
                ) : !tokens.length ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">Nothing to send yet.</p>
                ) : (
                  <>
                    <div>
                      <span className="text-xs text-muted-foreground">Token</span>
                      <Select
                        value={token?.mint ?? null}
                        onValueChange={(v) => {
                          if (!v) return;
                          setMint(v);
                          setAmount("");
                        }}
                      >
                        <SelectTrigger className="mt-1.5 w-full cursor-pointer rounded-xl px-3 data-[size=default]:h-11">
                          <SelectValue>
                            {(v: string) => {
                              const t = tokens.find((x) => x.mint === v);
                              return t ? <TokenOption token={t} /> : null;
                            }}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent className="rounded-xl p-1">
                          {tokens.map((t) => (
                            <SelectItem key={t.mint} value={t.mint} className="cursor-pointer rounded-lg py-2">
                              <TokenOption token={t} balance />
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <AmountField value={amount} onChange={setAmount} max={max} symbol={token?.symbol ?? ""} />
                    <label className="block">
                      <span className="text-xs text-muted-foreground">Destination address</span>
                      <input
                        value={to}
                        onChange={(e) => setTo(e.target.value)}
                        placeholder="Solana address"
                        spellCheck={false}
                        aria-invalid={badAddress}
                        className={`mt-1.5 h-11 w-full rounded-xl border bg-transparent px-3 font-mono text-xs outline-none focus:border-ring ${badAddress ? "border-destructive" : ""}`}
                      />
                      {badAddress && <span className="mt-1 block text-xs text-destructive">Not a valid Solana address</span>}
                    </label>
                  </>
                )
              ) : phoenix.loading ? (
                <p className="py-6 text-center text-sm text-muted-foreground">Loading Phoenix account…</p>
              ) : !phoenix.active ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No Phoenix account yet. Deposit first.</p>
              ) : (
                <>
                  <Balance label="Withdrawable (free margin)" value={usd(phoenixFree)} />
                  <AmountField value={amount} onChange={setAmount} max={phoenixFree} symbol="USDC" />
                  <p className="text-xs text-muted-foreground">Phoenix charges 0.50 USDC. Only free margin can be withdrawn.</p>
                </>
              )}
              <TxError error={tx.error} />
              <Button className={primary} disabled={!ready} onClick={submit}>
                {tx.status === "pending"
                  ? "Confirm in your wallet…"
                  : target === "wallet"
                    ? `Send ${token?.symbol ?? ""}`
                    : "Withdraw to wallet"}
              </Button>
              {dryRun && <DryRun />}
            </div>
          </Panel>
        </>
      )}
    </Modal>
  );
}

// ---------- Swap (any held token → any token) ----------

/** A swap side: what the picker and chips show. `decimals` is known for held tokens. */
type SwapToken = { mint: string; symbol: string; name?: string | null; image: string | null; decimals?: number };

const SOL_FEE_RESERVE = 0.005; // the server keeps this much SOL for fees
const QUOTE_DEBOUNCE_MS = 500;
const SEARCH_DEBOUNCE_MS = 250;
const QUOTE_MAX_AGE_MS = 20_000; // the tx's blockhash expires; re-quote before signing
const STABLE_PAIR = new Set([SOL_MINT, USDC_MINT]); // well known: no safety screen
const FALLBACK: Record<string, SwapToken> = {
  [SOL_MINT]: { mint: SOL_MINT, symbol: "SOL", image: null, decimals: 9 },
  [USDC_MINT]: { mint: USDC_MINT, symbol: "USDC", image: null, decimals: 6 },
};
const base64ToBytes = (b64: string) => new Uint8Array(getBase64Encoder().encode(b64));
/** Floor to the asset's decimals, plain notation, no trailing zeros. */
const floorTo = (n: number, d: number) => (Math.floor(Math.max(0, n) * 10 ** d) / 10 ** d).toFixed(d).replace(/\.?0+$/, "");
const amountText = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 6 });
const asToken = (h: Holding): SwapToken => ({ mint: h.mint, symbol: h.symbol, name: h.name, image: h.image, decimals: h.decimals });

/** Debounced live quote; a newer pair or amount cancels the request in flight. */
function useSwapQuote(from: string, to: string, amount: string, enabled: boolean) {
  const { getAccessToken } = usePrivy();
  const [state, setState] = useState<{ key: string; quote?: SwapQuote; at?: number; error?: string }>({ key: "" });
  const key = `${from}:${to}:${amount}`;
  const valid = enabled && from !== to && Number(amount) > 0;
  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.swap(getAccessToken, from, to, amount, controller.signal).then(
        (quote) => setState({ key, quote, at: Date.now() }),
        (e) => controller.signal.aborted || setState({ key, error: e instanceof Error ? e.message : "Couldn’t get a quote" }),
      );
    }, QUOTE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, from, to, amount, valid, getAccessToken]);
  const current = valid && state.key === key ? state : { key };
  return { ...current, loading: valid && state.key !== key };
}

/** "To" search: a pasted mint resolves through token details; anything else searches by symbol. */
function useTokenSearch(q: string) {
  const { getAccessToken } = usePrivy();
  const query = q.trim();
  const [state, setState] = useState<{ query: string; results: SwapToken[]; error?: string }>({ query: "", results: [] });
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const lookup: Promise<SwapToken[]> = BASE58_ADDRESS.test(query)
        ? api.tokenDetails(getAccessToken, query, "1D").then((d) => [{ mint: query, symbol: d.symbol ?? `${query.slice(0, 4)}…`, name: d.name, image: d.image }])
        : api.searchTokens(getAccessToken, query, controller.signal).then((r) => r.map((m) => ({ mint: m.mint, symbol: m.symbol, name: m.name, image: m.image })));
      lookup.then(
        (results) => setState({ query, results }),
        (e) => controller.signal.aborted || setState({ query, results: [], error: e instanceof Error ? e.message : "Search failed" }),
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, getAccessToken]);
  const current = query && state.query === query ? state : null;
  return { results: current?.results ?? [], error: current?.error, loading: !!query && !current };
}

/** CoinGecko screen of the token being bought; skipped for SOL/USDC. `unknown`: CoinGecko has no data (404). */
function useTokenSafety(mint: string) {
  const { getAccessToken } = usePrivy();
  const enabled = !STABLE_PAIR.has(mint);
  const [state, setState] = useState<{ mint: string; check?: CoinGeckoCheck; unknown?: boolean; error?: string }>({ mint: "" });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api.tokenSafety(getAccessToken, mint).then(
      (check) => live && setState({ mint, check }),
      (e) =>
        live &&
        setState(e instanceof ApiError && e.status === 404 ? { mint, unknown: true } : { mint, error: e instanceof Error ? e.message : "failed" }),
    );
    return () => {
      live = false;
    };
  }, [mint, enabled, getAccessToken]);
  const current = enabled && state.mint === mint ? state : null;
  return { ...current, loading: enabled && !current };
}

const Skeleton = ({ className = "" }: { className?: string }) => <span aria-hidden className={`block animate-pulse rounded-md bg-foreground/10 ${className}`} />;

function TokenChip({ token, onClick, open }: { token: SwapToken; onClick: () => void; open: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-label={`Change token, now ${token.symbol}`}
      className="flex shrink-0 cursor-pointer items-center gap-2 rounded-full bg-background py-1 pl-1 pr-2 text-sm font-medium shadow-xs transition-colors hover:bg-background/70"
    >
      <TokenLogo symbol={token.symbol} image={token.image} className="size-6" />
      {token.symbol}
      <ChevronDown className={`size-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
    </button>
  );
}

/** Inline token list (no popover inside the modal); optional search box. */
function TokenPicker({
  tokens,
  onPick,
  search,
  empty,
  detail,
}: {
  tokens: SwapToken[];
  onPick: (t: SwapToken) => void;
  search?: { value: string; onChange: (v: string) => void; loading: boolean; error?: string };
  empty: string;
  detail?: (t: SwapToken) => React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border p-2">
      {search && (
        <input
          autoFocus
          value={search.value}
          onChange={(e) => search.onChange(e.target.value)}
          placeholder="Search symbol or paste a mint"
          spellCheck={false}
          aria-label="Search tokens"
          className="h-10 rounded-xl bg-muted px-3 text-sm outline-none focus:ring-2 focus:ring-ring/50"
        />
      )}
      <ul role="listbox" className="flex max-h-60 flex-col overflow-y-auto">
        {search?.loading ? (
          <li className="flex flex-col gap-2 p-2">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </li>
        ) : search?.error ? (
          <li className="p-3 text-sm text-destructive">{search.error}</li>
        ) : tokens.length === 0 ? (
          <li className="p-3 text-sm text-muted-foreground">{empty}</li>
        ) : (
          tokens.map((t) => (
            <li key={t.mint} role="option" aria-selected={false}>
              <button type="button" onClick={() => onPick(t)} className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                <TokenLogo symbol={t.symbol} image={t.image} className="size-8" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{t.symbol}</span>
                  {/* Short mint always shown: copycats reuse symbols and names. */}
                  <span className="block truncate text-xs text-muted-foreground">
                    {t.name ? `${t.name} · ` : ""}
                    {t.mint.slice(0, 4)}…{t.mint.slice(-4)}
                  </span>
                </span>
                {detail && <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">{detail(t)}</span>}
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

export function SwapDialog({ open, onOpenChange, wallet, initialFrom = SOL_MINT }: DialogProps & { initialFrom?: string }) {
  const holdings = useHoldings();
  const held = (holdings.data?.tokens ?? []).filter((t) => t.balance > 0);
  const holdingOf = (mint: string) => holdings.data?.tokens.find((t) => t.mint === mint);
  const known = (mint: string): SwapToken => (holdingOf(mint) ? asToken(holdingOf(mint)!) : FALLBACK[mint] ?? { mint, symbol: `${mint.slice(0, 4)}…`, image: null });

  const [fromMint, setFromMint] = useState(initialFrom);
  const [toPick, setToPick] = useState<SwapToken | null>(null); // chosen in the picker (may not be held)
  const toMint = toPick?.mint ?? (fromMint === SOL_MINT ? USDC_MINT : SOL_MINT);
  const from = known(fromMint);
  const to = holdingOf(toMint) ? asToken(holdingOf(toMint)!) : toPick ?? known(toMint);
  const decimals = from.decimals ?? 9;

  const [amount, setAmount] = useState("");
  const [picking, setPicking] = useState<"from" | "to" | null>(null);
  const [query, setQuery] = useState("");
  const [riskOk, setRiskOk] = useState(false);
  const search = useTokenSearch(query);
  const quote = useSwapQuote(fromMint, toMint, amount, open);
  const tx = useTx();
  const { getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const { signAndSendTransaction } = useSignAndSendTransaction();

  const balance = holdingOf(fromMint)?.balance ?? 0;
  const max = fromMint === SOL_MINT ? balance - SOL_FEE_RESERVE : balance;
  const safety = useTokenSafety(toMint);
  const check = safety.check;
  // Failed screen or no CoinGecko data: warn and ask for a tick; never hard-block a self-signed swap.
  const risky = (!!check && !check.passed) || !!safety.unknown;
  const ready = !!wallet && !!quote.quote && !quote.loading && !safety.loading && tx.status !== "pending" && (!risky || riskOk);

  const close = () => {
    onOpenChange(false);
    tx.reset();
    setAmount("");
    setPicking(null);
    setQuery("");
  };

  const pickFrom = (t: SwapToken) => {
    setFromMint(t.mint);
    if (t.mint === toMint) setToPick(null); // falls back to the default other side
    setAmount("");
    setPicking(null);
  };
  const pickTo = (t: SwapToken) => {
    setToPick(t);
    setRiskOk(false);
    setPicking(null);
    setQuery("");
  };
  // Flipping needs the "To" token in the wallet: you can only sell what you hold.
  const canFlip = !!holdingOf(toMint)?.balance;
  const flip = () => {
    setToPick(from);
    setFromMint(toMint);
    setAmount("");
    setRiskOk(false);
  };

  const submit = () =>
    tx.run(async () => {
      const signer = wallets.find((w) => w.address === wallet);
      if (!signer) throw new Error("Wallet not connected");
      const fresh = Date.now() - (quote.at ?? 0) < QUOTE_MAX_AGE_MS;
      const q = fresh && quote.quote ? quote.quote : await api.swap(getAccessToken, fromMint, toMint, amount);
      const { signature } = await signAndSendTransaction({ transaction: base64ToBytes(q.transaction), wallet: signer, chain: "solana:mainnet", options: { optimisticBroadcast: true } });
      refreshSoon();
      return {
        signature: getBase58Decoder().decode(signature),
        message: `Swapped ${amountText(q.in_amount)} ${from.symbol} for ${amountText(q.out_amount)} ${to.symbol}`,
      };
    });

  const row = (label: string, side: "from" | "to", token: SwapToken, body: React.ReactNode, action?: React.ReactNode) => (
    <div className="rounded-2xl bg-muted p-3">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        {label}
        <span className="flex items-center gap-2 tabular-nums">
          Balance {holdings.loading ? "…" : `${amountText(holdingOf(token.mint)?.balance ?? 0)} ${token.symbol}`}
          {action}
        </span>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <TokenChip token={token} open={picking === side} onClick={() => setPicking(picking === side ? null : side)} />
        {body}
      </div>
    </div>
  );

  // Suggestions before typing: SOL, USDC and what's held.
  const suggestions = [known(SOL_MINT), known(USDC_MINT), ...held.filter((t) => !STABLE_PAIR.has(t.mint)).map(asToken)];
  const toChoices = (query.trim() ? search.results : suggestions).filter((t) => t.mint !== fromMint);

  return (
    <Modal open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())} title="Swap" description="Swap any token in your wallet for another, routed by Jupiter.">
      {tx.status === "done" ? (
        <Done message={tx.message!} signature={tx.signature} onClose={close} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="relative flex flex-col gap-1.5">
            {row(
              "From",
              "from",
              from,
              <input
                inputMode="decimal"
                placeholder="0.00"
                aria-label={`Amount of ${from.symbol}`}
                value={amount}
                onChange={(e) => new RegExp(`^\\d*\\.?\\d{0,${decimals}}$`).test(e.target.value) && setAmount(e.target.value)}
                className="h-10 min-w-0 flex-1 bg-transparent text-right text-2xl font-medium tabular-nums outline-none"
              />,
              <button
                type="button"
                disabled={max <= 0}
                onClick={() => setAmount(floorTo(max, decimals))}
                className="cursor-pointer rounded-md bg-background px-2 py-0.5 font-medium text-foreground hover:bg-foreground/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Max
              </button>,
            )}
            <button
              type="button"
              disabled={!canFlip}
              aria-label={`Swap direction: ${to.symbol} to ${from.symbol}`}
              title={canFlip ? undefined : `You don’t hold ${to.symbol}`}
              onClick={flip}
              className="absolute left-1/2 top-1/2 z-10 grid size-9 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full border-4 border-background bg-muted text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowUpDown className="size-4" />
            </button>
            {row(
              "To",
              "to",
              to,
              <span className="flex h-10 min-w-0 flex-1 items-center justify-end text-2xl font-medium tabular-nums">
                {quote.loading ? (
                  <Skeleton className="h-7 w-28" />
                ) : quote.quote ? (
                  <span className="truncate">≈ {amountText(quote.quote.out_amount)}</span>
                ) : (
                  <span className="text-muted-foreground/60">0.00</span>
                )}
              </span>,
            )}
          </div>

          {picking === "from" && (
            <TokenPicker
              tokens={held.map(asToken)}
              onPick={pickFrom}
              empty="No tokens in your wallet yet."
              detail={(t) => amountText(holdingOf(t.mint)?.balance ?? 0)}
            />
          )}
          {picking === "to" && (
            <TokenPicker
              tokens={toChoices}
              onPick={pickTo}
              empty={query.trim() ? "No tokens match." : "Search for a token."}
              search={{ value: query, onChange: setQuery, loading: search.loading, error: search.error }}
            />
          )}

          {!picking && (
            <>
              {quote.error ? (
                <p role="alert" className="text-xs text-destructive">
                  {quote.error}
                </p>
              ) : (
                <p className="min-h-4 text-xs text-muted-foreground" aria-live="polite">
                  {quote.loading ? (
                    <Skeleton className="h-4 w-3/4" />
                  ) : quote.quote ? (
                    <>
                      Minimum received {amountText(quote.quote.min_out)} {to.symbol} · 0.5% slippage · Route: Jupiter
                    </>
                  ) : null}
                </p>
              )}

              {safety.loading && <Skeleton className="h-14 rounded-2xl" />}
              {check && <SafetyCheck key={toMint} check={check} />}
              {safety.unknown && (
                <p className="flex items-center gap-2 rounded-2xl bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
                  <TriangleAlert className="size-4 shrink-0" /> No CoinGecko data — trade at your own risk
                </p>
              )}
              {safety.error && <p className="text-xs text-muted-foreground">Couldn’t run the CoinGecko safety check: {safety.error}</p>}
              {risky && (
                <label className="flex cursor-pointer items-start gap-2 text-xs">
                  <input type="checkbox" checked={riskOk} onChange={(e) => setRiskOk(e.target.checked)} className="mt-0.5 cursor-pointer" />
                  <span>
                    {safety.unknown ? `CoinGecko can’t vouch for ${to.symbol}.` : `${to.symbol} failed CoinGecko safety checks.`} I understand I may lose this
                    money or be unable to sell.
                  </span>
                </label>
              )}

              <TxError error={tx.error} />
              <Button className={primary} disabled={!ready} onClick={submit}>
                {tx.status === "pending" ? "Swapping…" : Number(amount) > 0 ? `Swap ${from.symbol} to ${to.symbol}` : "Enter an amount"}
              </Button>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
