import { useId } from "react";

// Shared flat table: grey rounded header row, first column left-aligned, the rest right-aligned.
const th = "[&>th]:bg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-normal [&>th:first-child]:rounded-l-xl [&>th:first-child]:text-left [&>th:last-child]:rounded-r-xl [&>th]:text-right";
export const td = "[&>td]:px-4 [&>td]:py-3 [&>td]:text-right [&>td:first-child]:text-left";

/** Column labels for the phone card layout (`.table-cards` in globals.css): each cell shows its header above it. */
const cardLabels = (id: string, head: string[]) =>
  `@media (max-width: 640px){${head
    .map((h, i) => (h && i > 0 ? `[data-cards="${id}"] tbody td:nth-child(${i + 1})::before{content:${JSON.stringify(h)}}` : ""))
    .join("")}}`;

// Whole row opens a sheet; hover tints the cells (rows can't round their own background).
const clickRow = `${td} cursor-pointer outline-none [&>td]:transition-colors hover:[&>td]:bg-muted/50 focus-visible:[&>td]:bg-muted/50 [&>td:first-child]:rounded-l-xl [&>td:last-child]:rounded-r-xl`;
export const rowProps = (open: () => void, label: string) => ({
  onClick: open,
  // Only the row's own keys: Enter/Space on a button inside it is that button's.
  onKeyDown: (e: React.KeyboardEvent) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open()),
  tabIndex: 0,
  "aria-label": label,
  className: clickRow,
});

export function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  const id = useId();
  return (
    // overflow-x-auto turns overflow-y to auto too: rows entering with a y offset (rowIn) briefly
    // stick out below and flash a vertical scrollbar. Clip y. On phones rows become cards (no sideways scroll).
    <div className="overflow-x-auto overflow-y-hidden">
      <style>{cardLabels(id, head)}</style>
      <table data-cards={id} className="table-cards w-full text-sm">
        <thead className="text-muted-foreground">
          <tr className={th}>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">{children}</tbody>
      </table>
    </div>
  );
}

export function Name({ title, detail }: { title: React.ReactNode; detail: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-medium">{title}</p>
      <p className="text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

