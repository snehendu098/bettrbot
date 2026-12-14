"use client";

import { Check, Copy } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { TokenLogo } from "@/components/asset-avatar";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PHOENIX, TOKENS, usd, VENUES } from "@/lib/mock";

type Target = "wallet" | "phoenix";
type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void; wallet?: string };

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const usdcBalance = TOKENS.find((t) => t.symbol === "USDC")?.balance ?? 0;
const primary = "h-11 w-full rounded-xl text-sm";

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

function TokenOption({ symbol, balance }: { symbol: string; balance?: boolean }) {
  const t = TOKENS.find((x) => x.symbol === symbol);
  if (!t) return null;
  return (
    <span className="flex w-full items-center gap-2.5">
      <TokenLogo symbol={t.symbol} className="size-6" />
      <span className="font-medium">{t.name}</span>
      <span className="text-muted-foreground">{t.symbol}</span>
      {balance && <span className="ml-auto pl-4 text-xs tabular-nums text-muted-foreground">{t.balance.toLocaleString()}</span>}
    </span>
  );
}

function AmountField({
  value,
  onChange,
  max,
  symbol,
}: {
  value: string;
  onChange: (v: string) => void;
  max: number;
  symbol: string;
}) {
  const n = Number(value);
  const over = value !== "" && n > max;
  return (
    <label className="block">
      <span className="flex justify-between text-xs text-muted-foreground">
        Amount
        <span className="tabular-nums">
          Available {max.toLocaleString()} {symbol}
        </span>
      </span>
      <span
        className={`mt-1.5 flex items-center gap-2 rounded-xl border px-3 transition-colors focus-within:border-neutral-400 ${over ? "border-destructive" : ""}`}
      >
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
          className="cursor-pointer rounded-md bg-muted px-2 py-1 text-xs font-medium hover:bg-neutral-200"
        >
          Max
        </button>
      </span>
      {over && <span className="mt-1 block text-xs text-destructive">Exceeds available balance</span>}
    </label>
  );
}

const validAmount = (v: string, max: number) => Number(v) > 0 && Number(v) <= max;

// ponytail: mock submit (fake 1s delay); wire to backend-built txs signed by the Privy wallet.
function useMockSubmit() {
  const [state, setState] = useState<"idle" | "pending" | "done">("idle");
  const submit = () => {
    setState("pending");
    setTimeout(() => setState("done"), 1000);
  };
  return { state, submit, reset: () => setState("idle") };
}

function Done({ message, onClose }: { message: string; onClose: () => void }) {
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
      <p className="text-sm text-muted-foreground">It will show up in History shortly.</p>
      <Button variant="outline" className={`${primary} mt-6`} onClick={onClose}>
        Done
      </Button>
    </div>
  );
}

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

export function DepositDialog({ open, onOpenChange, wallet }: DialogProps) {
  const [target, setTarget] = useState<Target>("wallet");
  const [amount, setAmount] = useState("");
  const tx = useMockSubmit();
  const close = () => {
    onOpenChange(false);
    tx.reset();
    setAmount("");
  };

  return (
    <Modal
      open={open}
      onOpenChange={(o) => (o ? onOpenChange(true) : close())}
      title="Deposit"
      description="Fund your bettr wallet, or move USDC into Phoenix."
    >
      {tx.state === "done" ? (
        <Done message={`Deposited ${amount} USDC to Phoenix`} onClose={close} />
      ) : (
        <>
          <TargetTabs value={target} onChange={setTarget} />
          <Panel id={target}>
            {target === "wallet" ? (
              wallet ? (
                <div className="flex flex-col items-center gap-4">
                  <div className="rounded-2xl border p-4">
                    <QRCodeSVG value={wallet} size={176} level="M" fgColor="#292521" />
                  </div>
                  <p className="w-full break-all rounded-xl bg-muted px-3 py-2.5 text-center font-mono text-xs">{wallet}</p>
                  <CopyAddress address={wallet} />
                  <p className="text-center text-xs text-muted-foreground">
                    Send SOL or SPL tokens on Solana only. Other networks will be lost.
                  </p>
                </div>
              ) : (
                <p className="py-10 text-center text-sm text-muted-foreground">Creating your wallet…</p>
              )
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between rounded-xl bg-muted px-3 py-2.5 text-sm">
                  <span className="text-muted-foreground">Phoenix balance</span>
                  <span className="font-medium tabular-nums">{usd(PHOENIX.collateralUsd)}</span>
                </div>
                <AmountField value={amount} onChange={setAmount} max={usdcBalance} symbol="USDC" />
                <Button
                  className={primary}
                  disabled={!validAmount(amount, usdcBalance) || tx.state === "pending"}
                  onClick={tx.submit}
                >
                  {tx.state === "pending" ? "Depositing…" : "Deposit to Phoenix"}
                </Button>
              </div>
            )}
          </Panel>
        </>
      )}
    </Modal>
  );
}

export function WithdrawDialog({ open, onOpenChange }: DialogProps) {
  const [target, setTarget] = useState<Target>("wallet");
  const [symbol, setSymbol] = useState("SOL");
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const tx = useMockSubmit();

  const token = TOKENS.find((t) => t.symbol === symbol)!;
  const max = target === "wallet" ? token.balance : PHOENIX.collateralUsd;
  const badAddress = to !== "" && !BASE58_ADDRESS.test(to.trim());
  const canSubmit =
    validAmount(amount, max) && (target === "phoenix" || BASE58_ADDRESS.test(to.trim())) && tx.state !== "pending";

  const close = () => {
    onOpenChange(false);
    tx.reset();
    setAmount("");
    setTo("");
  };

  return (
    <Modal
      open={open}
      onOpenChange={(o) => (o ? onOpenChange(true) : close())}
      title="Withdraw"
      description="Send funds out of bettr, or pull USDC back from Phoenix."
    >
      {tx.state === "done" ? (
        <Done
          message={target === "wallet" ? `Sent ${amount} ${symbol}` : `Withdrew ${amount} USDC from Phoenix`}
          onClose={close}
        />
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
                <>
                  <div>
                    <span className="text-xs text-muted-foreground">Token</span>
                    <Select
                      value={symbol}
                      onValueChange={(v) => {
                        if (!v) return;
                        setSymbol(v);
                        setAmount("");
                      }}
                    >
                      <SelectTrigger className="mt-1.5 w-full cursor-pointer rounded-xl px-3 data-[size=default]:h-11">
                        <SelectValue>{(v: string) => <TokenOption symbol={v} />}</SelectValue>
                      </SelectTrigger>
                      <SelectContent className="rounded-xl p-1">
                        {TOKENS.map((t) => (
                          <SelectItem key={t.symbol} value={t.symbol} className="cursor-pointer rounded-lg py-2">
                            <TokenOption symbol={t.symbol} balance />
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <AmountField value={amount} onChange={setAmount} max={max} symbol={symbol} />
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Destination address</span>
                    <input
                      value={to}
                      onChange={(e) => setTo(e.target.value)}
                      placeholder="Solana address"
                      spellCheck={false}
                      aria-invalid={badAddress}
                      className={`mt-1.5 h-11 w-full rounded-xl border bg-transparent px-3 font-mono text-xs outline-none focus:border-neutral-400 ${badAddress ? "border-destructive" : ""}`}
                    />
                    {badAddress && <span className="mt-1 block text-xs text-destructive">Not a valid Solana address</span>}
                  </label>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between rounded-xl bg-muted px-3 py-2.5 text-sm">
                    <span className="text-muted-foreground">Phoenix balance</span>
                    <span className="font-medium tabular-nums">{usd(PHOENIX.collateralUsd)}</span>
                  </div>
                  <AmountField value={amount} onChange={setAmount} max={max} symbol="USDC" />
                </>
              )}
              <Button className={primary} disabled={!canSubmit} onClick={tx.submit}>
                {tx.state === "pending" ? "Withdrawing…" : target === "wallet" ? `Withdraw ${symbol}` : "Withdraw to wallet"}
              </Button>
            </div>
          </Panel>
        </>
      )}
    </Modal>
  );
}
