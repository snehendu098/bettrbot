import { useCallback, useSyncExternalStore } from "react";

const EVENT = "bettr:storage";
const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
};

/** A sticky boolean in localStorage (e.g. "skipped funding"). `key` null = not ready, reads false. */
export function useStoredFlag(key: string | null) {
  const value = useSyncExternalStore(
    subscribe,
    () => key !== null && localStorage.getItem(key) === "1",
    () => false,
  );
  const write = useCallback(
    (on: boolean) => {
      if (key === null) return;
      if (on) localStorage.setItem(key, "1");
      else localStorage.removeItem(key);
      window.dispatchEvent(new Event(EVENT));
    },
    [key],
  );
  const set = useCallback(() => write(true), [write]);
  const clear = useCallback(() => write(false), [write]);
  return [value, set, clear] as const;
}
