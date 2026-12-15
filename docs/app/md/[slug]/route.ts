import { PAGES } from "@/lib/docs/content";
import { toMarkdown } from "@/lib/docs/markdown";
import { findPage } from "@/lib/docs/navigation";

const OVERVIEW = "index";

export const generateStaticParams = () => PAGES.map(({ slug }) => ({ slug: slug || OVERVIEW }));

export async function GET(_request: Request, { params }: RouteContext<"/md/[slug]">) {
  const { slug } = await params;
  const page = findPage(slug === OVERVIEW ? "" : slug);
  if (!page) return new Response("Not found", { status: 404 });
  return new Response(toMarkdown(page), { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
}
