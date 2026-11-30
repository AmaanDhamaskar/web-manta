// Contrast between two colours in the model's notation ("#" and six lowercase
// hexadecimal digits), by WCAG 2.x (docs/site-model.md, "Colour contrast"). Pure:
// the harness uses it when it proposes a look, and the checks when they report one.

import { colorSchema } from "./schema/brand";
import type { Problem } from "./schema/problems";
import { fail, ok, type Result } from "./schema/result";

/** One sRGB channel (0–255) as linear light, by WCAG 2.x's definition of relative luminance. */
function linear(channel: number): number {
  const value = channel / 255;
  // WCAG 2.0 printed 0.03928 here and sRGB says 0.04045; no 8-bit value lies between them.
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** The relative luminance of a colour already known to be in the model's notation. */
function luminance(color: string): number {
  const red = Number.parseInt(color.slice(1, 3), 16);
  const green = Number.parseInt(color.slice(3, 5), 16);
  const blue = Number.parseInt(color.slice(5, 7), 16);
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

/** Whether a value is a colour in the model's notation. Text only is read; nothing else is looked at. */
const isColor = (value: unknown): value is string =>
  typeof value === "string" && colorSchema.safeParse(value).success;

const notAColour = (position: 0 | 1): Problem => ({
  code: "not-allowed",
  path: [position],
  message:
    "This colour isn't written the way the builder writes colours, so its contrast can't be worked out. Choose the colour again.",
});

/**
 * The contrast ratio between two colours, from 1 (the same) to 21 (black and
 * white), the same whichever order they are given in: (L1 + 0.05) / (L2 + 0.05),
 * L1 the relative luminance of the lighter. Not rounded, since WCAG compares the
 * exact ratio with its thresholds (4.499 does not meet 4.5).
 *
 * Either value not in the model's notation ("#" and six lowercase hexadecimal
 * digits: no names, no capitals, no alpha) gives a problem whose path is the
 * position of the first such value (`[0]` or `[1]`). Never throws: anything that
 * is not text is refused without being read.
 */
export function contrastRatio(a: unknown, b: unknown): Result<number, Problem> {
  if (!isColor(a)) return fail(notAColour(0));
  if (!isColor(b)) return fail(notAColour(1));
  const first = luminance(a);
  const second = luminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return ok((lighter + 0.05) / (darker + 0.05));
}

/**
 * What a contrast is for, which sets the ratio WCAG 2.x level AA asks for:
 * - `text`: ordinary writing, 4.5 (success criterion 1.4.3);
 * - `large-text`: writing at least 18 point (24 CSS pixels), or at least 14
 *   point (about 18.7 CSS pixels) and bold, 3 (1.4.3);
 * - `graphics`: the parts of controls and pictures a person needs to see to use
 *   them (a button's edge, an icon), against what is next to them, 3 (1.4.11).
 */
export type ContrastUse = "text" | "large-text" | "graphics";

/** The ratio level AA asks for, by use. */
export const aaThresholds: Readonly<Record<ContrastUse, number>> = Object.freeze({
  text: 4.5,
  "large-text": 3,
  graphics: 3,
});

/**
 * Whether a contrast ratio (from `contrastRatio`) meets WCAG 2.x level AA for
 * that use: at least the threshold, exactly. Anything that is not a finite
 * number, and a use that is not one of the three, give false. Never throws.
 */
export function passesAA(ratio: number, use: ContrastUse): boolean {
  if (typeof ratio !== "number" || !Number.isFinite(ratio)) return false;
  if (typeof use !== "string" || !Object.hasOwn(aaThresholds, use)) return false;
  return ratio >= aaThresholds[use];
}
