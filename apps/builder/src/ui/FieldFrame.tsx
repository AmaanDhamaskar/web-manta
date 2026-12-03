"use client";

import { Field as BaseField } from "@base-ui/react/field";
import type { ReactNode } from "react";

import { cx } from "./classes";

/**
 * The box of a text input or text area: a white surface with an edge a person
 * can find (3:1 or more), red when the field has an error, gray when off.
 */
export const fieldBoxClasses = cx(
  "block w-full min-w-0 rounded-md border border-line-strong bg-surface text-body text-fg-strong",
  "placeholder:text-fg-faint",
  "data-invalid:border-danger",
  "data-disabled:cursor-not-allowed data-disabled:border-line data-disabled:bg-well data-disabled:text-fg-faint",
);

export interface FieldFrameProps {
  label: string;
  help?: string | undefined;
  error?: string | undefined;
  disabled: boolean;
  className?: string | undefined;
  /** The control: a Base UI `Field.Control`. */
  children: ReactNode;
}

/**
 * The label, help and error around a text control, shared by `Field` and
 * `TextArea`. Base UI's Field ties the label to the control and the help and
 * error to its description, and marks the control invalid while there is an
 * error. The error sits in a polite live region that is always present, so it
 * is announced when it appears.
 */
export function FieldFrame({ label, help, error, disabled, className, children }: FieldFrameProps) {
  const hasError = error !== undefined && error !== "";
  return (
    <BaseField.Root
      invalid={hasError}
      disabled={disabled}
      className={cx("flex min-w-0 flex-col gap-1.5", className)}
    >
      <BaseField.Label className="w-fit text-body font-medium text-fg-strong data-disabled:text-fg-faint">
        {label}
      </BaseField.Label>
      {children}
      {help ? (
        <BaseField.Description className="text-small text-fg-faint">{help}</BaseField.Description>
      ) : null}
      {/* Always rendered and in the accessibility tree, so a new error is announced;
          while empty it takes no room (the negative margin cancels the column gap). */}
      {/* empty:-mt-1.5 cancels the root's gap-1.5 above: change the two together */}
      <div aria-live="polite" data-field-messages="" className="empty:-mt-1.5">
        {hasError ? (
          <BaseField.Error match className="text-small font-medium text-danger-text">
            {error}
          </BaseField.Error>
        ) : null}
      </div>
    </BaseField.Root>
  );
}
