"use client";

// Smooth page scrolling (Lenis on the window). Scroll areas that must stay native carry
// `data-lenis-prevent` (sheets, dialogs, the Vela chart). Off with prefers-reduced-motion.
import "lenis/dist/lenis.css";
import { ReactLenis, useLenis } from "lenis/react";
import { useEffect, useSyncExternalStore } from "react";

const REDUCED = "(prefers-reduced-motion: reduce)";
const useReducedMotion = () =>
  useSyncExternalStore(
    (cb) => {
      const m = matchMedia(REDUCED);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => matchMedia(REDUCED).matches,
    () => true, // server: render without Lenis
  );

/** base-ui locks the page with an inline `overflow-y: hidden` on <html> or <body>; Lenis would still scroll it. */
function PauseWhileLocked() {
  const lenis = useLenis();
  useEffect(() => {
    if (!lenis) return;
    const { documentElement: html, body } = document;
    const sync = () => (html.style.overflowY === "hidden" || body.style.overflowY === "hidden" ? lenis.stop() : lenis.start());
    const observer = new MutationObserver(sync);
    observer.observe(html, { attributes: true, attributeFilter: ["style"] });
    observer.observe(body, { attributes: true, attributeFilter: ["style"] });
    sync();
    return () => observer.disconnect();
  }, [lenis]);
  return null;
}

export function SmoothScroll({ children }: { children: React.ReactNode }) {
  if (useReducedMotion()) return children;
  return (
    <ReactLenis root>
      <PauseWhileLocked />
      {children}
    </ReactLenis>
  );
}
