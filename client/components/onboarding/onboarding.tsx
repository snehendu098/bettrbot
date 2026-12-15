"use client";

import { useLogin, useLogout } from "@privy-io/react-auth";
import { Check, Copy, Loader2, TriangleAlert } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { cn } from "cn";
import { useId, useState } from "react";

import { OnboardingShell, StepHeader } from "@/components/onboarding/shell";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { Cmd } from "@/components/ui/states";
import { useBotSigner } from "@/hooks/use-bot-signer";
import { useHoldings } from "@/hooks/use-data";
import { useStoredFlag } from "@/hooks/use-stored-flag";
import { useTradingRules } from "@/hooks/use-trading-rules";
import { type Account, type SafetyPreset, SOL_MINT, type TradingRules, type TradingRulesInput } from "@/lib/api";
import { BOT_USERNAME } from "@/lib/config";
import { usd } from "@/lib/format";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const btn = "h-10 w-full rounded-[10px]";
const link = "mx-auto mt-4 block w-fit cursor-pointer text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline";
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
/** Server maximum for both caps; "No limit" saves this (Privy still enforces it as a hard ceiling). */
const MAX = 1000;
const MAX_SOL = String(MAX);
/**
 * Saved caps as plain numbers (the server sends fixed-scale decimals like "0.250000000"), with `null` = no limit. Per day is unlimited at the server max; per trade is
 * unlimited when it equals the daily cap (a single trade can't exceed the day anyway).
 */
const limitsOf = (r: TradingRules) => {
  const trade = Number(r.max_sol_per_trade);
  const day = Number(r.max_sol_per_day);
  return { perTrade: trade >= day ? null : trade, perDay: day >= MAX ? null : day };
};

/** Set when the user turns the bot off in settings, so onboarding doesn't send them back to "Enable the bot". */
const botPausedKey = (wallet: string | null | undefined) => (wallet ? `bettr:bot-paused:${wallet}` : null);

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
  const [paused, pause, unpause] = useStoredFlag(botPausedKey(account?.wallet_address));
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
  else if (!account.bot_signer_enabled && !paused) gate = "signer";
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
    pause,
    unpause,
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

export const XLogo = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden className={cn("size-4 fill-current", className)}>
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

function SolanaLogo() {
  const id = useId(); // gradient ids must be unique per instance
  return (
    <svg viewBox="0 0 397.7 311.7" aria-hidden className="h-2.5 w-auto shrink-0">
      <defs>
        <linearGradient id={id} x1="360.9" y1="351.5" x2="141.2" y2="-69.3" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#00FFA3" />
          <stop offset="1" stopColor="#DC1FFF" />
        </linearGradient>
      </defs>
      <g fill={`url(#${id})`}>
        <path d="M64.6 237.9c2.4-2.4 5.7-3.8 9.2-3.8h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1l62.7-62.7z" />
        <path d="M64.6 3.8C67.1 1.4 70.4 0 73.8 0h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1L64.6 3.8z" />
        <path d="M333.1 120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8 0-8.7 7-4.6 11.1l62.7 62.7c2.4 2.4 5.7 3.8 9.2 3.8h317.4c5.8 0 8.7-7 4.6-11.1l-62.7-62.7z" />
      </g>
    </svg>
  );
}

function UsdcLogo() {
  return (
    <svg viewBox="0 0 2000 2000" aria-hidden className="size-3 shrink-0">
      <path d="M1000 2000c554.17 0 1000-445.83 1000-1000S1554.17 0 1000 0 0 445.83 0 1000s445.83 1000 1000 1000z" fill="#2775ca" />
      <path
        d="M1275 1158.33c0-145.83-87.5-195.83-262.5-216.66-125-16.67-150-50-150-108.34s41.67-95.83 125-95.83c75 0 116.67 25 137.5 87.5 4.17 12.5 16.67 20.83 29.17 20.83h66.66c16.67 0 29.17-12.5 29.17-29.16v-4.17c-16.67-91.67-91.67-162.5-187.5-170.83v-100c0-16.67-12.5-29.17-33.33-33.34h-62.5c-16.67 0-29.17 12.5-33.34 33.34v95.83c-125 16.67-204.16 100-204.16 204.17 0 137.5 83.33 191.66 258.33 212.5 116.67 20.83 154.17 45.83 154.17 112.5s-58.34 112.5-137.5 112.5c-108.34 0-145.84-45.84-158.34-108.34-4.16-16.66-16.66-25-29.16-25h-70.84c-16.66 0-29.16 12.5-29.16 29.17v4.17c16.66 104.16 83.33 179.16 220.83 200v100c0 16.66 12.5 29.16 33.33 33.33h62.5c16.67 0 29.17-12.5 33.34-33.33v-100c125-20.84 208.33-108.34 208.33-220.84z"
        fill="#fff"
      />
      <path
        d="M787.5 1595.83c-325-116.66-491.67-479.16-370.83-800 62.5-175 200-308.33 370.83-370.83 16.67-8.33 25-20.83 25-41.67V325c0-16.67-8.33-29.17-25-33.33-4.17 0-12.5 0-16.67 4.16-395.83 125-612.5 545.84-487.5 941.67 75 233.33 254.17 412.5 487.5 487.5 16.67 8.33 33.34 0 37.5-16.67 4.17-4.16 4.17-8.33 4.17-16.66v-58.34c0-12.5-12.5-29.16-25-37.5zM1229.17 295.83c-16.67-8.33-33.34 0-37.5 16.67-4.17 4.17-4.17 8.33-4.17 16.67v58.33c0 16.67 12.5 33.33 25 41.67 325 116.66 491.67 479.16 370.83 800-62.5 175-200 308.33-370.83 370.83-16.67 8.33-25 20.83-25 41.67V1700c0 16.67 8.33 29.17 25 33.33 4.17 0 12.5 0 16.67-4.16 395.83-125 612.5-545.84 487.5-941.67-75-237.5-258.34-416.67-487.5-491.67z"
        fill="#fff"
      />
    </svg>
  );
}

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

type LimitRowProps = {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  price?: number;
  unlimited: boolean;
  onUnlimited: (v: boolean) => void;
  /** Shown under the label while unlimited, e.g. "Up to 1000 SOL". */
  unlimitedText: string;
};

/** One settings-style row: label + ≈$ on the left; amount field and an on/off "limit" switch on the right. */
function LimitRow({ id, label, value, onChange, price, unlimited, onUnlimited, unlimitedText }: LimitRowProps) {
  const n = Number(value);
  return (
    <div className="flex min-h-14 items-center gap-3 px-3 py-2">
      <div className="min-w-0 flex-1">
        <label htmlFor={unlimited ? `${id}-limit` : id} className="block text-sm font-medium">
          {label}
        </label>
        <p className="flex items-center gap-1 truncate text-xs text-muted-foreground tabular-nums">
          {unlimited ? (
            unlimitedText
          ) : price && n > 0 ? (
            <>
              ≈ {usd(n * price)} <UsdcLogo />
            </>
          ) : (
            "\u00a0"
          )}
        </p>
      </div>
      {unlimited ? (
        <span className="text-sm text-muted-foreground">No limit</span>
      ) : (
        <div className="flex h-9 w-28 items-center gap-1.5 rounded-lg border bg-background px-2.5 transition-colors focus-within:border-ring dark:bg-transparent">
          <input
            id={id}
            inputMode="decimal"
            value={value}
            onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && onChange(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-right text-base tabular-nums outline-none md:text-sm"
          />
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <SolanaLogo /> SOL
          </span>
        </div>
      )}
      <Switch id={`${id}-limit`} aria-label={`Limit ${label.toLowerCase()}`} checked={!unlimited} onCheckedChange={(on) => onUnlimited(!on)} />
    </div>
  );
}

const NO_LIMIT_WARNING = "The bot can spend up to your whole balance on a single trade. Only turn this on if you’re sure.";

/** Height + fade reveal via grid rows 0fr↔1fr; collapsed content is inert (out of tab order). */
function Collapse({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div
      inert={!open}
      aria-hidden={!open}
      className={cn(
        "grid transition-[grid-template-rows,opacity,translate] duration-200 ease-out motion-reduce:transition-none",
        open ? "grid-rows-[1fr] opacity-100" : "-translate-y-1 grid-rows-[0fr] opacity-0",
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

/** Mirrors the server's 400s. An unlimited cap is sent as the server maximum (or, per trade, the daily cap). */
function validateLimits(perTrade: number | null, perDay: number | null) {
  if (perTrade !== null && !(perTrade > 0)) return "Per-trade limit must be greater than 0";
  if (perDay !== null && !(perDay > 0)) return "Daily limit must be greater than 0";
  if (perDay !== null && perDay > MAX) return "Daily limit can’t exceed 1000 SOL";
  if (perTrade !== null && perTrade > (perDay ?? MAX)) return perDay === null ? "Per-trade limit can’t exceed 1000 SOL" : "Per-trade limit can’t exceed the daily limit";
  return null;
}

function RulesStep({ state }: { state: OnboardingState }) {
  const r = state.rules as TradingRules;
  return (
    <>
      <StepHeader title="Trading rules" subtitle="Limits the bot can never go past." />
      <RulesForm
        rules={r}
        save={state.save}
        price={state.holdings.data?.tokens.find((t) => t.mint === SOL_MINT)?.price_usd}
        onSaved={state.next}
        submitLabel={r.enabled ? "Save and continue" : "Save rules"}
      />
      <a
        href="https://www.coingecko.com/?utm_source=bettr&utm_medium=referral"
        target="_blank"
        rel="noreferrer"
        className="mt-4 flex items-start gap-2 text-xs text-muted-foreground hover:text-foreground"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- official brand mark, unmodified */}
        <img src="/brand/coingecko-mark.svg" alt="CoinGecko" className="mt-px size-4 shrink-0" />
        Every buy is screened with CoinGecko data first: liquidity, holders, honeypot flags.
      </a>
    </>
  );
}

type RulesFormProps = {
  rules: TradingRules;
  save: (input: TradingRulesInput) => Promise<TradingRules>;
  price?: number;
  onSaved: () => void;
  submitLabel: string;
};

/** Safety preset + per-trade/per-day caps. Used by onboarding and the settings dialog. */
export function RulesForm({ rules: r, save, price, onSaved, submitLabel }: RulesFormProps) {
  // First-timers get the onboarding defaults; someone returning keeps what they saved.
  const fresh = !r.enabled;
  const saved = limitsOf(r);
  const [preset, setPreset] = useState<SafetyPreset>(fresh ? "balanced" : r.preset);
  const [perTrade, setPerTrade] = useState(fresh || saved.perTrade === null ? "0.25" : String(saved.perTrade));
  const [perDay, setPerDay] = useState(fresh || saved.perDay === null ? "1" : String(saved.perDay));
  const [tradeUnlimited, setTradeUnlimited] = useState(!fresh && saved.perTrade === null);
  const [dayUnlimited, setDayUnlimited] = useState(!fresh && saved.perDay === null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tradeValue = tradeUnlimited ? null : Number(perTrade);
  const dayValue = dayUnlimited ? null : Number(perDay);
  const invalid = validateLimits(tradeValue, dayValue);
  const wholeBalance = tradeUnlimited && dayUnlimited;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid) return;
    setBusy(true);
    setError(null);
    const day = dayUnlimited ? MAX_SOL : perDay;
    try {
      await save({
        enabled: true,
        preset,
        // The server needs per trade ≤ per day, so "no per-trade limit" = the daily cap.
        max_sol_per_trade: tradeUnlimited ? day : perTrade,
        max_sol_per_day: day,
        allowed_mints: [],
      });
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <Segmented value={preset} onChange={setPreset} options={PRESETS} />
      <p className="mt-2 text-center text-xs text-muted-foreground">{PRESETS.find((p) => p.value === preset)!.hint}</p>
      <div className="mt-6 divide-y rounded-[10px] border">
        <LimitRow
          id="per-trade"
          label="Per trade"
          value={perTrade}
          onChange={setPerTrade}
          price={price}
          unlimited={tradeUnlimited}
          onUnlimited={setTradeUnlimited}
          unlimitedText={dayUnlimited ? "Up to 1000 SOL" : "Up to the daily limit"}
        />
        <LimitRow
          id="per-day"
          label="Per day"
          value={perDay}
          onChange={setPerDay}
          price={price}
          unlimited={dayUnlimited}
          onUnlimited={setDayUnlimited}
          unlimitedText="Up to 1000 SOL"
        />
      </div>
      <Collapse open={wholeBalance}>
        <p className="mt-2 flex gap-2 rounded-[10px] bg-amber-500/10 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-400">
          <TriangleAlert className="mt-px size-3.5 shrink-0" />
          {NO_LIMIT_WARNING}
        </p>
      </Collapse>
      {/* The callout above toggles visibility, which screen readers don't announce; this does. */}
      <p aria-live="polite" className="sr-only">
        {wholeBalance ? NO_LIMIT_WARNING : ""}
      </p>
      <p role="alert" className="mt-2 min-h-4 text-xs text-destructive">
        {error ?? (perTrade !== "" && perDay !== "" ? invalid : null)}
      </p>
      <Button type="submit" className={cn(btn, "mt-2")} disabled={busy || invalid !== null}>
        {busy && <Loader2 className="animate-spin" />}
        {busy ? "Saving…" : submitLabel}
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

/** "0.25 ◎ SOL" for the summary rows. */
const Sol = ({ amount }: { amount: number }) => (
  <span className="inline-flex items-center gap-1.5">
    {amount} <SolanaLogo /> SOL
  </span>
);

function SignerStep({ state }: { state: OnboardingState }) {
  const { enable } = useBotSigner();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = state.rules as TradingRules;
  const wallet = state.account?.wallet_address;
  const enabled = state.account?.bot_signer_enabled;
  const limits = limitsOf(r);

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
          ["Per trade", limits.perTrade !== null ? <Sol amount={limits.perTrade} /> : limits.perDay !== null ? "Up to daily limit" : "No limit"],
          ["Per day", limits.perDay !== null ? <Sol amount={limits.perDay} /> : "No limit"],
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

/** Settings: turn the bot's signer on or off. Off revokes it on the wallet; tweets stop trading until it's back on. */
export function BotSignerForm({ state, onDone }: { state: OnboardingState; onDone: () => void }) {
  const { enable, disable } = useBotSigner();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wallet = state.account?.wallet_address;
  const policy = state.rules?.privy_policy_id;
  const on = state.account?.bot_signer_enabled ?? false;

  const submit = async () => {
    if (!wallet || (!on && !policy)) return;
    setBusy(true);
    setError(null);
    try {
      if (on) {
        state.setAccount(await disable(wallet));
        state.pause();
      } else {
        state.setAccount(await enable(wallet, policy!));
        state.unpause();
      }
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="text-sm text-muted-foreground">
        {on
          ? "The bot signs the trades you tweet, within your trading rules. Turn it off and your tweets won't trade until you turn it back on."
          : "The bot is off: your tweets won't trade. Turn it on to let it sign the trades you tweet, within your trading rules."}
      </p>
      <p role="alert" className="mt-2 min-h-4 text-xs text-destructive">
        {error}
      </p>
      <Button variant={on ? "destructive" : "default"} className={cn(btn, "mt-2")} onClick={submit} disabled={busy || !wallet || (!on && !policy)}>
        {busy && <Loader2 className="animate-spin" />}
        {busy ? "Confirm in Privy…" : on ? "Turn off bot" : "Turn on bot"}
      </Button>
    </>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      aria-label="Copy wallet address"
      className="h-8 shrink-0 rounded-lg px-2.5 dark:bg-transparent"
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
        <div className="flex flex-col items-center">
          <div className="rounded-2xl bg-white p-3 ring-1 ring-border">
            {/* Scales with viewport height so the step still fits short screens. */}
            <QRCodeSVG value={wallet} size={168} level="M" fgColor="#0a0a0a" aria-label="Wallet address QR code" role="img" className="h-auto w-[clamp(112px,19vh,168px)]" />
          </div>
          <p className="mt-4 text-xs font-medium">Your bettr wallet (Solana)</p>
          <div className="mt-1.5 flex w-full items-center gap-2 rounded-[10px] border py-1 pl-3 pr-1">
            <p title={wallet} className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
              {`${wallet.slice(0, 6)}…${wallet.slice(-6)}`}
            </p>
            <CopyButton text={wallet} />
          </div>
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">Creating your wallet…</p>
      )}

      <div aria-live="polite" className="mt-4 flex items-center gap-5 text-sm tabular-nums">
        <span>
          <span className="text-muted-foreground">SOL</span> <span className="font-medium">{fmt(sol, 4)}</span>
        </span>
        <span>
          <span className="text-muted-foreground">USDC</span> <span className="font-medium">{fmt(usdc, 2)}</span>
        </span>
        {funded ? (
          <span className="ml-auto inline-flex items-center gap-1 text-xs text-gain">
            <Check className="size-3.5" /> Received
          </span>
        ) : (
          <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" /> Waiting for funds
          </span>
        )}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        Spot ~0.03 SOL · Predictions $5+ USDC · Perps $10+ USDC. Most start with 0.1 SOL and $20 USDC.
      </p>

      {/* Same action either way: funded continues, unfunded skips (remembered so it won't nag). */}
      <Button variant={funded ? "default" : "outline"} className={cn(btn, "mt-5", !funded && "dark:bg-transparent")} onClick={state.skipFund}>
        {funded ? "Continue" : "Skip for now"}
      </Button>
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
