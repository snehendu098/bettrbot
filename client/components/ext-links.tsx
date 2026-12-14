import { ArrowUpRight } from "lucide-react";

import { postUrl, txUrl } from "@/lib/config";

const chip =
  "inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:border-input hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

const None = () => <span className="text-xs text-muted-foreground">—</span>;

function Ext({ href, label, title }: { href: string; label: string; title: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" title={title} className={chip}>
      {label}
      <ArrowUpRight className="size-3" />
    </a>
  );
}

export const PostLink = ({ id }: { id?: string | null }) =>
  id ? <Ext href={postUrl(id)} label="Post" title="View post on X" /> : <None />;

export const TxLink = ({ signature }: { signature?: string | null }) =>
  signature ? <Ext href={txUrl(signature)} label="Tx" title={`View ${signature.slice(0, 8)}… on Solscan`} /> : <None />;
