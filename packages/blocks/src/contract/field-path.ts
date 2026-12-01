// How `data-field` holds the path of an editable field inside a section's
// properties: the path as JSON, `["menu",0]`. JSON keeps every step exactly as it
// is (a key with a dot, a key that looks like a number, quotes) and tells a list
// position from a key by its type, so the editor turns it back into the same
// `Path` with `decodeFieldPath`.

import type { Path } from "@builder/site-model";

/** At most as many steps as a `Path` may have. */
const maxSteps = 16;

/** The text `data-field` holds for a field at `path`. */
export const encodeFieldPath = (path: Path): string => JSON.stringify(path);

/**
 * The path a `data-field` holds, or `undefined` for text that is not one: a JSON
 * array of at most 16 steps, each text or a list position (a whole number from 0).
 * It never throws. The editor still checks the path against the section's schema
 * before using it, as it checks everything that comes from the preview.
 */
export function decodeFieldPath(text: string): Path | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!Array.isArray(value) || value.length > maxSteps) return undefined;
  const steps: Path = [];
  for (const step of value as unknown[]) {
    if (typeof step === "string") steps.push(step);
    else if (typeof step === "number" && Number.isSafeInteger(step) && step >= 0) steps.push(step);
    else return undefined;
  }
  return steps;
}
