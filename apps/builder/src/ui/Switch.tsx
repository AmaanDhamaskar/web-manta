"use client";

import { Field as BaseField } from "@base-ui/react/field";
import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { useId } from "react";

import { cx, feedback, focusRing } from "./classes";

export interface SwitchProps {
  /** What the switch turns on, in words: "Show opening hours". Clicking the words flips it too. */
  label: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  /** The name the value is sent under in a form. */
  name?: string;
  className?: string;
}

/**
 * An on/off setting with its words beside it. Built on Base UI's Switch and
 * Field, which tie the words to the switch. Space flips it. The knob slides;
 * with reduced motion it moves at once and only the colour fades.
 */
export function Switch({
  label,
  checked,
  defaultChecked,
  onCheckedChange,
  disabled = false,
  name,
  className,
}: SwitchProps) {
  // The switch names itself from its label in the server-rendered HTML too:
  // Base UI ties them only after hydration, so the id and aria-labelledby are
  // given here. Field.Label keeps an id it is given, so after hydration Base
  // UI points at the same id and the name is unchanged.
  const labelId = useId();
  return (
    <BaseField.Root disabled={disabled} className={cx("flex", className)}>
      <BaseField.Label
        id={labelId}
        className="inline-flex w-fit cursor-default items-center gap-2 text-body text-fg-strong data-disabled:cursor-not-allowed data-disabled:text-fg-faint"
      >
        <BaseSwitch.Root
          aria-labelledby={labelId}
          {...(checked === undefined ? {} : { checked })}
          {...(defaultChecked === undefined ? {} : { defaultChecked })}
          {...(onCheckedChange === undefined
            ? {}
            : { onCheckedChange: (next: boolean) => onCheckedChange(next) })}
          {...(name === undefined ? {} : { name })}
          className={cx(
            "inline-flex h-5 w-8 flex-none items-center rounded-pill bg-line-strong p-0.5",
            "data-checked:bg-accent data-disabled:bg-well",
            feedback,
            focusRing,
          )}
        >
          <BaseSwitch.Thumb
            className={cx(
              "size-4 rounded-pill bg-surface shadow-thumb",
              "transition-[translate] duration-(--ui-duration-feedback) ease-travel motion-reduce:transition-none",
              "data-checked:translate-x-3",
            )}
          />
        </BaseSwitch.Root>
        {label}
      </BaseField.Label>
    </BaseField.Root>
  );
}
