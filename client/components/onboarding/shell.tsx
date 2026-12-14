"use client";

import { ArrowLeft, ArrowRight, ChevronLeft } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { cn } from "cn";
import { useEffect, useRef, useState } from "react";

import { Logo } from "@/components/logo";
import { CHARS, css, dot, type RGB, SCENES } from "@/components/onboarding/scene";
import { ThemeToggle } from "@/components/theme-toggle";

const SLIDES = [
  { title: "Tweet a trade. bettr buys it from your wallet.", cmd: "@bettrbot0 s b BONK 0.1", caption: "Spot", sub: "Any Solana token, swapped in seconds" },
  { title: "Go long or short with leverage, from a post.", cmd: "@bettrbot0 p l SOL $10 5x", caption: "Perps", sub: "Phoenix and Pacifica" },
  { title: "Take a side on what happens next.", cmd: "@bettrbot0 m y K7Q2 $5", caption: "Predictions", sub: "Yes or No on live markets" },
  { title: "See a trade you like? Reply with the same one.", cmd: "Reply with this trade", caption: "Copy a trade", sub: "One click with the bettr extension for X" },
];
const AUTO_MS = 6000;

export const STEPS = ["Sign in", "Trading rules", "Bot signer", "Fund"] as const;

function StepIndicator({ step, reach, onSelect }: { step: number; reach: number; onSelect: (i: number) => void }) {
  return (
    <nav aria-label="Setup steps">
      <ol className="flex gap-1.5">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1">
            <button
              type="button"
              aria-label={s}
              aria-current={i === step ? "step" : undefined}
              disabled={i > reach || i === step}
              onClick={() => onSelect(i)}
              className="group block w-full cursor-pointer py-2 disabled:cursor-default"
            >
              <span className="relative block h-1 overflow-hidden rounded-full bg-border">
                {/* Reached (revisitable) layer, then the solid "done up to here" layer; both grow from the left. */}
                <motion.span
                  className="absolute inset-0 origin-left bg-foreground/40 transition-colors group-hover:bg-foreground/60"
                  initial={false}
                  animate={{ scaleX: i <= reach ? 1 : 0 }}
                  transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                />
                <motion.span
                  className="absolute inset-0 origin-left bg-foreground"
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: i <= step ? 1 : 0 }}
                  transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: i <= step ? i * 0.06 : 0 }}
                />
              </span>
            </button>
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">{step < STEPS.length ? `Step ${step + 1} of ${STEPS.length} · ${STEPS[step]}` : "Setup complete"}</p>
    </nav>
  );
}

const CELL_W = 7;
const CELL_H = 10;

/** A pointillist scene per slide in coloured ASCII, filling its parent. Dots keep re-dabbing; a new slide dissolves in. */
function AsciiScene({ index }: { index: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion();
  // The effect below owns drawing; this hands it a new scene without restarting it.
  const show = useRef<(i: number) => void>(() => {});

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let cols = 0;
    let rows = 0;
    let bases: RGB[] = [];
    let current = index;
    let queue: number[] = []; // cells still showing the previous scene
    const dab = (i: number) => {
      const b = bases[i];
      const x = (i % cols) * CELL_W;
      const y = Math.floor(i / cols) * CELL_H;
      ctx.fillStyle = css(b, 0.5);
      ctx.fillRect(x, y, CELL_W, CELL_H);
      ctx.fillStyle = css(dot(b, Math.random(), Math.random()));
      ctx.fillText(CHARS[Math.floor(Math.random() * CHARS.length)], x + CELL_W / 2, y + CELL_H / 2);
    };
    const paint = () => {
      const scene = SCENES[current];
      bases = Array.from({ length: cols * rows }, (_, i) => scene((i % cols) / cols, Math.floor(i / cols) / rows));
    };
    const layout = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = `bold ${CELL_H}px ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      cols = Math.ceil(width / CELL_W);
      rows = Math.ceil(height / CELL_H);
      paint();
      queue = [];
      for (let i = 0; i < bases.length; i++) dab(i);
    };
    show.current = (i) => {
      current = i;
      paint();
      if (reduce) {
        for (let k = 0; k < bases.length; k++) dab(k);
        return;
      }
      queue = Array.from(bases.keys());
      for (let k = queue.length - 1; k > 0; k--) {
        const j = Math.floor(Math.random() * (k + 1));
        [queue[k], queue[j]] = [queue[j], queue[k]];
      }
    };
    const ro = new ResizeObserver(layout);
    ro.observe(canvas);
    if (reduce) return () => ro.disconnect();
    const tick = setInterval(() => {
      for (const i of queue.splice(0, Math.ceil(bases.length / 12))) dab(i); // ~1s dissolve
      for (let k = 0; k < bases.length / 40; k++) dab(Math.floor(Math.random() * bases.length));
    }, 80);
    return () => {
      ro.disconnect();
      clearInterval(tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `index` is read once on mount; later changes go through `show`.
  }, [reduce]);

  useEffect(() => show.current(index), [index]);

  return <canvas ref={ref} aria-hidden className="absolute inset-0 size-full" />;
}

function Carousel() {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduce = useReducedMotion();
  const go = (d: number) => setI((n) => (n + d + SLIDES.length) % SLIDES.length);

  useEffect(() => {
    if (reduce || paused) return;
    const t = setTimeout(() => setI((n) => (n + 1) % SLIDES.length), AUTO_MS);
    return () => clearTimeout(t);
  }, [i, reduce, paused]);

  const s = SLIDES[i];
  const arrow = "grid size-9 cursor-pointer place-items-center rounded-full text-white/90 transition-colors hover:bg-white/10 outline-none focus-visible:ring-2 focus-visible:ring-white/60";
  return (
    <section
      aria-roledescription="carousel"
      aria-label="What you can do with bettr"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="relative h-full overflow-hidden rounded-2xl bg-[#1c1917] text-white"
    >
      <AsciiScene index={i} />
      <div className="absolute inset-0 bg-linear-to-t from-black/80 via-black/20 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 flex items-end gap-4 p-5 md:p-6">
        <div className="min-w-0 flex-1" aria-live={paused ? "polite" : "off"}>
          <div className="mb-3 flex gap-1.5" role="tablist" aria-label="Slides">
            {SLIDES.map((sl, n) => (
              <button
                key={sl.caption}
                role="tab"
                aria-selected={n === i}
                aria-label={sl.caption}
                onClick={() => setI(n)}
                className={cn("size-1.5 cursor-pointer rounded-full transition-colors", n === i ? "bg-white" : "bg-white/40 hover:bg-white/70")}
              />
            ))}
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
            >
              <p className="max-w-md text-lg font-semibold leading-snug text-balance md:text-xl">{s.title}</p>
              <code className="mt-3 inline-block rounded-md bg-white/10 px-2 py-1 font-mono text-xs backdrop-blur md:text-sm">{s.cmd}</code>
              <p className="mt-4 text-sm font-semibold max-md:hidden">{s.caption}</p>
              <p className="text-sm text-white/70 max-md:hidden">{s.sub}</p>
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="flex shrink-0 gap-1">
          <button aria-label="Previous slide" className={arrow} onClick={() => go(-1)}>
            <ArrowLeft className="size-5" />
          </button>
          <button aria-label="Next slide" className={arrow} onClick={() => go(1)}>
            <ArrowRight className="size-5" />
          </button>
        </div>
      </div>
    </section>
  );
}

type ShellProps = {
  step: number | null;
  /** Identifies the content shown, so switching steps (or variants of one) cross-fades. */
  stepKey: string;
  reach: number;
  onSelect: (i: number) => void;
  onBack?: () => void;
  children: React.ReactNode;
};

/** Full-screen two-panel onboarding: the step's form on the left, the product carousel on the right. */
export function OnboardingShell({ step, stepKey, reach, onSelect, onBack, children }: ShellProps) {
  return (
    <div className="fixed inset-0 z-50 grid grid-cols-1 grid-rows-[11rem_minmax(0,1fr)] gap-2 overflow-hidden bg-background p-2 md:grid-cols-2 md:grid-rows-1">
      <div className="order-last flex min-h-0 min-w-0 flex-col px-4 pt-3 md:order-first md:px-10 md:pt-6">
        <div className="flex items-center justify-between gap-3">
          <Logo size={26} />
          <ThemeToggle />
        </div>
        {/* Scrolls only on very short screens; the scrollbar itself stays hidden. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {/* Top-aligned at a fixed offset so the progress bar never moves between steps. */}
          <div className="w-full max-w-[340px] self-center pb-6 pt-6 md:pt-[clamp(1.5rem,calc(36vh-11rem),9rem)]">
            {step !== null && (
              <div className="mb-8">
                <StepIndicator step={step} reach={reach} onSelect={onSelect} />
              </div>
            )}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={stepKey}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
              >
                {children}
              </motion.div>
            </AnimatePresence>
            <div className="mt-2 h-8">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="mx-auto flex cursor-pointer items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                >
                  <ChevronLeft className="size-4" /> Back
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      <Carousel />
    </div>
  );
}

/** Title + muted subtitle, centred like the reference. */
export function StepHeader({ title, subtitle }: { title: string; subtitle: React.ReactNode }) {
  return (
    <div className="mb-6 text-center">
      <h1 className="text-xl font-medium tracking-tight">{title}</h1>
      <p className="mt-1.5 text-sm text-muted-foreground text-pretty">{subtitle}</p>
    </div>
  );
}
