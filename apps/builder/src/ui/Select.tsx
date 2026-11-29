"use client";

import { Select as BaseSelect } from "@base-ui/react/select";
import { Check, ChevronsUpDown } from "lucide-react";
import { useId } from "react";

import { boxFocusRing, cx, feedback, highlightedItem, iconSize } from "./classes";

export interface SelectOption {
  value: string;
  /** What the person sees: "Home", "About us". */
  label: string;
}

export interface SelectProps {
  /** The visible label, tied to the select: "Page". */
  label: string;
  options: ReadonlyArray<SelectOption>;
  /** Shown while nothing is chosen: "Choose a page". */
  placeholder?: string;
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string | null) => void;
  disabled?: boolean;
  /** The name the value is sent under in a form. */
  name?: string;
  className?: string;
}

/**
 * One choice from a list that opens under the box. Built on Base UI's Select,
 * which provides the keyboard operation: Enter, Space or the arrow keys open
 * it; the arrows and typing move through it; Enter chooses; Escape closes.
 * The list fades in place; with reduced motion it only fades.
 */
export function Select({
  label,
  options,
  placeholder,
  value,
  defaultValue,
  onValueChange,
  disabled = false,
  name,
  className,
}: SelectProps) {
  // The trigger names itself from the label in the server-rendered HTML too:
  // Base UI ties them only after hydration. Select.Label takes its id from the
  // Select's id (`${id}-label`), so giving the Select an id from useId lets the
  // trigger point at it from the first render; after hydration Base UI points
  // at the same id and the name is unchanged (pinned in Select.test.tsx).
  const id = useId();
  return (
    <BaseSelect.Root
      id={id}
      items={options}
      disabled={disabled}
      {...(name === undefined ? {} : { name })}
      {...(value === undefined ? {} : { value })}
      {...(defaultValue === undefined ? {} : { defaultValue })}
      {...(onValueChange === undefined
        ? {}
        : { onValueChange: (next: string | null) => onValueChange(next) })}
    >
      <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
        <BaseSelect.Label
          className={cx(
            "w-fit cursor-default text-body font-medium",
            // Faint when off, as an off Field's label is
            disabled ? "text-fg-faint" : "text-fg-strong",
          )}
        >
          {label}
        </BaseSelect.Label>
        <BaseSelect.Trigger
          aria-labelledby={`${id}-label`}
          className={cx(
            "flex h-control w-full min-w-0 items-center justify-between gap-2 rounded-md border border-line-strong bg-surface pr-2.5 pl-3",
            // The lightest fill under the pointer and while open, so the placeholder keeps 4.5:1 (4.73:1)
            "text-left text-body text-fg-strong select-none hover:bg-fill data-popup-open:bg-fill",
            "data-disabled:cursor-not-allowed data-disabled:border-line data-disabled:bg-well data-disabled:text-fg-faint",
            feedback,
            boxFocusRing,
          )}
        >
          <BaseSelect.Value
            className="min-w-0 truncate data-placeholder:text-fg-faint"
            {...(placeholder === undefined ? {} : { placeholder })}
          />
          <BaseSelect.Icon className="flex text-icon">
            <ChevronsUpDown aria-hidden="true" focusable="false" className={iconSize} />
          </BaseSelect.Icon>
        </BaseSelect.Trigger>
      </div>
      <BaseSelect.Portal>
        <BaseSelect.Positioner
          alignItemWithTrigger={false}
          sideOffset={4}
          collisionPadding={8}
          className="z-50 outline-hidden select-none"
        >
          <BaseSelect.Popup
            className={cx(
              "min-w-(--anchor-width) origin-(--transform-origin) rounded-lg bg-raised p-1 shadow-float outline-hidden",
              "transition-[opacity,scale] duration-(--ui-duration-fade) ease-arrive motion-reduce:transition-opacity",
              "data-starting-style:opacity-0 data-ending-style:opacity-0",
              "motion-safe:data-starting-style:scale-[0.98] motion-safe:data-ending-style:scale-[0.98]",
            )}
          >
            <BaseSelect.List className="max-h-(--available-height) overflow-y-auto">
              {options.map((option) => (
                <BaseSelect.Item
                  key={option.value}
                  value={option.value}
                  className={cx(
                    "flex h-row cursor-default items-center justify-between gap-3 rounded-sm px-2",
                    "text-body text-fg-strong outline-hidden select-none",
                    highlightedItem,
                  )}
                >
                  <BaseSelect.ItemText>{option.label}</BaseSelect.ItemText>
                  <BaseSelect.ItemIndicator className="flex text-current">
                    <Check aria-hidden="true" focusable="false" className={iconSize} />
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
