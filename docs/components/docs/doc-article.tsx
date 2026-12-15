import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";

import { buttonVariants } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { DocPage } from "@/lib/docs/content";
import { toMarkdown } from "@/lib/docs/markdown";
import { docHref, markdownHref, neighbors, pageHeadings } from "@/lib/docs/navigation";

import { DocBlock } from "./blocks";
import { DocActions } from "./doc-actions";
import { SoonBadge } from "./soon-badge";
import { Toc } from "./toc";

function PageLink({ page, direction }: { page: DocPage; direction: "prev" | "next" }) {
  const isNext = direction === "next";
  return (
    <Link
      href={docHref(page)}
      className={cn(buttonVariants({ variant: "outline" }), "h-auto flex-1 flex-col gap-1 px-4 py-3", isNext ? "items-end" : "items-start")}
    >
      <span className="text-xs font-normal text-muted-foreground">{isNext ? "Next" : "Previous"}</span>
      <span className="flex items-center gap-1.5 text-[15px]">
        {!isNext && <ArrowLeft />}
        {page.title}
        {isNext && <ArrowRight />}
      </span>
    </Link>
  );
}

export function DocArticle({ page }: { page: DocPage }) {
  const { prev, next } = neighbors(page);

  return (
    <div className="mx-auto flex w-full max-w-6xl gap-16 px-6 py-12 md:px-12 lg:py-20">
      <article className="min-w-0 max-w-3xl flex-1 text-base leading-8 text-foreground/90">
        <header>
          <h1 className="flex items-center gap-3 text-4xl font-semibold tracking-tight text-foreground">
            {page.title}
            {page.soon && <SoonBadge />}
          </h1>
          <p className="mt-3 text-xl text-muted-foreground">{page.lead}</p>
          <div className="mt-6">
            <DocActions markdown={toMarkdown(page)} markdownPath={markdownHref(page)} />
          </div>
        </header>
        <Separator className="my-10" />
        {page.body.map((block, i) => (
          <DocBlock key={i} block={block} />
        ))}
        <nav aria-label="Pagination" className="mt-16 flex gap-4">
          {prev ? <PageLink page={prev} direction="prev" /> : <span className="flex-1" />}
          {next ? <PageLink page={next} direction="next" /> : <span className="flex-1" />}
        </nav>
      </article>
      <aside className="sticky top-20 hidden w-56 shrink-0 self-start xl:block">
        <Toc key={page.slug} headings={pageHeadings(page)} />
      </aside>
    </div>
  );
}
