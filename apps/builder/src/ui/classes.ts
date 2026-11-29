// Class strings every control in src/ui shares, so focus, feedback and label
// alignment look and behave the same everywhere. Each value is a set of
// Tailwind utilities bound to the tokens in tokens.css; nothing here is a raw value.

/** Joins class names, skipping the empty ones. */
export function cx(...parts: ReadonlyArray<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/**
 * The keyboard focus ring: 2px in the focus colour, 2px clear of the control,
 * following its radius. Shown only for keyboard focus (`:focus-visible`).
 */
export const focusRing =
  "outline-hidden focus-visible:outline-solid focus-visible:outline-(length:--ui-focus-width) focus-visible:outline-offset-(--ui-focus-offset) focus-visible:outline-focus";

/**
 * The focus ring for a box with its own edge (a text field, a select): the
 * same ring, laid over the edge instead of 2px outside it, so the edge and the
 * ring never run side by side 2px apart.
 */
export const boxFocusRing =
  "outline-hidden focus-visible:outline-solid focus-visible:outline-(length:--ui-focus-width) focus-visible:outline-offset-[calc(var(--ui-focus-width)*-0.5)] focus-visible:outline-focus";

/**
 * The focus ring drawn inside the control's own box, for a control in a
 * container that clips (a tab in a scrolling tab list): the ring can never be
 * cut off, and it never reaches anything drawn just outside the control.
 */
export const insetFocusRing =
  "outline-hidden focus-visible:outline-solid focus-visible:outline-(length:--ui-focus-width) focus-visible:outline-offset-[calc(var(--ui-focus-width)*-1)] focus-visible:outline-focus";

/**
 * The item a list or menu popup is pointing at (keyboard focus or pointer):
 * an accent fill with white words, 5.87:1 against the popup and 5.87:1 for
 * the words. Base UI marks that item with `data-highlighted`; a Menu uses the
 * same class.
 */
export const highlightedItem = "data-highlighted:bg-accent data-highlighted:text-on-accent";

/**
 * Feedback to hover, press and selection: colours and fills change within the
 * feedback time. Colour changes are fades, so they stay under reduced motion.
 */
export const feedback =
  "transition-[background-color,color,border-color,box-shadow,opacity] duration-(--ui-duration-feedback) ease-arrive";

/**
 * Centres a one-line label on its letters, not its line box: the box is
 * trimmed to the capital height above and the baseline below.
 */
export const trimToLetters = "[text-box:trim-both_cap_alphabetic]";

/**
 * How a popup (a menu, a popover, a dialog) arrives and leaves: it fades in
 * place, with a small scale only when motion is allowed. Base UI marks the
 * first and last frames with `data-starting-style` and `data-ending-style`;
 * one CSS transition runs both ways and can stop midway. Under reduced motion
 * only the opacity changes.
 */
export const popupMotion =
  "transition-[opacity,scale] duration-(--ui-duration-fade) ease-arrive motion-reduce:transition-opacity data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:data-starting-style:scale-[0.98] motion-safe:data-ending-style:scale-[0.98]";

/** The one icon size, for a Lucide icon inside a control. */
export const iconSize = "size-icon flex-none";
