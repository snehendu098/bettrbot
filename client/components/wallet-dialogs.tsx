"use client";

import { usePrivy } from "@privy-io/react-auth";
import { useSignAndSendTransaction, useWallets } from "@privy-io/react-auth/solana";
import { getBase58Decoder, getBase64Encoder } from "@solana/kit";
import { ArrowUpDown, ArrowUpRight, Check, Copy, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";

import { TokenLogo } from "@/components/asset-avatar";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useHoldings, usePerpAccounts, usePublicConfig } from "@/hooks/use-data";
import { usePerpsSetup } from "@/hooks/use-perps-setup";
import { refreshLive } from "@/hooks/use-live";
import { useSendToken } from "@/hooks/use-send-token";
import { api, type Holding, SOL_MINT, type SwapAsset, type SwapQuote, USDC_MINT } from "@/lib/api";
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

// ---------- Swap (SOL ⇄ USDC) ----------

const SWAP_DECIMALS: Record<SwapAsset, number> = { SOL: 9, USDC: 6 };
const SOL_FEE_RESERVE = 0.005; // the server keeps this much SOL for fees
const QUOTE_DEBOUNCE_MS = 500;
const QUOTE_MAX_AGE_MS = 20_000; // the tx's blockhash expires; re-quote before signing
const base64ToBytes = (b64: string) => new Uint8Array(getBase64Encoder().encode(b64));
/** Floor to the asset's decimals, plain notation, no trailing zeros. */
const floorTo = (n: number, d: number) => (Math.floor(Math.max(0, n) * 10 ** d) / 10 ** d).toFixed(d).replace(/\.?0+$/, "");
const amountText = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 6 });

/** Debounced live quote; a newer amount cancels the request in flight. */
function useSwapQuote(from: SwapAsset, amount: string, enabled: boolean) {
  const { getAccessToken } = usePrivy();
  const [state, setState] = useState<{ key: string; quote?: SwapQuote; at?: number; error?: string }>({ key: "" });
  const key = `${from}:${amount}`;
  const valid = enabled && Number(amount) > 0;
  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.swap(getAccessToken, from, amount, controller.signal).then(
        (quote) => setState({ key, quote, at: Date.now() }),
        (e) => controller.signal.aborted || setState({ key, error: e instanceof Error ? e.message : "Couldn’t get a quote" }),
      );
    }, QUOTE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, from, amount, valid, getAccessToken]);
  const current = valid && state.key === key ? state : { key };
  return { ...current, loading: valid && state.key !== key };
}

const Skeleton = ({ className = "" }: { className?: string }) => <span aria-hidden className={`block animate-pulse rounded-md bg-foreground/10 ${className}`} />;

function AssetChip({ token, symbol }: { token?: Holding; symbol: SwapAsset }) {
  return (
    <span className="flex shrink-0 items-center gap-2 rounded-full bg-background py-1 pl-1 pr-3 text-sm font-medium shadow-xs">
      <TokenLogo symbol={symbol} image={token?.image} className="size-6" />
      {symbol}
    </span>
  );
}

export function SwapDialog({ open, onOpenChange, wallet, initialFrom = "SOL" }: DialogProps & { initialFrom?: SwapAsset }) {
  const [from, setFrom] = useState<SwapAsset>(initialFrom);
  const [amount, setAmount] = useState("");
  const to: SwapAsset = from === "SOL" ? "USDC" : "SOL";
  const quote = useSwapQuote(from, amount, open);
  const tx = useTx();
  const holdings = useHoldings();
  const { getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const { signAndSendTransaction } = useSignAndSendTransaction();

  const tokenOf = (a: SwapAsset) => holdings.data?.tokens.find((t) => t.mint === (a === "SOL" ? SOL_MINT : USDC_MINT));
  const balanceOf = (a: SwapAsset) => tokenOf(a)?.balance ?? 0;
  const max = from === "SOL" ? balanceOf("SOL") - SOL_FEE_RESERVE : balanceOf("USDC");
  const ready = !!wallet && !!quote.quote && !quote.loading && tx.status !== "pending";

  const close = () => {
    onOpenChange(false);
    tx.reset();
    setAmount("");
  };

  const submit = () =>
    tx.run(async () => {
      const signer = wallets.find((w) => w.address === wallet);
      if (!signer) throw new Error("Wallet not connected");
      const fresh = Date.now() - (quote.at ?? 0) < QUOTE_MAX_AGE_MS;
      const q = fresh && quote.quote ? quote.quote : await api.swap(getAccessToken, from, amount);
      const { signature } = await signAndSendTransaction({ transaction: base64ToBytes(q.transaction), wallet: signer, chain: "solana:mainnet", options: { optimisticBroadcast: true } });
      refreshSoon();
      return {
        signature: getBase58Decoder().decode(signature),
        message: `Swapped ${amountText(q.in_amount)} ${q.from} for ${amountText(q.out_amount)} ${q.to}`,
      };
    });

  const row = (label: string, asset: SwapAsset, body: React.ReactNode, action?: React.ReactNode) => (
    <div className="rounded-2xl bg-muted p-3">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        {label}
        <span className="flex items-center gap-2 tabular-nums">
          Balance {holdings.loading ? "…" : `${amountText(balanceOf(asset))} ${asset}`}
          {action}
        </span>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <AssetChip token={tokenOf(asset)} symbol={asset} />
        {body}
      </div>
    </div>
  );

  return (
    <Modal open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())} title="Swap" description="Trade between SOL and USDC in your wallet.">
      {tx.status === "done" ? (
        <Done message={tx.message!} signature={tx.signature} onClose={close} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="relative flex flex-col gap-1.5">
            {row(
              "From",
              from,
              <input
                inputMode="decimal"
                placeholder="0.00"
                aria-label={`Amount of ${from}`}
                value={amount}
                onChange={(e) => new RegExp(`^\\d*\\.?\\d{0,${SWAP_DECIMALS[from]}}$`).test(e.target.value) && setAmount(e.target.value)}
                className="h-10 min-w-0 flex-1 bg-transparent text-right text-2xl font-medium tabular-nums outline-none"
              />,
              <button
                type="button"
                disabled={max <= 0}
                onClick={() => setAmount(floorTo(max, SWAP_DECIMALS[from]))}
                className="cursor-pointer rounded-md bg-background px-2 py-0.5 font-medium text-foreground hover:bg-foreground/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Max
              </button>,
            )}
            <button
              type="button"
              aria-label={`Swap direction: ${to} to ${from}`}
              onClick={() => {
                setFrom(to);
                setAmount("");
              }}
              className="absolute left-1/2 top-1/2 z-10 grid size-9 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full border-4 border-background bg-muted text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <ArrowUpDown className="size-4" />
            </button>
            {row(
              "To",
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
                  Minimum received {amountText(quote.quote.min_out)} {to} · 0.5% slippage · Route: Jupiter
                </>
              ) : null}
            </p>
          )}

          <TxError error={tx.error} />
          <Button className={primary} disabled={!ready} onClick={submit}>
            {tx.status === "pending" ? "Swapping…" : Number(amount) > 0 ? `Swap ${from} to ${to}` : "Enter an amount"}
          </Button>
        </div>
      )}
    </Modal>
  );
}
