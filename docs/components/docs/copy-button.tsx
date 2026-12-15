"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

const COPIED_MS = 1500;

function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), COPIED_MS);
  };
  return { copied, copy };
}

/** Icon-only by default; pass `label` for a labelled outline button. */
export function CopyButton({ text, label, className }: { text: string; label?: string; className?: string }) {
  const { copied, copy } = useCopy(text);
  const Icon = copied ? Check : Copy;

  if (label) {
    return (
      <Button variant="outline" size="lg" onClick={copy} className={className}>
        <Icon data-icon="inline-start" />
        {copied ? "Copied" : label}
      </Button>
    );
  }
  return (
    <Button variant="ghost" size="icon-sm" onClick={copy} aria-label={copied ? "Copied" : "Copy"} className={className}>
      <Icon />
    </Button>
  );
}
