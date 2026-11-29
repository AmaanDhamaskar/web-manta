"use client";

import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";

import { cx, feedback, focusRing, iconSize, trimToLetters } from "./classes";
import { useSelectionThumb } from "./use-selection-thumb";

export interface SegmentedOption<Value extends string> {
  value: Value;
  /** The option's words: "Desktop", "Mobile". */
  label: string;
  icon?: LucideIcon;
}

export interface SegmentedProps<Value extends string> {
  /** What the choice is about, for screen readers: "Preview size". */
  label: string;
  options: ReadonlyArray<SegmentedOption<Value>>;
  value?: Value;
  defaultValue?: Value;
  onValueChange?: (value: Value) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * How the chosen option is marked: a raised thumb with an edge in
 * `--ui-line-strong`, which measures 3.53:1 against the well track (WCAG
 * 1.4.11 asks 3:1 for a state). The same mark when the control is off and
 * under reduced motion, so the choice always shows.
 */
export const chosenMark = "bg-raised shadow-thumb inset-ring inset-ring-line-strong";

/** The same mark, drawn by the chosen option itself (before the thumb is placed, and under reduced motion). */
const chosenOption =
  "data-checked:bg-raised data-checked:shadow-thumb data-checked:inset-ring data-checked:inset-ring-line-strong";

/**
 * One choice from a few, side by side. Built on Base UI's RadioGroup: Tab
 * reaches the chosen option, the arrow keys move the choice. The thumb under
 * the chosen option travels to the new one; with reduced motion the thumb
 * stays put and the choice fades from one option to the other.
 */
export function Segmented<Value extends string>({
  label,
  options,
  value,
  defaultValue,
  onValueChange,
  disabled = false,
  className,
}: SegmentedProps<Value>) {
  const [ownValue, setOwnValue] = useState<Value | undefined>(defaultValue ?? options[0]?.value);
  const current = value ?? ownValue;
  const root = useSelectionThumb<HTMLDivElement>("[data-checked]", current);

  return (
    <RadioGroup
      ref={root}
      aria-label={label}
      value={current}
      disabled={disabled}
      onValueChange={(next) => {
        const chosen = options.find((option) => option.value === next)?.value;
        if (chosen === undefined) return;
        setOwnValue(chosen);
        onValueChange?.(chosen);
      }}
      className={cx(
        "group relative inline-flex w-fit flex-none items-center gap-0.5 rounded-md bg-well p-0.5",
        "data-disabled:cursor-not-allowed",
        className,
      )}
    >
      {/* The travelling thumb. Hidden under reduced motion, where each option marks itself. */}
      <span
        aria-hidden="true"
        data-thumb-part=""
        className={cx(
          "pointer-events-none absolute top-0.5 bottom-0.5 left-0 w-(--thumb-w) translate-x-(--thumb-x) rounded-sm",
          chosenMark,
          "opacity-0 group-data-[thumb=ready]:opacity-100",
          "transition-[translate,width] duration-(--ui-duration-move) ease-travel",
          "motion-reduce:hidden",
        )}
      />
      {options.map((option) => {
        const Icon = option.icon;
        return (
          <Radio.Root
            key={option.value}
            value={option.value}
            className={cx(
              "relative inline-flex h-row cursor-default items-center gap-1.5 rounded-sm px-3 whitespace-nowrap",
              "text-body font-medium text-fg select-none hover:text-fg-strong data-checked:text-fg-strong",
              "data-disabled:cursor-not-allowed data-disabled:text-fg-faint",
              // The chosen option marks itself until the thumb is placed, and always under reduced motion.
              chosenOption,
              "motion-safe:group-data-[thumb=ready]:data-checked:bg-transparent motion-safe:group-data-[thumb=ready]:data-checked:shadow-none motion-safe:group-data-[thumb=ready]:data-checked:inset-ring-0",
              Icon && "pl-2.5",
              feedback,
              focusRing,
            )}
          >
            {Icon ? <Icon aria-hidden="true" focusable="false" className={iconSize} /> : null}
            <span className={trimToLetters}>{option.label}</span>
          </Radio.Root>
        );
      })}
    </RadioGroup>
  );
}
