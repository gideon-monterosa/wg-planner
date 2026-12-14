import { useCallback, useSyncExternalStore } from "react";

/** Whether a CSS media query matches, live (false where matchMedia is missing). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (fn: () => void) => {
      const m = window.matchMedia?.(query);
      m?.addEventListener("change", fn);
      return () => m?.removeEventListener("change", fn);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(query).matches ?? false);
}
