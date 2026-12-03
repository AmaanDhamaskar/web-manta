"use client";

import { Button as BaseButton } from "@base-ui/react/button";
import type { LucideIcon } from "lucide-react";
import { useId, type ComponentPropsWithRef } from "react";

import { cx, feedback, focusRing, iconSize, trimToLetters } from "./classes";
import { Tooltip } from "./Tooltip";
import { useLabelSwap } from "./use-label-swap";

export type ButtonVariant = "primary" | "quiet" | "danger";

export interface ButtonProps extends Omit<
  ComponentPropsWithRef<"button">,
  "children" | "disabled" | "className" | "style"
> {
  /** What the button does, in words: "Build my site", never "Submit" or "OK". */
  children: string;
  /** `primary` for the one main action in a view, `quiet` for the rest, `danger` for removing something. */
  variant?: ButtonVariant;
  /** A Lucide icon shown before the words. */
  icon?: LucideIcon;
  /** While true, the words change to `loadingLabel` in place and the button cannot be pressed again. */
  loading?: boolean;
  /** What the button says while it works: "Building your site". */
  loadingLabel?: string;
  /** Turns the button off without saying why. Prefer `disabledReason`. */
  disabled?: boolean;
  /**
   * Turns the button off and says why, on hover and on keyboard focus:
   * "Build your site first, then you can download it". The button stays
   * focusable so the reason can be reached by keyboard.
   */
  disabledReason?: string;
  className?: string;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: "bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-hover",
  quiet: "bg-fill text-fg-strong hover:bg-fill-hover active:bg-fill-press",
  danger: "bg-danger text-on-danger hover:bg-danger-hover active:bg-danger-hover",
};

const offClasses = "cursor-not-allowed bg-well text-fg-faint";

/** The words a loading button shows when it is given none. */
const defaultLoadingLabel = "Working on it";

/**
 * A button with words. Built on Base UI's Button.
 *
 * - **Loading:** the label crossfades to `loadingLabel` and the width eases to
 *   fit it; the button is marked busy and ignores presses until loading ends.
 *   There is no spinner. Under reduced motion the label only fades and the
 *   width changes at once.
 * - **Disabled with a reason:** `aria-disabled` rather than the `disabled`
 *   attribute, so it stays in the tab order; presses do nothing; the reason
 *   shows in a tooltip on hover and focus and is the button's description for
 *   screen readers.
 */
export function Button({
  children,
  variant = "quiet",
  icon: Icon,
  loading = false,
  loadingLabel = defaultLoadingLabel,
  disabled = false,
  disabledReason,
  className,
  "aria-describedby": describedBy,
  ...props
}: ButtonProps) {
  const reasonId = useId();
  const { frame, idle, busy } = useLabelSwap(loading, `${children}\n${loadingLabel}`);

  const hasReason = disabledReason !== undefined;
  const off = disabled || hasReason;

  const label = (role: "idle" | "busy") => {
    const shown = role === "busy" ? loading : !loading;
    return (
      <span
        ref={role === "busy" ? busy : idle}
        aria-hidden={shown ? undefined : true}
        className={cx(
          "block w-max transition-opacity duration-(--ui-duration-fade) ease-arrive",
          trimToLetters,
          shown ? "opacity-100" : "absolute top-0 left-0 opacity-0",
        )}
      >
        {role === "busy" ? loadingLabel : children}
      </span>
    );
  };

  const button = (
    <BaseButton
      {...props}
      // Off with a reason, or loading: aria-disabled and still focusable.
      // Off with no reason: the plain disabled attribute.
      disabled={off || loading}
      focusableWhenDisabled={hasReason || loading}
      aria-busy={loading ? true : undefined}
      aria-describedby={cx(describedBy, hasReason && reasonId) || undefined}
      data-variant={variant}
      data-loading={loading ? "" : undefined}
      className={cx(
        "relative inline-flex h-control flex-none items-center justify-center gap-2 rounded-md px-3",
        "text-body font-medium whitespace-nowrap select-none",
        feedback,
        // The press only on a button that can be pressed
        !off &&
          !loading &&
          "motion-safe:transition-[background-color,color,scale] motion-safe:active:scale-[0.98]",
        focusRing,
        Icon && "pl-2.5",
        off ? offClasses : variantClasses[variant],
        loading && "cursor-progress",
        className,
      )}
    >
      {Icon ? <Icon aria-hidden="true" focusable="false" className={iconSize} /> : null}
      <span
        ref={frame}
        className={cx(
          // Clipped sideways only, so the letters' descenders are never cut off
          "relative block overflow-x-clip",
          "transition-[width] duration-(--ui-duration-move) ease-travel motion-reduce:transition-none",
        )}
      >
        {label("idle")}
        {label("busy")}
      </span>
    </BaseButton>
  );

  if (!hasReason) return button;
  return (
    <>
      <Tooltip content={disabledReason}>{button}</Tooltip>
      {/* The button's description: hidden, and still read by screen readers through aria-describedby */}
      <span id={reasonId} hidden>
        {disabledReason}
      </span>
    </>
  );
}
