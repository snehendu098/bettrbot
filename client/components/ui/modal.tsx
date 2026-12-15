"use client";

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Element to focus on open (default: the first focusable, i.e. the close button). */
  initialFocus?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
};

/** Base UI dialog (focus trap, Esc, a11y) animated by motion: keepMounted + AnimatePresence lets exit play. */
export function Modal({ open, onOpenChange, title, description, initialFocus, children }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal keepMounted>
            <Dialog.Backdrop
              render={
                <motion.div
                  className="fixed inset-0 z-50 bg-neutral-950/30 backdrop-blur-[2px]"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                />
              }
            />
            <Dialog.Popup
              data-lenis-prevent
              initialFocus={initialFocus}
              render={
                <motion.div
                  className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-sm rounded-3xl border bg-card p-6 shadow-2xl outline-none"
                  initial={{ opacity: 0, scale: 0.96, x: "-50%", y: "-46%" }}
                  animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
                  exit={{ opacity: 0, scale: 0.96, x: "-50%", y: "-46%" }}
                  transition={{ type: "spring", duration: 0.35, bounce: 0.15 }}
                />
              }
            >
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
                  {description && (
                    <Dialog.Description className="text-sm text-muted-foreground">{description}</Dialog.Description>
                  )}
                </div>
                <Dialog.Close
                  aria-label="Close"
                  className="-mr-2 -mt-1 grid size-8 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X className="size-4" />
                </Dialog.Close>
              </div>
              <AutoHeight>{children}</AutoHeight>
            </Dialog.Popup>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

/** Springs to the content's measured height, so tab/step swaps resize smoothly instead of jumping. */
function AutoHeight({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setHeight(entry.borderBoxSize[0].blockSize));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <motion.div
      initial={false}
      animate={{ height }}
      transition={{ type: "spring", duration: 0.4, bounce: 0 }}
      className="-m-1 overflow-hidden"
    >
      {/* Padding lives inside the measured box (room for focus rings) so the animated height includes it. */}
      <div ref={ref} className="relative p-1">
        {children}
      </div>
    </motion.div>
  );
}
