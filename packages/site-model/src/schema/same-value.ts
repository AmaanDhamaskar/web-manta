// Deep strict equality for JSON-like values, reporting where two values first
// differ. The backstop behind "content is stored exactly as it was written": a
// parse whose result differs from its input is refused (`parseWith`,
// `validateSection`).

import type { Path } from "./path";

/** How deeply values are compared; deeper than any accepted site goes. */
const maxCompareDepth = 256;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * The path of the first place where `a` and `b` differ, or undefined when they
 * are the same. Plain objects must have the same keys (order does not matter; a
 * key holding `undefined` on one side only is a difference), arrays the same
 * length and items, and everything else must be identical (`Object.is`: no
 * coercion, and `0` is not `-0`). Other objects are equal only to themselves.
 */
export function firstDifference(a: unknown, b: unknown, path: Path = []): Path | undefined {
  if (Object.is(a, b)) return undefined;
  if (path.length >= maxCompareDepth) return path;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return path;
    for (let index = 0; index < a.length; index += 1) {
      const found = firstDifference(a[index], b[index], [...path, index]);
      if (found) return found;
    }
    return undefined;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = new Set(Object.keys(b));
    for (const key of keysA) {
      if (!keysB.has(key)) return [...path, key];
    }
    for (const key of keysB) {
      if (!Object.hasOwn(a, key)) return [...path, key];
    }
    for (const key of keysA) {
      const found = firstDifference(a[key], b[key], [...path, key]);
      if (found) return found;
    }
    return undefined;
  }
  return path;
}

/** Whether two JSON-like values are deeply and strictly the same. */
export const sameValue = (a: unknown, b: unknown): boolean => firstDifference(a, b) === undefined;

/**
 * The path of the first `-0` inside a private copy made by `copyPlain`, or
 * undefined if there is none. `-0` is kept by the copy (copying must not change a
 * value) but refused by the readers: saving and reloading turns it into `0`
 * (`JSON.stringify(-0)` is `"0"`), so a value holding one would not be stored as it
 * was written. Only for a value `copyPlain` made: plain objects and arrays, nested
 * at most 256 levels.
 */
export function findNegativeZero(value: unknown, path: Path = []): Path | undefined {
  if (Object.is(value, -0)) return path;
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const found = findNegativeZero(value[index], [...path, index]);
      if (found) return found;
    }
  } else if (isPlainObject(value)) {
    for (const key of Object.keys(value)) {
      const found = findNegativeZero(value[key], [...path, key]);
      if (found) return found;
    }
  }
  return undefined;
}

export type CopyFailure =
  /** A value that is not a plain object, an array or a primitive (a Date, a Map, a function…). */
  | { kind: "not-plain"; path: Path }
  /** An own key named "__proto__", which `JSON.parse` can create and Zod would silently drop. */
  | { kind: "proto-key"; path: Path }
  /** Nested deeper than `maxCompareDepth`. */
  | { kind: "too-deep"; path: Path };

/**
 * A private deep copy of a JSON-like value, for a schema to read (and, if it is
 * badly written, to change) without touching the caller's own value. Input is
 * expected to be what `JSON.parse` or structured clone produces.
 *
 * - Copied: plain objects (prototype `Object.prototype`, or none: an object with
 *   no prototype is copied as an ordinary object), arrays whose own keys are
 *   exactly their positions, and primitives as they are, `-0` and keys holding
 *   `undefined` included (`readExactly` refuses a `-0` afterwards, with its path:
 *   see `findNegativeZero`).
 * - Refused, with the path: array subclasses, sparse arrays, arrays with extra
 *   properties, dates, maps, sets, boxed primitives, class instances, functions
 *   (anything else that is not a plain object or array), an own "__proto__" key,
 *   and nesting deeper than 256 levels (a value that contains itself included).
 * - Not looked at: own symbol keys and non-enumerable keys. A property defined
 *   by a getter is read as its value. A getter or proxy that throws makes this
 *   throw; `readExactly` catches it.
 */
export function copyPlain(
  value: unknown,
  path: Path = [],
): { ok: true; value: unknown } | { ok: false; error: CopyFailure } {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) {
    return { ok: true, value };
  }
  if (path.length >= maxCompareDepth) return { ok: false, error: { kind: "too-deep", path } };
  if (Array.isArray(value)) {
    // A subclass, a sparse array or one with extra properties is not plain data:
    // its own keys must be exactly its positions.
    const keys = Object.keys(value);
    if (
      Object.getPrototypeOf(value) !== Array.prototype ||
      keys.length !== value.length ||
      !keys.every((key, index) => key === String(index))
    ) {
      return { ok: false, error: { kind: "not-plain", path } };
    }
    const copy: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const item = copyPlain(value[index], [...path, index]);
      if (!item.ok) return item;
      copy.push(item.value);
    }
    return { ok: true, value: copy };
  }
  if (!isPlainObject(value)) return { ok: false, error: { kind: "not-plain", path } };
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    if (key === "__proto__")
      return { ok: false, error: { kind: "proto-key", path: [...path, key] } };
    const item = copyPlain(value[key], [...path, key]);
    if (!item.ok) return item;
    copy[key] = item.value;
  }
  return { ok: true, value: copy };
}
