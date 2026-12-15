"use client";

import { MotionConfig, motion } from "motion/react";
import type { ReactNode } from "react";

const HIDDEN = { opacity: 0, y: 32 };
const SHOWN = { opacity: 1, y: 0 };
const TRANSITION = { duration: 0.7, ease: [0.22, 1, 0.36, 1] } as const;

/** Fades its content up the first time it scrolls into view; motion only, no slide, for reduced-motion users. */
export function FadeIn({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <motion.div initial={HIDDEN} whileInView={SHOWN} viewport={{ once: true, amount: 0.15 }} transition={TRANSITION}>
        {children}
      </motion.div>
    </MotionConfig>
  );
}
