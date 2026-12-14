/** Staggered fade-up for list/table rows. */
export const rowIn = (i: number) =>
  ({
    initial: { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0 },
    transition: { delay: Math.min(i, 12) * 0.035, duration: 0.3, ease: "easeOut" },
  }) as const;
