"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { Segmented } from "@/components/ui/segmented";

type Mode = "light" | "dark" | "system";

const OPTIONS: { value: Mode; label: React.ReactNode }[] = [
  { value: "light", label: <Sun className="size-4" aria-label="Light" /> },
  { value: "dark", label: <Moon className="size-4" aria-label="Dark" /> },
  { value: "system", label: <Monitor className="size-4" aria-label="System" /> },
];

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  return <Segmented className={className} value={(theme as Mode) ?? "system"} onChange={setTheme} options={OPTIONS} />;
}
