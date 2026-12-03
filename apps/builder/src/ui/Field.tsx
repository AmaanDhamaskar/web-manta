"use client";

import { Field as BaseField } from "@base-ui/react/field";
import type { ComponentPropsWithRef } from "react";

import { boxFocusRing, cx, feedback } from "./classes";
import { fieldBoxClasses, FieldFrame } from "./FieldFrame";

export interface FieldProps extends Omit<
  ComponentPropsWithRef<"input">,
  "className" | "style" | "children"
> {
  /** The visible label, tied to the input: "Page name". */
  label: string;
  /** A line under the input that helps fill it in. Read with the input by screen readers. */
  help?: string;
  /**
   * What is wrong and what to do: "Give the page a name". Marks the input
   * invalid, is tied to it as its description and is announced when it appears.
   */
  error?: string;
  className?: string;
}

/**
 * A one-line text input with its label, optional help and an error state.
 * Built on Base UI's Field.
 */
export function Field({ label, help, error, disabled, className, ...props }: FieldProps) {
  return (
    <FieldFrame
      label={label}
      help={help}
      error={error}
      disabled={disabled === true}
      className={className}
    >
      <BaseField.Control
        {...props}
        className={cx(fieldBoxClasses, "h-control px-3", feedback, boxFocusRing)}
      />
    </FieldFrame>
  );
}
