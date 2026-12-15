"use client";

import { FileText, Hash } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { PAGES } from "@/lib/docs/content";
import { blockText } from "@/lib/docs/markdown";
import { anchorId, docHref, isHeading } from "@/lib/docs/navigation";

type Section = { title: string; href: string; keywords: string[]; isHeading: boolean };

/** Per page: the page itself, then one entry per heading with that section's text as keywords. */
const INDEX = PAGES.map((page) => {
  const sections: Section[] = [{ title: page.title, href: docHref(page), keywords: [page.lead], isHeading: false }];
  for (const block of page.body) {
    if (isHeading(block)) {
      sections.push({ title: block.h, href: `${docHref(page)}#${anchorId(block.h)}`, keywords: [], isHeading: true });
    }
    sections.at(-1)!.keywords.push(blockText(block));
  }
  return { page, sections };
});

/** ⌘K / Ctrl+K toggles search. `setOpen` must be stable (a state setter). */
function useSearchShortcut(setOpen: React.Dispatch<React.SetStateAction<boolean>>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      setOpen((open) => !open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);
}

type Props = { open: boolean; onOpenChange: React.Dispatch<React.SetStateAction<boolean>> };

export function SearchDialog({ open, onOpenChange }: Props) {
  const router = useRouter();
  useSearchShortcut(onOpenChange);

  const go = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Search docs" description="Find a command, rule or error">
      <Command>
        <CommandInput placeholder="Search commands, limits, errors…" />
        <CommandList>
          <CommandEmpty>No results.</CommandEmpty>
          {INDEX.map(({ page, sections }) => (
            <CommandGroup key={page.slug} heading={page.title}>
              {sections.map((section) => (
                <CommandItem key={section.href} value={section.href} keywords={[section.title, ...section.keywords]} onSelect={go}>
                  {section.isHeading ? <Hash /> : <FileText />}
                  {section.title}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
