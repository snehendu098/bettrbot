"use client";

// One confirm step for every web trade: shows what the bot would do (/preview, plus the CoinGecko
// screen for spot buys), then runs the same command server-side (/trade). No wallet popup: trades go
// through the bot's delegate, under the user's trading rules. Sells don't wait on the preview: /trade
// re-runs every guard (limits, fair price, fee floor), so the preview is informational for them.
import { usePrivy } from "@privy-io/react-auth";
import { CircleCheck, CircleX } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "cn";

import { SafetyCheck } from "@/components/coingecko";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { refreshSoon } from "@/components/wallet-dialogs";
import { api, ApiError, type TradePreview } from "@/lib/api";
import { BOT_USERNAME } from "@/lib/config";

/** A bot command, e.g. "p c SOL 50%", and the dialog title. */
export type TradeIntent = { command: string; title: string };

export function ConfirmTrade({ intent, onClose }: { intent: TradeIntent | null; onClose: () => void }) {
  // Keep the last intent on screen while the dialog animates out.
  const [last, setLast] = useState(intent);
  if (intent && intent !== last) setLast(intent);
  const shown = intent ?? last;
  return (
    <Modal open={!!intent} onOpenChange={(o) => !o && onClose()} title={shown?.title ?? "Confirm trade"}>
      {shown && <Body key={shown.command + shown.title} command={shown.command} onClose={onClose} />}
    </Modal>
  );
}

const isSell = (command: string) => /^s s /i.test(command);

const failure = (e: unknown) =>
  e instanceof ApiError && e.status === 429
    ? "Too many trades in a minute. Wait a moment and try again."
    : e instanceof ApiError && e.status === 409
      ? "This trade was already sent."
      : e instanceof Error
        ? e.message
        : "Something went wrong";

function Body({ command, onClose }: { command: string; onClose: () => void }) {
  const { getAccessToken } = usePrivy();
  const [preview, setPreview] = useState<TradePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    api.preview(getAccessToken, command).then(
      (p) => live && setPreview(p),
      (e) => live && setPreviewError(failure(e)),
    );
    return () => {
      live = false;
    };
  }, [command, getAccessToken]);

  const confirm = async () => {
    setSending(true);
    try {
      const r = await api.trade(getAccessToken, command, crypto.randomUUID());
      setResult({ ok: r.status === "ok", text: r.reply });
      if (r.status === "ok") refreshSoon();
    } catch (e) {
      setResult({ ok: false, text: failure(e) });
    } finally {
      setSending(false);
    }
  };

  if (result)
    return (
      <div className="flex flex-col gap-4" role="status">
        <div className={cn("flex gap-3 rounded-2xl px-4 py-3 text-sm", result.ok ? "bg-gain/10" : "bg-destructive/10")}>
          {result.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-gain" /> : <CircleX className="mt-0.5 size-4 shrink-0 text-destructive" />}
          <p className="whitespace-pre-line">{result.text}</p>
        </div>
        <Button className="h-11 w-full cursor-pointer rounded-xl" onClick={onClose}>
          Done
        </Button>
      </div>
    );

  const sell = isSell(command);
  const previewFailed = !!previewError || (!!preview && preview.status !== "ok");
  // buys need a clean preview; sells can go right away unless the preview came back with a problem
  const canConfirm = sell ? !previewFailed : preview?.status === "ok";
  return (
    <div className="flex flex-col gap-4">
      {sell ? (
        <SellPreview preview={preview} error={previewError} />
      ) : preview ? (
        <p className={cn("whitespace-pre-line rounded-2xl bg-muted/60 px-4 py-3 text-sm", preview.status !== "ok" && "text-destructive")}>{preview.reply}</p>
      ) : previewError ? (
        <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">Couldn’t check this trade: {previewError}</p>
      ) : (
        <div className="h-16 animate-pulse rounded-2xl bg-muted" aria-label="Checking trade" />
      )}
      {!sell && preview?.coingecko && <SafetyCheck check={preview.coingecko} />}
      <p className="text-xs text-muted-foreground">
        Same as tweeting{" "}
        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
          @{BOT_USERNAME} {command}
        </code>
      </p>
      <div className="flex gap-2">
        <Button variant="outline" className="h-11 flex-1 cursor-pointer rounded-xl" onClick={onClose}>
          Cancel
        </Button>
        <Button className="h-11 flex-1 cursor-pointer rounded-xl" disabled={!canConfirm || sending} onClick={confirm}>
          {sending ? "Sending…" : "Confirm"}
        </Button>
      </div>
    </div>
  );
}

/** Small inline line for sells: the quote once it arrives, or the reason the sell won't go through. */
function SellPreview({ preview, error }: { preview: TradePreview | null; error: string | null }) {
  if (error) return <p className="text-sm text-destructive">Couldn’t check this sell: {error}</p>;
  if (!preview) return <p className="text-sm text-muted-foreground" aria-live="polite">Getting a quote…</p>;
  return (
    <p className={cn("whitespace-pre-line text-sm", preview.status !== "ok" && "text-destructive")} aria-live="polite">
      {preview.reply}
    </p>
  );
}
