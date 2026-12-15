import { Info } from "lucide-react";
import { cn } from "cn";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Block, Cmd } from "@/lib/docs/content";
import { anchorId } from "@/lib/docs/navigation";

import { CodeBlock } from "./code-block";
import { InlineText } from "./inline-text";
import { SoonBadge } from "./soon-badge";

const NUMBERED_LINE = /^\d+\.\s/;

function Heading({ text }: { text: string }) {
  const id = anchorId(text);
  return (
    <h2 id={id} className="mt-14 mb-4 scroll-mt-20 text-2xl md:scroll-mt-8 font-semibold tracking-tight first:mt-0">
      <a href={`#${id}`} className="underline-offset-8 hover:underline hover:decoration-border">
        {text}
      </a>
    </h2>
  );
}

/** Lines that all start with "1. " render as an ordered list, others as one paragraph. */
function Paragraph({ text }: { text: string }) {
  const lines = text.split("\n");
  if (lines.length === 1 || !lines.every((line) => NUMBERED_LINE.test(line))) {
    return (
      <p className="my-5">
        <InlineText text={text} />
      </p>
    );
  }
  return (
    <ol className="my-5 list-decimal space-y-2 pl-6 marker:text-muted-foreground">
      {lines.map((line, i) => (
        <li key={i} className="pl-1">
          <InlineText text={line.replace(NUMBERED_LINE, "")} />
        </li>
      ))}
    </ol>
  );
}

type Row = { cells: React.ReactNode[]; isSoon?: boolean };

function DocTable({ head, rows }: { head: React.ReactNode[]; rows: Row[] }) {
  return (
    <div className="my-6 overflow-hidden rounded-xl border">
      <Table className="text-[13.5px] leading-6">
        <TableHeader className="bg-muted/50">
          <TableRow>
            {head.map((cell, i) => (
              <TableHead key={i} className="px-4">
                {cell}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, i) => (
            <TableRow key={i} className={row.isSoon ? "text-muted-foreground" : undefined}>
              {row.cells.map((cell, j) => (
                <TableCell key={j} className="px-4 py-3 align-top whitespace-normal">
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const textRow = (cells: string[]): Row => ({ cells: cells.map((cell, i) => <InlineText key={i} text={cell} />) });

const commandRow = (c: Cmd): Row => ({
  isSoon: c.soon,
  cells: [
    <code key="cmd" className="font-mono whitespace-nowrap text-foreground">
      {c.cmd}
    </code>,
    <InlineText key="does" text={c.does} />,
    c.soon ? (
      <SoonBadge key="status" />
    ) : (
      <span key="status" className="text-xs font-medium text-gain">
        Live
      </span>
    ),
  ],
});

function Note({ text, isSoon }: { text: string; isSoon?: boolean }) {
  return (
    <Alert role="note" className={cn("my-6 bg-muted/40 px-4 py-3", isSoon && "flex items-center gap-3")}>
      {isSoon ? <SoonBadge /> : <Info />}
      <AlertDescription className="text-[15px] text-foreground">
        <InlineText text={text} />
      </AlertDescription>
    </Alert>
  );
}

export function DocBlock({ block }: { block: Block }) {
  if ("h" in block) return <Heading text={block.h} />;
  if ("p" in block) return <Paragraph text={block.p} />;
  if ("code" in block) return <CodeBlock code={block.code} />;
  if ("cmds" in block) return <DocTable head={["Command", "Does", "Status"]} rows={block.cmds.map(commandRow)} />;
  if ("table" in block) {
    const [head, ...rows] = block.table;
    return (
      <DocTable
        head={head.map((cell, i) => (
          <InlineText key={i} text={cell} />
        ))}
        rows={rows.map(textRow)}
      />
    );
  }
  return <Note text={block.note} isSoon={block.soon} />;
}
