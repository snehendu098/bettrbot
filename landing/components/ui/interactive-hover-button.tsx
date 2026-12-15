import { ArrowRight } from "lucide-react";
import type { AnchorHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/**
 * Magic UI interactive hover button, as a link (it navigates) and in the landing's dark pill
 * colours: the dot grows to fill the pill white and the label slides out for an arrowed copy.
 */
export function InteractiveHoverButton({ children, className, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      className={cn(
        "group relative inline-flex h-[30px] w-auto cursor-pointer items-center overflow-hidden rounded-full border border-[#333] px-[14px] text-center text-[12.5px] font-medium whitespace-nowrap text-[#eee]",
        className,
      )}
      {...props}
    >
      <span className="flex items-center justify-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-white transition-all duration-300 group-hover:scale-[100.8]" />
        <span className="inline-block transition-all duration-300 group-hover:translate-x-12 group-hover:opacity-0">
          {children}
        </span>
      </span>
      <span
        aria-hidden="true"
        className="absolute top-0 left-0 z-10 flex h-full w-full translate-x-12 items-center justify-center gap-1.5 text-[#111] opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100"
      >
        <span>{children}</span>
        <ArrowRight className="size-3.5" />
      </span>
    </a>
  );
}
