import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ArticleSkeleton } from "@/components/docs/article-skeleton";
import { DocArticle } from "@/components/docs/doc-article";
import { PAGES } from "@/lib/docs/content";
import { findPage } from "@/lib/docs/navigation";

type Params = PageProps<"/[slug]">["params"];

export const generateStaticParams = () => PAGES.filter((page) => page.slug).map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: PageProps<"/[slug]">): Promise<Metadata> {
  const page = findPage((await params).slug);
  return page ? { title: page.title, description: page.lead } : {};
}

/** Reads the slug inside Suspense, so the route keeps one App Shell shared by every docs link. */
async function DocContent({ params }: { params: Params }) {
  const page = findPage((await params).slug);
  if (!page) notFound();
  return <DocArticle page={page} />;
}

export default function DocPage({ params }: PageProps<"/[slug]">) {
  return (
    <Suspense fallback={<ArticleSkeleton />}>
      <DocContent params={params} />
    </Suspense>
  );
}
