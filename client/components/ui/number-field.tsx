import { cn } from "cn";

/** Labelled decimal input with an optional prefix/suffix ("$", "x", "SOL"). Accepts digits and one dot. */
export function NumberField({
  label,
  value,
  onChange,
  prefix,
  suffix,
  placeholder = "0",
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  className?: string;
}) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="flex h-10 items-center gap-1 rounded-xl border px-3 text-sm focus-within:border-ring">
        {prefix && <span className="text-muted-foreground">{prefix}</span>}
        <input
          inputMode="decimal"
          placeholder={placeholder}
          value={value}
          onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && onChange(e.target.value)}
          className="min-w-0 flex-1 bg-transparent tabular-nums outline-none"
        />
        {suffix && <span className="text-muted-foreground">{suffix}</span>}
      </span>
    </label>
  );
}
