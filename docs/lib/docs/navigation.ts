import { type Block, type DocPage, PAGES } from "./content";

export type DocGroup = { title: string; pages: DocPage[] };

export const DOC_GROUPS: DocGroup[] = [...new Set(PAGES.map((page) => page.group))].map((title) => ({
  title,
  pages: PAGES.filter((page) => page.group === title),
}));

export const docHref = (page: DocPage) => (page.slug ? `/${page.slug}` : "/");

export const findPage = (slug: string) => PAGES.find((page) => page.slug === slug);

/** Previous and next page in sidebar order, for the page footer. */
export function neighbors(page: DocPage) {
  const index = PAGES.indexOf(page);
  return { prev: PAGES[index - 1], next: PAGES[index + 1] };
}

const NON_SLUG = /[^a-z0-9]+/g;
const EDGE_DASHES = /^-|-$/g;

export const anchorId = (heading: string) => heading.toLowerCase().replace(NON_SLUG, "-").replace(EDGE_DASHES, "");

export const isHeading = (block: Block): block is { h: string } => "h" in block;

export const pageHeadings = (page: DocPage) => page.body.filter(isHeading).map((block) => block.h);

/** Raw Markdown route for a page (app/md/[slug]); the overview is "index". */
export const markdownHref = (page: DocPage) => `/md/${page.slug || "index"}`;
