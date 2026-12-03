"use client";

import { Collapsible } from "@base-ui/react/collapsible";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { cx, feedback, iconSize, insetFocusRing, trimToLetters } from "./classes";

export interface PanelProps {
  /** What the panel holds, in the owner's words: "Chat", "Welcome banner", "Layout". */
  title: string;
  children: ReactNode;
  /** The title's level in the page outline: 2 for a column, 3 for a group inside one. */
  headingLevel?: 2 | 3 | 4;
  /** A control or two beside the title, such as an IconButton. Kept outside the fold control. */
  actions?: ReactNode;
  /** Lets the person fold the body away under the title. */
  collapsible?: boolean;
  /** Whether a collapsible panel starts open. */
  defaultOpen?: boolean;
  /** Whether a collapsible panel is open, when the caller holds that state. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

/** The heading row: words 12px from the panel's edge (guidelines section 4). */
const headingRow = "flex min-h-10 items-center justify-between gap-2";

/** The body: the same 12px inset as the title. */
const bodyClasses = "flex flex-col gap-3 px-3 pb-3 text-body text-fg";

/**
 * A titled surface for a column or a group inside one: the chat, the
 * details of what is selected, a group of settings. A plain element on the
 * tokens, drawn on whatever surface holds it; it adds no fill or edge of its
 * own, so a column of panels stays one quiet surface.
 *
 * With `collapsible`, the title becomes a button that folds the body away
 * (Base UI's Collapsible): Enter or Space toggles it, and the button says
 * whether the body is open. The body eases its height open and shut, and the
 * chevron turns; with reduced motion both change at once. The body stays
 * mounted while folded (hidden), so the button always points at it.
 */
export function Panel({
  title,
  children,
  headingLevel = 3,
  actions,
  collapsible = false,
  defaultOpen = true,
  open,
  onOpenChange,
  className,
}: PanelProps) {
  const Heading = `h${headingLevel}` as const;
  const titleClasses = cx("text-body font-semibold text-fg-strong", trimToLetters);

  if (!collapsible) {
    return (
      <section className={cx("flex min-w-0 flex-col", className)} data-panel="">
        <div className={cx(headingRow, "px-3")}>
          <Heading className={titleClasses}>{title}</Heading>
          {actions ? <div className="flex flex-none items-center gap-1">{actions}</div> : null}
        </div>
        <div className={bodyClasses}>{children}</div>
      </section>
    );
  }

  return (
    <Collapsible.Root
      {...(open === undefined ? { defaultOpen } : { open })}
      {...(onOpenChange === undefined
        ? {}
        : { onOpenChange: (next: boolean) => onOpenChange(next) })}
      render={<section />}
      className={cx("flex min-w-0 flex-col", className)}
      data-panel=""
    >
      {/* The fold control's fill is inset 4px from the panel's edge, so its words keep the 12px inset */}
      <div className={cx(headingRow, "pr-3 pl-1")}>
        <Heading className="flex min-w-0 flex-1">
          <Collapsible.Trigger
            className={cx(
              "group flex min-h-8 w-full min-w-0 cursor-default items-center gap-1.5 rounded-md px-2 text-left select-none",
              "hover:bg-fill-hover",
              titleClasses,
              feedback,
              // Inside the trigger's box, so a scrolling column never clips it
              insetFocusRing,
            )}
          >
            <ChevronRight
              aria-hidden="true"
              focusable="false"
              className={cx(
                iconSize,
                "-ml-0.5 text-icon",
                "transition-[rotate] duration-(--ui-duration-feedback) ease-arrive motion-reduce:transition-none",
                "group-data-panel-open:rotate-90",
              )}
            />
            <span className="min-w-0 truncate">{title}</span>
          </Collapsible.Trigger>
        </Heading>
        {actions ? <div className="flex flex-none items-center gap-1">{actions}</div> : null}
      </div>
      <Collapsible.Panel
        keepMounted
        className={cx(
          "h-(--collapsible-panel-height) overflow-hidden",
          "motion-safe:transition-[height] motion-safe:duration-(--ui-duration-move) motion-safe:ease-travel",
          "data-starting-style:h-0 data-ending-style:h-0",
        )}
      >
        {/* The folding body clips (for its height to ease), so its content keeps
            4px clear at the top, the ring's reach; the sides and bottom already
            keep 12px. A control's focus ring is never cut off. */}
        <div className={cx(bodyClasses, "pt-1")}>{children}</div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
