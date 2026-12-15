"use client";

import { AlignLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "cn";

import { anchorId } from "@/lib/docs/navigation";

// A heading is "current" once it passes the top quarter of the viewport.
const SPY_MARGIN = "0px 0px -75% 0px";

function useActiveHeading(ids: string[]) {
  const [active, setActive] = useState(ids[0]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: SPY_MARGIN },
    );
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [ids]);

  return active;
}

export function Toc({ headings }: { headings: string[] }) {
  const [ids] = useState(() => headings.map(anchorId));
  const active = useActiveHeading(ids);
  if (!headings.length) return null;

  return (
    <nav aria-label="On this page" className="text-sm">
      <p className="mb-3 flex items-center gap-2 text-muted-foreground">
        <AlignLeft className="size-4" aria-hidden />
        On this page
      </p>
      <ul className="space-y-0.5">
        {headings.map((heading, i) => (
          <li key={ids[i]}>
            <a
              href={`#${ids[i]}`}
              aria-current={active === ids[i] ? "location" : undefined}
              className={cn(
                "block rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground",
                active === ids[i] && "bg-muted text-foreground",
              )}
            >
              {heading}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
