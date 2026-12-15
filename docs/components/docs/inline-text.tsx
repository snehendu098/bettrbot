import Link from "next/link";

// `code`, **bold**, *em* and [text](href) inside a content string.
const MARKUP = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
const LINK = /^\[([^\]]+)\]\(([^)]+)\)$/;
const EXTERNAL = /^https?:/;
const FILE = /\.zip$/;
const LINK_CLASS =
  "font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground";

function Token({ token }: { token: string }) {
  if (token.startsWith("`")) {
    return (
      <code className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[0.875em]">
        {token.slice(1, -1)}
      </code>
    );
  }
  if (token.startsWith("**"))
    return (
      <strong className="font-semibold text-foreground">
        {token.slice(2, -2)}
      </strong>
    );
  if (token.startsWith("*")) return <em>{token.slice(1, -1)}</em>;
  const link = LINK.exec(token);
  if (!link) return token;
  const [, label, href] = link;
  if (EXTERNAL.test(href)) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={LINK_CLASS}>
        {label}
      </a>
    );
  }
  if (FILE.test(href)) {
    return (
      <a href={href} download className={LINK_CLASS}>
        {label}
      </a>
    );
  }
  return (
    <Link href={href} className={LINK_CLASS}>
      {label}
    </Link>
  );
}

export function InlineText({ text }: { text: string }) {
  return text
    .split(MARKUP)
    .map((token, i) => (i % 2 ? <Token key={i} token={token} /> : token));
}
