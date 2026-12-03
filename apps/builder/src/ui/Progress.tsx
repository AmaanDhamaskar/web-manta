"use client";

import { Progress as BaseProgress } from "@base-ui/react/progress";
import { useId, useState } from "react";

import { cx } from "./classes";

export interface ProgressProps {
  /**
   * What is happening now, in words, changed by the caller as the work moves
   * on: "Reading your brief", then "Writing your About page". The words are
   * the progress; there is no spinner.
   */
  label: string;
  /** How far along, from 0 to 100, when that is known. Adds a thin line under the words. */
  value?: number;
  className?: string;
}

interface Shown {
  label: string;
  /** The words being replaced, fading out over the new ones. */
  previous: string | undefined;
  /** How many times the words changed; the first words arrive without animation. */
  changes: number;
}

/**
 * A line of words that says what the work is doing and changes as the work
 * does. The line is a polite live region, so each change is read out without
 * interrupting. New words fade in with a short rise as the old ones fade out;
 * with reduced motion they only fade. With a `value`, a thin line under the
 * words fills to show how far along the work is (Base UI's Progress).
 */
export function Progress({ label, value, className }: ProgressProps) {
  const labelId = useId();
  const [shown, setShown] = useState<Shown>({ label, previous: undefined, changes: 0 });
  if (shown.label !== label) {
    // New words: keep the old ones for their fade (React's "adjust state while rendering" pattern).
    setShown({ label, previous: shown.label, changes: shown.changes + 1 });
  }

  return (
    <div className={cx("flex min-w-0 flex-col gap-2", className)}>
      <p id={labelId} role="status" className="relative text-body text-fg-strong">
        {shown.previous !== undefined ? (
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 animate-fade-out"
            onAnimationEnd={() => setShown((now) => ({ ...now, previous: undefined }))}
          >
            {shown.previous}
          </span>
        ) : null}
        <span
          key={shown.changes}
          className={cx(
            "block",
            shown.changes > 0 && "motion-safe:animate-rise-in motion-reduce:animate-fade-in",
          )}
        >
          {shown.label}
        </span>
      </p>
      {value === undefined ? null : (
        <BaseProgress.Root value={value} aria-labelledby={labelId}>
          <BaseProgress.Track className="h-1 overflow-hidden rounded-pill bg-well">
            <BaseProgress.Indicator
              className={cx(
                "h-full rounded-pill bg-accent",
                "transition-[width] duration-(--ui-duration-move) ease-travel motion-reduce:transition-none",
              )}
            />
          </BaseProgress.Track>
        </BaseProgress.Root>
      )}
    </div>
  );
}
