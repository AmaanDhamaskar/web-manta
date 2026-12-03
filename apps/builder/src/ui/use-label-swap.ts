"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

export interface LabelSwap {
  /** The element around both labels; its width eases between theirs. */
  frame: RefObject<HTMLSpanElement | null>;
  /** The label shown at rest. */
  idle: RefObject<HTMLSpanElement | null>;
  /** The label shown while busy. */
  busy: RefObject<HTMLSpanElement | null>;
}

/** Whether the element's CSS turns transitions off (reduced motion) or has none. */
function transitionsOff(element: HTMLElement): boolean {
  const style = getComputedStyle(element);
  if (style.transitionProperty === "none") return true;
  return style.transitionDuration.split(",").every((duration) => parseFloat(duration) === 0);
}

/**
 * For a control whose words change in place (a button that says "Building
 * your site" while it works): when the shown label changes, the frame around
 * both labels eases from the old label's width to the new one's, through the
 * frame's CSS `transition: width`.
 *
 * The frame has no fixed width at rest: it takes its label's width, so text
 * zoom or a font change never clips the words. A width is written to the
 * element only for the length of the transition (never to React state) and
 * removed when the transition ends or is cancelled. Under reduced motion the
 * frame's CSS turns the transition off, and the width changes at once with no
 * width written at all.
 *
 * @param showBusy Whether the busy label is the one shown.
 * @param change Anything that changes when either label's words do.
 */
export function useLabelSwap(showBusy: boolean, change: unknown): LabelSwap {
  const frame = useRef<HTMLSpanElement>(null);
  const idle = useRef<HTMLSpanElement>(null);
  const busy = useRef<HTMLSpanElement>(null);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    const frameElement = frame.current;
    const shown = (showBusy ? busy : idle).current;
    const hidden = (showBusy ? idle : busy).current;
    const firstRun = !mounted.current;
    mounted.current = true;
    if (!frameElement || !shown || !hidden || firstRun) return undefined;

    // Mid-transition, start from where the frame is now; otherwise from the old label.
    const from =
      frameElement.style.width === ""
        ? hidden.offsetWidth
        : frameElement.getBoundingClientRect().width;
    const to = shown.offsetWidth;
    if (to === 0 || from === to || transitionsOff(frameElement)) {
      frameElement.style.removeProperty("width");
      return undefined;
    }

    frameElement.style.width = `${from}px`;
    void frameElement.offsetWidth;
    frameElement.style.width = `${to}px`;

    const release = (event: TransitionEvent) => {
      if (event.target !== frameElement || event.propertyName !== "width") return;
      frameElement.style.removeProperty("width");
    };
    frameElement.addEventListener("transitionend", release);
    frameElement.addEventListener("transitioncancel", release);
    return () => {
      frameElement.removeEventListener("transitionend", release);
      frameElement.removeEventListener("transitioncancel", release);
    };
  }, [showBusy, change]);

  return { frame, idle, busy };
}
