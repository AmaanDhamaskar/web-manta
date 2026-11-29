"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Whether a CSS media query matches now, kept up to date as the window
 * changes. The server, and the first render in the browser (hydration), see
 * `serverValue`, so the server HTML and the hydrated page agree; the real
 * value follows straight after. Where `matchMedia` does not exist (tests in
 * jsdom), it stays `serverValue`.
 */
export function useMediaQuery(query: string, serverValue: boolean): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return () => undefined;
      }
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  const read = useCallback(
    () =>
      typeof window === "undefined" || typeof window.matchMedia !== "function"
        ? serverValue
        : window.matchMedia(query).matches,
    [query, serverValue],
  );
  return useSyncExternalStore(subscribe, read, () => serverValue);
}
