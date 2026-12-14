"use client";

import { useLogin, useLogout } from "@privy-io/react-auth";
import { Switch } from "@base-ui/react/switch";
import { Check, Copy, Loader2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { cn } from "cn";
import { useState } from "react";

import { OnboardingShell, StepHeader } from "@/components/onboarding/shell";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Cmd } from "@/components/ui/states";
import { useBotSigner } from "@/hooks/use-bot-signer";
import { useHoldings } from "@/hooks/use-data";
import { useStoredFlag } from "@/hooks/use-stored-flag";
import { useTradingRules } from "@/hooks/use-trading-rules";
import { type Account, type SafetyPreset, SOL_MINT, type TradingRules } from "@/lib/api";
import { BOT_USERNAME } from "@/lib/config";
import { usd } from "@/lib/format";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const btn = "h-10 w-full rounded-[10px]";
const link = "mx-auto mt-4 block w-fit cursor-pointer text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline";
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
/** The server sends SOL amounts as fixed-scale decimals ("0.250000000"); show them plainly. */
const plain = (v: string | number) => String(Number(v));
/** Server maximum for both caps; "No limit" saves this (Privy still enforces it as a hard ceiling). */
const MAX_SOL = "1000";
const isNoLimit = (r: TradingRules) => Number(r.max_sol_per_trade) >= Number(MAX_SOL) && Number(r.max_sol_per_day) >= Number(MAX_SOL);
const cap = (r: TradingRules, v: string) => (isNoLimit(r) ? "No limit" : `${plain(v)} SOL`);

export const fundSkipKey = (wallet: string | null | undefined) => (wallet ? `bettr:fund-skipped:${wallet}` : null);

const ORDER = ["login", "rules", "signer", "fund", "done"] as const;
type Step = (typeof ORDER)[number];

type AccountState = {
  isReady: boolean;
  isAuthenticated: boolean;
  account: Account | null;
  setAccount: (a: Account) => void;
};

/**
 * `gate` is the furthest step the user may reach (the first unfinished one); `view` lets them
 * step back to any earlier step and forward again. step `null` = setup complete, show the app;
 * "loading" = not known yet, show nothing (no onboarding flash for returning users).
 */
export function useOnboarding({ isReady, isAuthenticated, account, setAccount }: AccountState) {
  const { rules, error: rulesError, retry, save } = useTradingRules(account !== null);
  const holdings = useHoldings();
  const [skipped, skip] = useStoredFlag(fundSkipKey(account?.wallet_address));
  // Once any step shows, the flow runs to the end (fund → done) even if data catches up mid-way.
  const [active, setActive] = useState(false);
  const [finished, setFinished] = useState(false);
  const [view, setView] = useState<Step | null>(null);

  const sol = holdings.data?.tokens.find((t) => t.mint === SOL_MINT)?.balance;

  let gate: Step | "loading" | "error" | null;
  if (!isReady) gate = "loading";
  else if (!isAuthenticated) gate = "login";
  else if (!account || (!rules && !rulesError)) gate = "loading";
  else if (!rules) gate = "error";
  else if (!rules.enabled) gate = "rules";
  else if (!account.bot_signer_enabled) gate = "signer";
  else if (!skipped && holdings.loading) gate = "loading";
  else if (!skipped && (active || sol === 0)) gate = "fund";
  else gate = active && !finished ? "done" : null;

  if ((gate === "rules" || gate === "signer" || gate === "fund") && !active) setActive(true);

  const reach = gate === null || gate === "loading" || gate === "error" ? -1 : ORDER.indexOf(gate);
  const step = view && ORDER.indexOf(view) < reach ? view : gate;
  const at = step === null || step === "loading" || step === "error" ? -1 : ORDER.indexOf(step);

  // From the gate, "next" just clears the override; earlier steps advance one at a time.
  const goTo = (i: number) => setView(i >= reach ? null : ORDER[i]);

  return {
    step,
    /** Index of the furthest step reached; steps up to it are clickable. */
    reach,
    goTo,
    back: at > (isAuthenticated ? 0 : 1) ? () => goTo(at - 1) : undefined,
    next: () => goTo(at + 1),
    rules,
    retryRules: retry,
    save,
    setAccount,
    account,
    holdings,
    sol,
    skipFund: () => {
      skip();
      goTo(at + 1);
    },
    finish: () => setFinished(true),
  };
}

export type OnboardingState = ReturnType<typeof useOnboarding>;

export function Onboarding({ state }: { state: OnboardingState }) {
  const { step } = state;
  if (step === null || step === "loading") return null;
  return (
    <OnboardingShell
      step={step === "error" ? null : Math.min(ORDER.indexOf(step), 4)}
      stepKey={step}
      reach={state.reach}
      onSelect={state.goTo}
      onBack={state.back}
    >
      {step === "login" && <LoginStep state={state} />}
      {step === "error" && <ErrorStep onRetry={state.retryRules} />}
      {step === "rules" && <RulesStep key={String(state.rules?.enabled)} state={state} />}
      {step === "signer" && <SignerStep state={state} />}
      {step === "fund" && <FundStep state={state} />}
      {step === "done" && <DoneStep onDone={state.finish} />}
    </OnboardingShell>
  );
}

// ---------- steps ----------

const XLogo = () => (
  <svg viewBox="0 0 24 24" aria-hidden className="size-4 fill-current">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

function LoginStep({ state }: { state: OnboardingState }) {
  const { login } = useLogin();
  const { logout } = useLogout();
  if (state.account)
    return (
      <>
        <StepHeader title="You’re signed in" subtitle={`as @${state.account.x_username}`} />
        <Button className={btn} onClick={state.next}>
          Continue
        </Button>
        <button type="button" onClick={logout} className={link}>
          Use a different account
        </button>
      </>
    );
  return (
    <>
      <StepHeader title="Welcome to bettr" subtitle={`Trade on Solana by tagging @${BOT_USERNAME} on X.`} />
      <Button variant="outline" className={cn(btn, "dark:bg-transparent")} onClick={() => login()}>
        <XLogo /> Continue with X
      </Button>
      <p className="mt-5 text-center text-xs text-muted-foreground">Creates your bettr wallet on Solana.</p>
    </>
  );
}

function ErrorStep({ onRetry }: { onRetry: () => void }) {
  return (
    <>
      <StepHeader title="Couldn’t load your setup" subtitle="Check your connection and try again." />
      <Button className={btn} onClick={onRetry}>
        Retry
      </Button>
    </>
  );
}

const PRESETS: { value: SafetyPreset; label: string; hint: string }[] = [
  { value: "strict", label: "Strict", hint: "Established tokens only · 1% slippage · perps to 2x" },
  { value: "balanced", label: "Balanced", hint: "Recommended · 3% slippage · perps to 5x" },
  { value: "degen", label: "Degen", hint: "Warnings only · 10% slippage · max leverage" },
];

function SolField({ id, label, value, onChange, price }: { id: string; label: string; value: string; onChange: (v: string) => void; price?: number }) {
  const n = Number(value);
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        <span className="text-muted-foreground tabular-nums">{price && n > 0 ? `≈ ${usd(n * price)}` : ""}</span>
      </div>
      <div className="mt-1.5 flex h-10 items-center gap-2 rounded-[10px] border px-3 transition-colors focus-within:border-ring">
        <input
          id={id}
          inputMode="decimal"
          value={value}
          onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && onChange(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-base tabular-nums outline-none md:text-sm"
        />
        <span className="text-xs text-muted-foreground">SOL</span>
      </div>
    </div>
  );
}

function validateLimits(perTrade: number, perDay: number) {
  if (!(perTrade > 0) || !(perDay > 0)) return "Both limits must be greater than 0";
  if (perTrade > perDay) return "Per-trade limit can’t exceed the daily limit";
  if (perDay > 1000) return "Daily limit can’t exceed 1000 SOL";
  return null;
}

function RulesStep({ state }: { state: OnboardingState }) {
  const r = state.rules as TradingRules;
  // First-timers get the onboarding defaults; someone returning keeps what they saved.
  const fresh = !r.enabled;
  const [preset, setPreset] = useState<SafetyPreset>(fresh ? "balanced" : r.preset);
  const [perTrade, setPerTrade] = useState(fresh ? "0.25" : plain(r.max_sol_per_trade));
  const [perDay, setPerDay] = useState(fresh ? "1" : plain(r.max_sol_per_day));
  const [noLimit, setNoLimit] = useState(!fresh && isNoLimit(r));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const price = state.holdings.data?.tokens.find((t) => t.mint === SOL_MINT)?.price_usd;
  const invalid = noLimit ? null : validateLimits(Number(perTrade), Number(perDay));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid) return;
    setBusy(true);
    setError(null);
    try {
      await state.save({
        enabled: true,
        preset,
        max_sol_per_trade: noLimit ? MAX_SOL : perTrade,
        max_sol_per_day: noLimit ? MAX_SOL : perDay,
        allowed_mints: [],
      });
      state.next();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <StepHeader title="Trading rules" subtitle="Limits the bot can never go past." />
      <Segmented value={preset} onChange={setPreset} options={PRESETS} />
      <p className="mt-2 text-center text-xs text-muted-foreground">{PRESETS.find((p) => p.value === preset)!.hint}</p>
      <div className="mt-6 flex items-center justify-between gap-3">
        <label htmlFor="no-limit" className="text-sm">
          <span className="font-medium">No limit</span>
          <span className="block text-xs text-muted-foreground">Trades are capped only by your balance</span>
        </label>
        <Switch.Root
          id="no-limit"
          checked={noLimit}
          onCheckedChange={setNoLimit}
          className="relative h-6 w-10 shrink-0 cursor-pointer rounded-full bg-input transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:bg-foreground"
        >
          <Switch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-background shadow-sm transition-transform data-checked:translate-x-[18px]" />
        </Switch.Root>
      </div>
      <div className={cn("mt-4 grid grid-cols-2 gap-3", noLimit && "hidden")}>
        <SolField id="per-trade" label="Per trade" value={perTrade} onChange={setPerTrade} price={price} />
        <SolField id="per-day" label="Per day" value={perDay} onChange={setPerDay} price={price} />
      </div>
      <p role="alert" className="mt-2 min-h-4 text-xs text-destructive">
        {error ?? (perTrade !== "" && perDay !== "" ? invalid : null)}
      </p>
      <Button type="submit" className={cn(btn, "mt-2")} disabled={busy || invalid !== null}>
        {busy && <Loader2 className="animate-spin" />}
        {busy ? "Saving…" : fresh ? "Save rules" : "Save and continue"}
      </Button>
    </form>
  );
}

function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="divide-y text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3 py-2.5">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="text-right font-medium tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function SignerStep({ state }: { state: OnboardingState }) {
  const { enable } = useBotSigner();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = state.rules as TradingRules;
  const wallet = state.account?.wallet_address;
  const enabled = state.account?.bot_signer_enabled;

  const submit = async () => {
    if (!wallet || !r.privy_policy_id) return;
    setBusy(true);
    setError(null);
    try {
      state.setAccount(await enable(wallet, r.privy_policy_id));
      state.next();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <StepHeader title="Enable the bot" subtitle="It signs only the trades you post, within these rules." />
      <Rows
        rows={[
          ["Per trade", cap(r, r.max_sol_per_trade)],
          ["Per day", cap(r, r.max_sol_per_day)],
          ["Safety", PRESETS.find((p) => p.value === r.preset)?.label],
        ]}
      />
      <p role="alert" className="mt-2 min-h-4 text-xs text-destructive">
        {error}
      </p>
      {enabled ? (
        <Button className={cn(btn, "mt-2")} onClick={state.next}>
          <Check /> Enabled · Continue
        </Button>
      ) : (
        <Button className={cn(btn, "mt-2")} onClick={submit} disabled={busy || !wallet || !r.privy_policy_id}>
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Confirm in Privy…" : !wallet ? "Creating your wallet…" : "Enable bettr bot"}
        </Button>
      )}
    </>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      aria-label="Copy wallet address"
      className="h-8 rounded-[10px] px-3 dark:bg-transparent"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check className="text-gain" /> : <Copy />}
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

function FundStep({ state }: { state: OnboardingState }) {
  const wallet = state.account?.wallet_address;
  const tokens = state.holdings.data?.tokens;
  const sol = state.sol;
  const usdc = tokens?.find((t) => t.mint === USDC_MINT)?.balance ?? (tokens ? 0 : undefined);
  const funded = (sol ?? 0) > 0;
  const fmt = (n: number | undefined, d: number) => (n === undefined ? "—" : n.toLocaleString(undefined, { maximumFractionDigits: d }));

  return (
    <>
      <StepHeader title="Fund your wallet" subtitle="Trades come from your bettr wallet." />
      {wallet ? (
        <div className="flex items-center gap-4">
          <div className="shrink-0 rounded-[10px] bg-white p-1.5 ring-1 ring-border">
            <QRCodeSVG value={wallet} size={80} level="M" fgColor="#0a0a0a" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium">Your bettr wallet (Solana)</p>
            <p className="mt-1 break-all font-mono text-[11px] leading-relaxed text-muted-foreground">{wallet}</p>
            <div className="mt-2">
              <CopyButton text={wallet} />
            </div>
          </div>
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">Creating your wallet…</p>
      )}

      <div aria-live="polite" className="mt-5">
        <Rows
          rows={[
            ["SOL", funded ? <span className="inline-flex items-center gap-1.5">{fmt(sol, 4)} <Check className="size-3.5 text-gain" aria-label="Received" /></span> : fmt(sol, 4)],
            ["USDC", fmt(usdc, 2)],
          ]}
        />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        Spot ~0.03 SOL · Predictions $5+ USDC and ~0.01 SOL · Perps $10+ USDC and ~0.03 SOL. Most start with 0.1 SOL and $20 USDC.
      </p>

      <Button className={cn(btn, "mt-5")} disabled={!funded} onClick={state.skipFund}>
        {funded ? "Continue" : "Waiting for SOL…"}
      </Button>
      {!funded && (
        <button type="button" onClick={state.skipFund} className={link}>
          Skip for now
        </button>
      )}
    </>
  );
}

function DoneStep({ onDone }: { onDone: () => void }) {
  return (
    <>
      <StepHeader title="You’re all set" subtitle="Tag the bot in a post. Its reply shows what happened." />
      <div className="flex flex-col items-center gap-2">
        <Cmd>@{BOT_USERNAME} s b BONK 0.1</Cmd>
        <Cmd>@{BOT_USERNAME} p l SOL $10 5x</Cmd>
        <Cmd>@{BOT_USERNAME} m y K7Q2 $5</Cmd>
      </div>
      <Button className={cn(btn, "mt-6")} onClick={onDone}>
        Open dashboard
      </Button>
    </>
  );
}
