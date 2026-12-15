"use client";

import "lenis/dist/lenis.css";

import type { LenisOptions } from "lenis";
import { ReactLenis, useLenis } from "lenis/react";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

// Smooth wheel and smooth in-page anchors (TOC). Touch keeps native scrolling.
const SMOOTH: LenisOptions = { lerp: 0.12, anchors: true };
const INSTANT: LenisOptions = { smoothWheel: false, anchors: false };

function subscribe(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const usePrefersReducedMotion = () =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );

/** Lenis owns the scroll position, so Next's scroll-to-top on navigation has to go through it. */
function ScrollTopOnNavigate() {
  const lenis = useLenis();
  const pathname = usePathname();
  useEffect(() => {
    lenis?.scrollTo(0, { immediate: true });
  }, [lenis, pathname]);
  return null;
}

/**
 * The docs panel's scroller. Desktop: fills the inset frame and scrolls inside it.
 * Phones: grows with content, so the window scrolls natively.
 */
export function SmoothScroll({ children }: { children: React.ReactNode }) {
  const isReduced = usePrefersReducedMotion();
  return (
    <ReactLenis options={isReduced ? INSTANT : SMOOTH} className="flex-1 md:min-h-0 md:overflow-y-auto">
      <ScrollTopOnNavigate />
      {children}
    </ReactLenis>
  );
}
