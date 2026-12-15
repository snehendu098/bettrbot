import type { Block, Cmd, DocPage } from "./content";

const PIPE = /\|/g;

const tableRow = (cells: string[]) => `| ${cells.map((cell) => cell.replace(PIPE, "\\|")).join(" | ")} |`;

function markdownTable([head, ...rows]: string[][]) {
  return [tableRow(head), tableRow(head.map(() => "---")), ...rows.map(tableRow)].join("\n");
}

const commandRow = (c: Cmd) => [`\`${c.cmd}\``, c.does, c.soon ? "Coming soon" : "Live"];

function blockMarkdown(block: Block): string {
  if ("h" in block) return `## ${block.h}`;
  if ("p" in block) return block.p;
  if ("code" in block) return "```\n" + block.code + "\n```";
  if ("table" in block) return markdownTable(block.table);
  if ("cmds" in block) return markdownTable([["Command", "Does", "Status"], ...block.cmds.map(commandRow)]);
  return `> ${block.soon ? "**Coming soon.** " : ""}${block.note}`;
}

export const toMarkdown = (page: DocPage) => [`# ${page.title}`, page.lead, ...page.body.map(blockMarkdown)].join("\n\n") + "\n";

/** Plain text of a block, for search. */
export function blockText(block: Block): string {
  if ("h" in block) return block.h;
  if ("p" in block) return block.p;
  if ("code" in block) return block.code;
  if ("table" in block) return block.table.flat().join(" ");
  if ("cmds" in block) return block.cmds.map((c) => `${c.cmd} ${c.does}`).join(" ");
  return block.note;
}
