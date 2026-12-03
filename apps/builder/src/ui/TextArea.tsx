"use client";

import { Field as BaseField } from "@base-ui/react/field";
import type { ComponentPropsWithRef } from "react";

import { boxFocusRing, cx, feedback } from "./classes";
import { fieldBoxClasses, FieldFrame } from "./FieldFrame";

export interface TextAreaProps extends Omit<
  ComponentPropsWithRef<"textarea">,
  "className" | "style" | "children"
> {
  /** The visible label, tied to the text area: "Describe your business". */
  label: string;
  /** A line under the text area that helps fill it in. */
  help?: string;
  /** What is wrong and what to do. Marks the text area invalid, is tied to it and announced. */
  error?: string;
  className?: string;
}

/**
 * A text input of several lines, with its label, optional help and an error
 * state. Built on Base UI's Field; the person can make it taller.
 */
export function TextArea({
  label,
  help,
  error,
  disabled,
  rows = 3,
  className,
  ...props
}: TextAreaProps) {
  return (
    <FieldFrame
      label={label}
      help={help}
      error={error}
      disabled={disabled === true}
      className={className}
    >
      <BaseField.Control
        render={<textarea {...props} rows={rows} />}
        className={cx(fieldBoxClasses, "resize-y px-3 py-2", feedback, boxFocusRing)}
      />
    </FieldFrame>
  );
}
