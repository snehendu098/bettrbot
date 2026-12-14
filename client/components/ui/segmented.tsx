"use client";

import { motion } from "motion/react";
import { useId } from "react";
import { cn } from "cn";

type Props<T extends string> = { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; className?: string };

/** Pill toggle; the active background slides between options. */
export function Segmented<T extends string>({ value, onChange, options, className }: Props<T>) {
  const id = useId();
  return (
    <div role="tablist" className={cn("flex rounded-full bg-muted p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "relative flex-1 cursor-pointer rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
            o.value === value ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.value === value && (
            <motion.span
              layoutId={id}
              className="absolute inset-0 rounded-full bg-card shadow-sm dark:bg-neutral-700"
              transition={{ type: "spring", duration: 0.3, bounce: 0.15 }}
            />
          )}
          <span className="relative flex items-center justify-center gap-1.5">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
