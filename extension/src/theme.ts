import { useSyncExternalStore } from "react";

import type { XTheme } from "./types";

/** X paints body with its display mode: white = light, #15202B = dim, black = lights out. */
function read(): XTheme {
  const bg = getComputedStyle(document.body).backgroundColor.replace(/\s/g, "");
  if (bg === "rgb(21,32,43)") return "dim";
  if (bg === "rgb(0,0,0)") return "dark";
  return "light";
}

let theme: XTheme = "light";
const listeners = new Set<() => void>();

function update() {
  const next = read();
  if (next === theme) return;
  theme = next;
  listeners.forEach((l) => l());
  chrome.storage.local.set({ theme }).catch(() => {}); // popup reuses the last X theme
}

/** Start following X's display setting live. Call once from the content script. */
export function watchTheme() {
  theme = read();
  chrome.storage.local.set({ theme }).catch(() => {});
  const observer = new MutationObserver(update);
  observer.observe(document.body, { attributes: true, attributeFilter: ["style", "class"] });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] });
}

export const useXTheme = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => theme,
  );
