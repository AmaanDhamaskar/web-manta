"use client";

import { Menu as BaseMenu } from "@base-ui/react/menu";
import type { LucideIcon } from "lucide-react";

import { cx, highlightedItem, iconSize } from "./classes";

/** One thing the menu can do. */
export interface MenuAction {
  /** What it does, in words: "Rename page", "Delete page". */
  label: string;
  /** A Lucide icon before the words. */
  icon?: LucideIcon;
  /** Runs when the item is chosen; the menu then closes. */
  onSelect?: () => void;
  /** `danger` for an item that removes something: its words are red until it is pointed at. */
  tone?: "default" | "danger";
  /**
   * Turns the item off and says why, under its words: "It’s already the first
   * page." It can still be reached by the arrow keys, and the reason is read
   * out as part of its name.
   */
  disabledReason?: string;
}

const toneClasses: Record<NonNullable<MenuAction["tone"]>, string> = {
  default: "text-fg-strong",
  danger: "text-danger-text",
};

/**
 * One item in a Menu (only inside one). The item the keyboard or the pointer
 * is on takes the accent fill and white words (`highlightedItem`); an item
 * that is off shows its reason under its words, and its name includes it.
 */
export function MenuItem({ action }: { action: MenuAction }) {
  const { label, icon: Icon, onSelect, tone = "default", disabledReason } = action;
  const off = disabledReason !== undefined;
  return (
    <BaseMenu.Item
      label={label}
      disabled={off}
      {...(onSelect === undefined ? {} : { onClick: () => onSelect() })}
      // Named by all its words: an off item's reason is visible, so it is part of the name
      // (WCAG 2.5.3) and read with it: "Move up, it’s already the first page".
      data-tone={tone}
      className={cx(
        "group flex min-h-row cursor-default items-start gap-2 rounded-sm px-2 py-1 text-body outline-hidden select-none",
        off ? "text-fg-faint" : toneClasses[tone],
        highlightedItem,
      )}
    >
      {Icon ? (
        <Icon
          aria-hidden="true"
          focusable="false"
          className={cx(
            iconSize,
            "mt-px",
            off ? "text-icon-faint" : tone === "danger" ? "text-danger-text" : "text-icon",
            "group-data-highlighted:text-on-accent",
          )}
        />
      ) : null}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span>{label}</span>
        {off ? (
          <span
            data-reason=""
            className="text-small text-fg-faint group-data-highlighted:text-on-accent"
          >
            {disabledReason}
          </span>
        ) : null}
      </span>
    </BaseMenu.Item>
  );
}
