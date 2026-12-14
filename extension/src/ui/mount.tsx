import { createRoot } from "react-dom/client";
import type { ReactNode } from "react";

import { useXTheme } from "../theme";
import type { XTheme } from "../types";
import { cn } from "./cn";

declare const __CSS__: string;

// @property is ignored inside shadow roots, so Tailwind's registered vars (shadows, rings,
// transforms) go on the page once; everything else lives in one sheet shared by all our roots.
const PROPERTY = /@property[^{]+\{[^}]*\}/g;
let sheet: CSSStyleSheet | null = null;
function styles() {
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(__CSS__.replace(PROPERTY, ""));
    const props = __CSS__.match(PROPERTY)?.join("") ?? "";
    if (props) {
      const global = new CSSStyleSheet();
      global.replaceSync(props);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, global];
    }
  }
  return sheet;
}

export function ThemeRoot({ theme, className, children }: { theme: XTheme; className?: string; children: ReactNode }) {
  return (
    <div className={cn("bettr", theme !== "light" && "dark", className)} data-x-theme={theme}>
      {children}
    </div>
  );
}

function Live({ children }: { children: ReactNode }) {
  return <ThemeRoot theme={useXTheme()}>{children}</ThemeRoot>;
}

/** Render React into a closed shadow root on `host`: X's CSS can't reach in, ours can't leak out. */
export function mount(host: HTMLElement, node: ReactNode) {
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.adoptedStyleSheets = [styles()];
  const el = document.createElement("div");
  shadow.append(el);
  const root = createRoot(el);
  root.render(<Live>{node}</Live>);
  return root;
}
