import { Skeleton } from "@/components/ui/skeleton";

const LINE_WIDTHS = ["w-full", "w-11/12", "w-4/5", "w-full", "w-2/3"];

/** Fallback shaped like DocArticle, so the swap to real content doesn't shift the layout. */
export function ArticleSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-6xl gap-16 px-6 py-12 md:px-12 lg:py-20" aria-busy="true">
      <div className="max-w-3xl flex-1">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="mt-5 h-6 w-96 max-w-full" />
        <Skeleton className="mt-6 h-9 w-56" />
        <Skeleton className="my-10 h-px w-full" />
        <div className="space-y-4">
          {LINE_WIDTHS.map((width, i) => (
            <Skeleton key={i} className={`h-4 ${width}`} />
          ))}
        </div>
        <Skeleton className="mt-8 h-28 w-full rounded-xl" />
      </div>
      <div className="hidden w-56 shrink-0 xl:block" />
    </div>
  );
}
