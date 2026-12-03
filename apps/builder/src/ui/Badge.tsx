import type { ComponentPropsWithRef } from "react";

import { cx, trimToLetters } from "./classes";

export type BadgeTone = "neutral" | "success" | "warning" | "danger";

export interface BadgeProps extends Omit<ComponentPropsWithRef<"span">, "children" | "className"> {
  /** A word or two that says the state: "Draft", "Ready", "Needs a look". The words carry the meaning, not the colour. */
  children: string;
  /** `neutral` for anything that is not a status; the other three only for status. */
  tone?: BadgeTone;
  className?: string;
}

const toneClasses: Record<BadgeTone, string> = {
  neutral: "bg-fill text-fg",
  success: "bg-success-soft text-success-text",
  warning: "bg-warning-soft text-warning-text",
  danger: "bg-danger-soft text-danger-text",
};

/** A small label for a state. Not interactive. */
export function Badge({ children, tone = "neutral", className, ...props }: BadgeProps) {
  return (
    <span
      {...props}
      data-tone={tone}
      className={cx(
        "inline-flex h-5 flex-none items-center rounded-pill px-2 text-small font-medium whitespace-nowrap",
        toneClasses[tone],
        className,
      )}
    >
      <span className={trimToLetters}>{children}</span>
    </span>
  );
}
