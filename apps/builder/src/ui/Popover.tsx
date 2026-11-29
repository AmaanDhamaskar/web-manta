"use client";

import { Popover as BasePopover } from "@base-ui/react/popover";
import type { ReactElement, ReactNode } from "react";

import { cx, popupMotion } from "./classes";

export interface PopoverProps {
  /** The control that opens the popover: a Button or an IconButton. Focus returns to it when it closes. */
  trigger: ReactElement;
  /** What the popover is for, shown at its top: "Link". It names the popover for screen readers. */
  title: string;
  /** One sentence under the title, read out with it. */
  description?: string;
  /** A little content and a control or two. */
  children: ReactNode;
  /** Which side of the trigger the popover opens on. */
  side?: "top" | "bottom" | "left" | "right";
  /** How the popover lines up with the trigger along that side. */
  align?: "start" | "center" | "end";
  /** Whether the popover is open, when the caller holds that state (to close it from a button inside). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * A small surface anchored to a control, for a little content and a control
 * or two (a link's address, a short explanation). Built on Base UI's
 * Popover: the trigger opens it on press, focus moves to its first control,
 * and Escape or a press outside closes it and returns focus to the trigger.
 * The page stays usable while it is open. It fades in place, with a small
 * scale only when motion is allowed.
 */
export function Popover({
  trigger,
  title,
  description,
  children,
  side = "bottom",
  align = "center",
  open,
  onOpenChange,
}: PopoverProps) {
  return (
    <BasePopover.Root
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange === undefined
        ? {}
        : { onOpenChange: (next: boolean) => onOpenChange(next) })}
    >
      <BasePopover.Trigger render={trigger} />
      <BasePopover.Portal>
        <BasePopover.Positioner
          side={side}
          align={align}
          sideOffset={8}
          collisionPadding={8}
          className="z-50"
        >
          <BasePopover.Popup
            className={cx(
              "flex w-72 max-w-(--available-width) origin-(--transform-origin) flex-col gap-3 rounded-lg bg-raised p-3 text-body text-fg shadow-float outline-hidden",
              popupMotion,
            )}
          >
            <div className="flex flex-col gap-1">
              <BasePopover.Title className="text-body font-semibold text-fg-strong">
                {title}
              </BasePopover.Title>
              {description ? (
                <BasePopover.Description className="text-small text-fg">
                  {description}
                </BasePopover.Description>
              ) : null}
            </div>
            {children}
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}
