"use client";

import { Button as BaseButton } from "@base-ui/react/button";
import type { LucideIcon } from "lucide-react";
import { useId, type ComponentPropsWithRef } from "react";

import { cx, feedback, focusRing, iconSize } from "./classes";
import { Tooltip } from "./Tooltip";

export interface IconButtonProps extends Omit<
  ComponentPropsWithRef<"button">,
  "children" | "disabled" | "className" | "style" | "aria-label" | "aria-labelledby"
> {
  /** What the button does, in words ("Undo"). Its accessible name and its tooltip. Required: an icon alone is not a label. */
  label: string;
  /** The Lucide icon shown, at the one icon size. */
  icon: LucideIcon;
  /**
   * Turns the button off and says why ("Nothing to undo yet"), in the tooltip
   * under the label. The button stays focusable so the reason can be reached
   * by keyboard. There is no way to turn an icon button off without a reason.
   */
  disabledReason?: string;
  className?: string;
}

/**
 * A button that shows only an icon. Built on Base UI's Button and Tooltip.
 * Its words are its accessible name and appear in a tooltip on hover and on
 * keyboard focus. Off with a reason, it uses `aria-disabled`, ignores
 * presses and adds the reason to the tooltip and to its description.
 */
export function IconButton({
  label,
  icon: Icon,
  disabledReason,
  className,
  "aria-describedby": describedBy,
  ...props
}: IconButtonProps) {
  const reasonId = useId();
  const hasReason = disabledReason !== undefined;

  return (
    <>
      <Tooltip
        content={
          hasReason ? (
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{label}</span>
              <span className="text-fg">{disabledReason}</span>
            </span>
          ) : (
            label
          )
        }
      >
        <BaseButton
          {...props}
          aria-label={label}
          aria-describedby={cx(describedBy, hasReason && reasonId) || undefined}
          disabled={hasReason}
          focusableWhenDisabled={hasReason}
          className={cx(
            "inline-flex size-control flex-none items-center justify-center rounded-md select-none",
            feedback,
            focusRing,
            // A surface visible at rest, like a quiet Button, so it reads as something to press
            hasReason
              ? "cursor-not-allowed bg-well text-icon-faint"
              : "bg-fill text-icon hover:bg-fill-hover hover:text-fg-strong active:bg-fill-press",
            className,
          )}
        >
          <Icon aria-hidden="true" focusable="false" className={iconSize} />
        </BaseButton>
      </Tooltip>
      {hasReason ? (
        <span id={reasonId} hidden>
          {disabledReason}
        </span>
      ) : null}
    </>
  );
}
