import Image from "next/image";

/** Charcoal mark in light mode, cream in dark; swapped by CSS so there's no theme flash. */
export function Logo({ size = 26 }: { size?: number }) {
  return (
    <span className="flex items-center gap-2">
      <Image src="/logo.png" alt="" width={size} height={size} priority className="dark:hidden" />
      <Image src="/logo-dark.png" alt="" width={size} height={size} priority className="hidden dark:block" />
      <span className="text-xl font-semibold tracking-tight">
        bettr <span className="font-normal text-muted-foreground">Docs</span>
      </span>
    </span>
  );
}
