// Shared flat table: grey rounded header row, first column left-aligned, the rest right-aligned.
const th = "[&>th]:bg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-normal [&>th:first-child]:rounded-l-xl [&>th:first-child]:text-left [&>th:last-child]:rounded-r-xl [&>th]:text-right";
export const td = "[&>td]:px-4 [&>td]:py-3 [&>td]:text-right [&>td:first-child]:text-left";

export function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    // overflow-x-auto turns overflow-y to auto too: rows entering with a y offset (rowIn) briefly
    // stick out below and flash a vertical scrollbar. Clip y; x still scrolls on narrow screens.
    <div className="overflow-x-auto overflow-y-hidden">
      <table className="w-full text-sm">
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

