"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { cn } from "cn";

import { Switch } from "@/components/ui/switch";

const noop = () => () => {};

/** Light/dark switch. The default theme stays "system" until the user flips it. */
export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  // resolvedTheme is unknown on the server; render a same-size placeholder until hydrated.
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  return (
    <span className={cn("inline-flex items-center gap-2 text-muted-foreground [&_svg]:size-4", className)}>
      <Sun aria-hidden />
      {mounted ? (
        <Switch
          aria-label="Dark mode"
          checked={resolvedTheme === "dark"}
          onCheckedChange={(dark) => setTheme(dark ? "dark" : "light")}
        />
      ) : (
        <span className="inline-block h-[18.4px] w-8" />
      )}
      <Moon aria-hidden />
    </span>
  );
}
