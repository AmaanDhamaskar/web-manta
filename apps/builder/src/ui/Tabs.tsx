"use client";

import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import type { ReactNode } from "react";

import { cx, feedback, insetFocusRing, trimToLetters } from "./classes";

export interface TabItem<Value extends string> {
  value: Value;
  /** The tab's words: "Content", "Layout". */
  label: string;
  /** What the tab shows when chosen. */
  content: ReactNode;
}

export interface TabsProps<Value extends string> {
  /** What the tabs are for, for screen readers: "Section settings". */
  label: string;
  tabs: ReadonlyArray<TabItem<Value>>;
  value?: Value;
  defaultValue?: Value;
  onValueChange?: (value: Value) => void;
  className?: string;
}

/**
 * Views of one thing, one shown at a time. Built on Base UI's Tabs: Tab
 * reaches the chosen tab, the arrow keys move between tabs, Enter or Space
 * shows one. The line under the chosen tab travels to the new one; with
 * reduced motion it fades from one tab to the other.
 */
export function Tabs<Value extends string>({
  label,
  tabs,
  value,
  defaultValue,
  onValueChange,
  className,
}: TabsProps<Value>) {
  const first = tabs[0]?.value;
  return (
    <BaseTabs.Root
      {...(value === undefined ? {} : { value })}
      {...(defaultValue === undefined && first === undefined
        ? {}
        : { defaultValue: defaultValue ?? first })}
      {...(onValueChange === undefined
        ? {}
        : {
            onValueChange: (next: unknown) => {
              const chosen = tabs.find((tab) => tab.value === next)?.value;
              if (chosen !== undefined) onValueChange(chosen);
            },
          })}
      className={cx("flex min-w-0 flex-col", className)}
    >
      <BaseTabs.List
        aria-label={label}
        className="relative flex min-w-0 gap-1 overflow-x-auto border-b border-line"
      >
        {tabs.map((tab) => (
          <BaseTabs.Tab
            key={tab.value}
            value={tab.value}
            className={cx(
              "relative my-1 inline-flex h-row flex-none cursor-default items-center rounded-sm px-2",
              "text-body font-medium text-fg select-none hover:bg-fill-hover hover:text-fg-strong data-active:text-fg-strong",
              // Under reduced motion each tab draws its own line and the line fades between tabs.
              "after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-1 after:h-0.5 after:rounded-pill after:bg-accent after:opacity-0",
              "after:transition-opacity after:duration-(--ui-duration-fade) motion-reduce:data-active:after:opacity-100",
              feedback,
              // Inside the tab, so the scrolling list never clips it and it never reaches the line below
              insetFocusRing,
            )}
          >
            <span className={trimToLetters}>{tab.label}</span>
          </BaseTabs.Tab>
        ))}
        <BaseTabs.Indicator
          renderBeforeHydration
          className={cx(
            "absolute bottom-0 left-0 h-0.5 w-(--active-tab-width) translate-x-(--active-tab-left) rounded-pill bg-accent",
            "transition-[translate,width] duration-(--ui-duration-move) ease-travel motion-reduce:hidden",
          )}
        />
      </BaseTabs.List>
      {tabs.map((tab) => (
        <BaseTabs.Panel
          key={tab.value}
          value={tab.value}
          // The panel takes focus too. Its ring is drawn inside its box, so a
          // scrolling container (the details column) never clips it; the
          // padding keeps the ring off the words, which line up with the tabs'.
          className={cx("rounded-sm px-2 pt-3 pb-2 text-body text-fg", insetFocusRing)}
        >
          {tab.content}
        </BaseTabs.Panel>
      ))}
    </BaseTabs.Root>
  );
}
