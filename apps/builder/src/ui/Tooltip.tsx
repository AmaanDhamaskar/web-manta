"use client";

import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import type { ReactElement, ReactNode } from "react";

import { cx } from "./classes";

export interface TooltipProps {
  /** What the tooltip says. A hint for sighted people: never the only place something is said. */
  content: ReactNode;
  /**
   * The element the tooltip belongs to. It must be focusable (a button, a link)
   * and accept a ref and props, so the tooltip can open on hover and on focus.
   */
  children: ReactElement;
  /** Which side of the element the tooltip sits on. */
  side?: "top" | "bottom" | "left" | "right";
  /** How long the pointer rests before the tooltip opens, in milliseconds. Focus opens it at once. */
  delay?: number;
  className?: string;
}

/**
 * A short hint that appears beside an element when the pointer rests on it or
 * keyboard focus reaches it, and goes when either leaves or Escape is pressed.
 * Built on Base UI's Tooltip. It fades in place; with reduced motion it only fades.
 */
export function Tooltip({ content, children, side = "top", delay = 300, className }: TooltipProps) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} delay={delay} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner side={side} sideOffset={8} collisionPadding={8} className="z-50">
          <BaseTooltip.Popup
            className={cx(
              "max-w-64 origin-(--transform-origin) rounded-md bg-raised px-3 py-1.5 text-small text-fg-strong shadow-float",
              "transition-[opacity,scale] duration-(--ui-duration-fade) ease-arrive motion-reduce:transition-opacity",
              "data-starting-style:opacity-0 data-ending-style:opacity-0",
              "motion-safe:data-starting-style:scale-[0.97] motion-safe:data-ending-style:scale-[0.97]",
              className,
            )}
          >
            {content}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}
