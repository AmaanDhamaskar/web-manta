"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Keeps a selection thumb on the selected option, so the thumb can travel
 * between options instead of blinking from one to the next.
 *
 * It returns a ref for the options' container (`root`). It finds the option
 * inside `root` that matches `selectedSelector`, writes
 * its offset and width to `--thumb-x` and `--thumb-w` on `root`, and sets
 * `data-thumb="ready"` on `root` once a position is known. The component's
 * CSS moves a thumb with those variables, and until `data-thumb` is set (the
 * server render, first paint) it marks the selected option itself instead.
 * Values are written to the element, never to React state.
 *
 * The first position is placed without a transition, so nothing slides in on load.
 *
 * @param selection Anything that changes when the selection does.
 */
export function useSelectionThumb<Root extends HTMLElement>(
  selectedSelector: string,
  selection: unknown,
): RefObject<Root | null> {
  const root = useRef<Root>(null);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return undefined;

    const place = () => {
      const selected = element.querySelector<HTMLElement>(selectedSelector);
      if (!selected || selected.offsetWidth === 0) {
        element.removeAttribute("data-thumb");
        return;
      }
      const first = element.dataset.thumb !== "ready";
      const thumbs = Array.from(element.querySelectorAll<HTMLElement>("[data-thumb-part]"));
      if (first) for (const thumb of thumbs) thumb.style.transition = "none";
      element.style.setProperty("--thumb-x", `${selected.offsetLeft}px`);
      element.style.setProperty("--thumb-w", `${selected.offsetWidth}px`);
      element.dataset.thumb = "ready";
      if (first) {
        void element.offsetWidth;
        for (const thumb of thumbs) thumb.style.removeProperty("transition");
      }
    };

    place();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
  }, [selectedSelector, selection]);

  return root;
}
