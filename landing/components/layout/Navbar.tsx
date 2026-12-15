"use client";

import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "motion/react";
import { ArrowUpRight, ChevronDown, Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { APP_URL } from "@/content/links";
import { NAV_MENUS, type NavItem, type NavMenu } from "@/content/nav";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import { Brand } from "../ui/Brand";
import s from "./Navbar.module.css";

const SPRING_BOUNCY = { type: "spring", stiffness: 350, damping: 20, mass: 0.7 } as const;
const SPRING_SNAPPY = { type: "spring", stiffness: 400, damping: 28 } as const;
const CLOSE_DELAY_MS = 200;
const VISUAL_FALLBACK: NavItem["colors"] = ["#333", "#555", "#777"];

const itemsOf = (menu: NavMenu) => menu.groups.flatMap((g) => g.items);

/** Colour blocks on the right of the card; venue items carry their logo in the middle. */
function PanelVisual({ colors, logo }: { colors: NavItem["colors"]; logo?: string }) {
  return (
    <motion.div
      className="relative h-full w-full overflow-hidden rounded-2xl"
      style={{ background: colors[0] }}
      initial={{ opacity: 0, scale: 0.88, rotate: -3 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      exit={{ opacity: 0, scale: 0.88, rotate: 3 }}
      transition={SPRING_BOUNCY}
    >
      <motion.div
        className="absolute rounded-full"
        style={{ width: "70%", height: "70%", background: colors[1], right: "-10%", bottom: "-10%" }}
        initial={{ scale: 0.5, opacity: 0, y: 30 }}
        animate={{ scale: 1, opacity: 0.7, y: 0 }}
        transition={{ ...SPRING_BOUNCY, delay: 0.04 }}
      />
      <motion.div
        className="absolute rounded-full"
        style={{ width: "45%", height: "45%", background: colors[2], right: "5%", bottom: "5%" }}
        initial={{ scale: 0.3, opacity: 0, y: 20 }}
        animate={{ scale: 1, opacity: 0.6, y: 0 }}
        transition={{ ...SPRING_BOUNCY, delay: 0.08 }}
      />
      <motion.div
        className="absolute top-0 h-full"
        style={{ width: "40%", left: "30%", background: `linear-gradient(180deg, ${colors[1]}88, ${colors[2]}44)` }}
        initial={{ opacity: 0, x: -30, scaleY: 0.8 }}
        animate={{ opacity: 0.5, x: 0, scaleY: 1 }}
        transition={{ ...SPRING_SNAPPY, delay: 0.06 }}
      />
      {logo && (
        <motion.img
          src={logo}
          alt=""
          className="absolute left-1/2 top-1/2 size-16 -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-black shadow-[0_10px_30px_rgba(0,0,0,0.35)]"
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ ...SPRING_BOUNCY, delay: 0.1 }}
        />
      )}
    </motion.div>
  );
}

function MenuLink({ item, scope, isActive, onActivate }: { item: NavItem; scope: string; isActive: boolean; onActivate: () => void }) {
  return (
    <a
      href={item.href}
      {...external}
      className="group relative flex items-center justify-between rounded-xl px-4 py-3 outline-none"
      onMouseEnter={onActivate}
      onFocus={onActivate}
    >
      {isActive && (
        <motion.div layoutId={`nav-highlight-${scope}`} className="absolute inset-0 rounded-xl bg-white/[0.06]" transition={SPRING_SNAPPY} />
      )}
      <div className="relative z-10 min-w-0">
        <span className="text-sm font-semibold text-white">{item.name}</span>
        <p className="mt-0.5 text-xs text-neutral-500">{item.desc}</p>
      </div>
      <ArrowUpRight className="relative z-10 ml-3 size-3.5 shrink-0 text-neutral-600" aria-hidden />
    </a>
  );
}

function Dropdown({ menu, activeIdx, setActiveIdx }: { menu: NavMenu; activeIdx: number; setActiveIdx: (i: number) => void }) {
  const items = itemsOf(menu);
  const active = items[activeIdx] ?? items[0];
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ type: "spring", stiffness: 500, damping: 35 }}
      className="flex w-[540px] overflow-hidden rounded-2xl border border-white/10 bg-[#1a1a1a] shadow-[0_20px_60px_-10px_rgba(0,0,0,0.6)]"
    >
      <LayoutGroup id={menu.label}>
        <div className="min-w-0 flex-1 px-2 py-4">
          {menu.groups.map((group, gi) => (
            <div key={group.title ?? gi}>
              {gi > 0 && <div className="mx-3 my-2 h-px bg-white/5" />}
              {group.title && (
                <p className="mb-1 mt-1 px-4 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">{group.title}</p>
              )}
              {group.items.map((item) => {
                const idx = items.indexOf(item);
                return <MenuLink key={item.name} item={item} scope={menu.label} isActive={activeIdx === idx} onActivate={() => setActiveIdx(idx)} />;
              })}
            </div>
          ))}
        </div>
      </LayoutGroup>
      <div className="w-[200px] shrink-0 p-3">
        <AnimatePresence mode="wait">
          <PanelVisual key={`${menu.label}-${activeIdx}`} colors={active?.colors ?? VISUAL_FALLBACK} logo={active?.logo} />
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

function MobileMenu() {
  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.2 }}
      className={s.mobile}
    >
      <div className="space-y-5 p-5">
        {NAV_MENUS.map((menu) => (
          <div key={menu.label}>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">{menu.label}</p>
            {itemsOf(menu).map((item) => (
              <a key={item.name} href={item.href} {...external} className="block py-1.5 text-sm text-neutral-300">
                {item.name}
              </a>
            ))}
          </div>
        ))}
      </div>
    </motion.div>
  );
}

export function Navbar() {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const navRef = useRef<HTMLDivElement>(null);
  const menu = NAV_MENUS.find((m) => m.label === openMenu);

  const cancelClose = () => clearTimeout(closeTimer.current);
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpenMenu(null), CLOSE_DELAY_MS);
  };
  const open = (label: string) => {
    cancelClose();
    if (label !== openMenu) setActiveIdx(0);
    setOpenMenu(label);
  };

  // Escape and clicks outside close the open menu
  useEffect(() => {
    if (!openMenu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenMenu(null);
    const onDown = (e: PointerEvent) => !navRef.current?.contains(e.target as Node) && setOpenMenu(null);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [openMenu]);

  return (
    <MotionConfig reducedMotion="user">
      <header className={s.nav} id="top">
        {/* a full reload on purpose: <Link> to the page you're on does nothing visible */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className={s.home} href="/" aria-label="bettr home">
          <Brand />
        </a>

        <nav ref={navRef} className={s.links} aria-label="Main" onMouseLeave={scheduleClose} onMouseEnter={cancelClose}>
          <div className="flex items-center gap-0.5">
            {NAV_MENUS.map(({ label }) => {
              const isOpen = openMenu === label;
              return (
                <button
                  key={label}
                  type="button"
                  aria-expanded={isOpen}
                  aria-haspopup="true"
                  onMouseEnter={() => open(label)}
                  onClick={() => open(label)}
                  className={`relative flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-medium transition-colors duration-150 ${isOpen ? "text-white" : "text-neutral-400 hover:text-white"}`}
                >
                  {isOpen && <motion.span layoutId="nav-tab-pill" className="absolute inset-0 rounded-full bg-white/10" transition={SPRING_SNAPPY} />}
                  <span className="relative z-10">{label}</span>
                  <ChevronDown className={`relative z-10 size-3.5 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} aria-hidden />
                </button>
              );
            })}
          </div>
          <AnimatePresence>
            {menu && (
              <div className="absolute left-1/2 top-full z-50 -translate-x-1/2 pt-3">
                <AnimatePresence mode="wait">
                  <Dropdown key={menu.label} menu={menu} activeIdx={activeIdx} setActiveIdx={setActiveIdx} />
                </AnimatePresence>
              </div>
            )}
          </AnimatePresence>
        </nav>

        <div className={s.right}>
          <a className={shared.pillLight} href={APP_URL} {...external}>Open the app</a>
          <button
            type="button"
            className={s.menuToggle}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>

        <AnimatePresence>{mobileOpen && <MobileMenu />}</AnimatePresence>
      </header>
    </MotionConfig>
  );
}
