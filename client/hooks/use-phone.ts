import { useSyncExternalStore } from "react";

// Phones get bottom drawers, wider screens right sheets.
const PHONE = "(max-width: 639px)";

export const usePhone = () =>
  useSyncExternalStore(
    (cb) => {
      const m = matchMedia(PHONE);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => matchMedia(PHONE).matches,
    () => false,
  );
