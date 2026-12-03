"use client";

import { Menu as BaseMenu } from "@base-ui/react/menu";
import type { ReactElement } from "react";

import { cx, popupMotion } from "./classes";
import { MenuItem, type MenuAction } from "./MenuItem";

export type { MenuAction } from "./MenuItem";

/** An item, a line between items, or a labelled group of items. */
export type MenuEntry =
  | ({ type?: "action" } & MenuAction)
  | { type: "separator" }
  | { type: "group"; label: string; items: ReadonlyArray<MenuAction> };

export interface MenuProps {
  /** The control that opens the menu: a Button or an IconButton. Focus returns to it when the menu closes. */
  trigger: ReactElement;
  entries: ReadonlyArray<MenuEntry>;
  /** Which side of the trigger the menu opens on. */
  side?: "top" | "bottom" | "left" | "right";
  /** How the menu lines up with the trigger along that side. */
  align?: "start" | "center" | "end";
}

/**
 * A short list of things to do, opened from a button. Built on Base UI's
 * Menu: Enter, Space or the arrow keys open it from its trigger; the arrows
 * and typing move through the items; Enter chooses; Escape or a press outside
 * closes it and focus returns to the trigger. The item the keyboard or the
 * pointer is on is filled with the accent (`highlightedItem`). The menu fades
 * in place, with a small scale only when motion is allowed.
 */
export function Menu({ trigger, entries, side = "bottom", align = "start" }: MenuProps) {
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger render={trigger} />
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          side={side}
          align={align}
          sideOffset={4}
          collisionPadding={8}
          className="z-50 outline-hidden"
        >
          <BaseMenu.Popup
            className={cx(
              "flex max-h-(--available-height) max-w-(--available-width) min-w-48 origin-(--transform-origin) flex-col overflow-y-auto rounded-lg bg-raised p-1 shadow-float outline-hidden",
              popupMotion,
            )}
          >
            {entries.map((entry, index) => {
              if (entry.type === "separator") {
                return (
                  <BaseMenu.Separator
                    key={`separator-${index}`}
                    className="mx-2 my-1 h-px bg-line"
                  />
                );
              }
              if (entry.type === "group") {
                return (
                  <BaseMenu.Group key={`group-${entry.label}`} className="flex flex-col">
                    <BaseMenu.GroupLabel className="px-2 pt-1.5 pb-1 text-small font-medium text-fg-faint select-none">
                      {entry.label}
                    </BaseMenu.GroupLabel>
                    {entry.items.map((item) => (
                      <MenuItem key={item.label} action={item} />
                    ))}
                  </BaseMenu.Group>
                );
              }
              return <MenuItem key={entry.label} action={entry} />;
            })}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}
