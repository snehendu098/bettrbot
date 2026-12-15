"use client";

import { ChevronDown, FileText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import { CopyButton } from "./copy-button";

const ASSISTANTS = [
  { label: "Open in Claude", url: (prompt: string) => `https://claude.ai/new?q=${encodeURIComponent(prompt)}` },
  { label: "Open in ChatGPT", url: (prompt: string) => `https://chatgpt.com/?q=${encodeURIComponent(prompt)}` },
];

const askPrompt = (markdownUrl: string) => `Read ${markdownUrl} and help me use bettr, the X trading bot.`;

/** "Copy Markdown" plus an "Open" menu: raw Markdown, or hand the page to an assistant. */
export function DocActions({ markdown, markdownPath }: { markdown: string; markdownPath: string }) {
  const openAssistant = (url: (prompt: string) => string) => {
    const markdownUrl = new URL(markdownPath, window.location.origin).href;
    window.open(url(askPrompt(markdownUrl)), "_blank", "noreferrer");
  };

  return (
    <ButtonGroup>
      <CopyButton text={markdown} label="Copy Markdown" />
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="lg" />}>
          Open
          <ChevronDown data-icon="inline-end" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48">
          <DropdownMenuItem onClick={() => window.open(markdownPath, "_blank")}>
            <FileText />
            View as Markdown
          </DropdownMenuItem>
          {ASSISTANTS.map(({ label, url }) => (
            <DropdownMenuItem key={label} onClick={() => openAssistant(url)}>
              {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  );
}
