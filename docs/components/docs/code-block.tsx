import { CopyButton } from "./copy-button";

// Light-touch highlighting for bot commands; code blocks stay dark in both themes.
const COMMENT = /\s+#\s.*$/;
const SPACES = /(\s+)/;
const OPTION = /^(lim|tp|sl|mc|slip|ts)[\d<+\-.]|^(pac|phx|pacifica|phoenix)$/i;
const NUMBER = /^[$+\-]?\d[\d.,]*[%xkmbhd]?$|^\$</i;
const VERB = /^[a-z|]{1,3}$/i;
const PLACEHOLDER = /^[<[…]/;

const COLOR = {
  mention: "text-[#c4a7e7]",
  keyword: "text-[#f28b82]",
  option: "text-[#8ab4f8]",
  number: "text-[#f3c77a]",
  placeholder: "text-neutral-400 italic",
  comment: "text-neutral-500",
};

function wordColor(word: string, index: number): string | undefined {
  if (word.startsWith("@")) return COLOR.mention;
  if (PLACEHOLDER.test(word)) return COLOR.placeholder;
  if (OPTION.test(word)) return COLOR.option;
  if (NUMBER.test(word)) return COLOR.number;
  if (index === 0 || (index === 1 && VERB.test(word))) return COLOR.keyword;
}

function CommandLine({ line }: { line: string }) {
  const comment = COMMENT.exec(line)?.[0];
  const command = comment ? line.slice(0, -comment.length) : line;
  let index = 0;
  return (
    <span className="block min-h-[1lh]">
      {command.split(SPACES).map((part, i) => {
        if (!part.trim()) return part;
        const color = wordColor(part, part.startsWith("@") ? -1 : index++);
        return color ? (
          <span key={i} className={color}>
            {part}
          </span>
        ) : (
          part
        );
      })}
      {comment && <span className={COLOR.comment}>{comment}</span>}
    </span>
  );
}

/** Copy drops the `# comments`, so the result is ready to post. */
const copyText = (code: string) =>
  code
    .split("\n")
    .map((line) => line.replace(COMMENT, "").trimEnd())
    .join("\n");

export function CodeBlock({ code }: { code: string }) {
  return (
    <div className="relative my-6 rounded-xl bg-code shadow-sm ring-1 ring-foreground/10">
      <pre className="overflow-x-auto py-4 pl-5 pr-14 font-mono text-[13.5px] leading-7 text-neutral-100">
        <code>
          {code.split("\n").map((line, i) => (
            <CommandLine key={i} line={line} />
          ))}
        </code>
      </pre>
      <CopyButton text={copyText(code)} className="absolute top-3 right-3 text-neutral-400 hover:bg-white/10 hover:text-neutral-100" />
    </div>
  );
}
