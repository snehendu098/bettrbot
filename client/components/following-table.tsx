"use client";

// Followed wallets: label or short address, PnL, last trade, Unfollow. Row opens the WalletSheet.
// `full` (the /following page) adds unrealized PnL and an inline label editor.
import { Check, Pencil, X } from "lucide-react";
import * as motion from "motion/react-client";
import { useState } from "react";
import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Name, rowProps, Table } from "@/components/ui/table";
import { useFollows } from "@/hooks/use-follows";
import type { Follow } from "@/lib/api";
import { ago, shortAddress, signedUsd } from "@/lib/format";
import { rowIn } from "@/lib/motion";

const pnl = (n: number | null) => (n == null ? <span className="text-muted-foreground">—</span> : <span className={cn("font-medium", n >= 0 ? "text-gain" : "text-destructive")}>{signedUsd(n)}</span>);
/** Inner controls act on their own; the row's click/keys open the sheet. */
const stop = { onClick: (e: React.MouseEvent) => e.stopPropagation(), onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation() };

type Props = { rows: Follow[]; onOpen: (address: string) => void; full?: boolean };

export function FollowingTable({ rows, onOpen, full }: Props) {
  const { unfollow, follow } = useFollows();
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<{ address: string; text: string } | null>(null);
  const fail = (address: string) => (e: unknown) => setError({ address, text: e instanceof Error ? e.message : "Couldn't update" });

  const head = full ? ["Wallet", "Realized PnL", "Unrealized PnL", "Last trade", ""] : ["Wallet", "Realized PnL", "Last trade", ""];
  return (
    <Table head={head}>
      {rows.map((f, i) => {
        const name = f.label ?? shortAddress(f.address);
        return (
          <motion.tr key={f.address} {...rowIn(i)} {...rowProps(() => onOpen(f.address), `${name} trades`)}>
            <td>
              {editing === f.address ? (
                <LabelEditor
                  initial={f.label ?? ""}
                  onCancel={() => setEditing(null)}
                  onSave={(label) => {
                    setEditing(null);
                    setError(null);
                    follow(f.address, label).catch(fail(f.address));
                  }}
                />
              ) : (
                <div className="flex items-center gap-1.5">
                  <Name title={f.label ?? <span className="font-mono">{shortAddress(f.address)}</span>} detail={f.label ? <span className="font-mono">{shortAddress(f.address)}</span> : "Wallet"} />
                  {full && (
                    <button
                      type="button"
                      {...stop}
                      onClick={(e) => (e.stopPropagation(), setEditing(f.address))}
                      aria-label={`Edit label for ${name}`}
                      className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Pencil className="size-3.5" />
                    </button>
                  )}
                </div>
              )}
              {error?.address === f.address && (
                <p role="alert" className="mt-1 text-xs text-destructive">
                  {error.text}
                </p>
              )}
            </td>
            <td>{pnl(f.realized_pnl_usd)}</td>
            {full && <td>{pnl(f.unrealized_pnl_usd)}</td>}
            <td className="text-muted-foreground tabular-nums">{f.last_trade_at ? `${ago(f.last_trade_at)} ago` : "—"}</td>
            <td>
              <Button
                size="sm"
                variant="outline"
                className="cursor-pointer rounded-full"
                {...stop}
                onClick={(e) => {
                  e.stopPropagation();
                  setError(null);
                  unfollow(f.address).catch(fail(f.address));
                }}
                aria-label={`Unfollow ${name}`}
              >
                Unfollow
              </Button>
            </td>
          </motion.tr>
        );
      })}
    </Table>
  );
}

/** Enter saves, Esc cancels. Empty clears the label. */
function LabelEditor({ initial, onSave, onCancel }: { initial: string; onSave: (label: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  const tooLong = value.trim().length > 32;
  return (
    <form
      {...stop}
      onSubmit={(e) => {
        e.preventDefault();
        if (!tooLong) onSave(value.trim());
      }}
      className="flex items-center gap-1"
    >
      <input
        // Opened by the user's click on "Edit label": take focus.
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onCancel())}
        maxLength={40}
        placeholder="Label"
        aria-label="Wallet label"
        aria-invalid={tooLong}
        className="h-8 w-36 min-w-0 rounded-lg border bg-transparent px-2 text-sm outline-none focus:border-ring aria-invalid:border-destructive"
      />
      <button type="submit" aria-label="Save label" disabled={tooLong} className="grid size-8 cursor-pointer place-items-center rounded-full text-gain hover:bg-muted disabled:opacity-50">
        <Check className="size-4" />
      </button>
      <button type="button" aria-label="Cancel" onClick={onCancel} className="grid size-8 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted">
        <X className="size-4" />
      </button>
    </form>
  );
}
