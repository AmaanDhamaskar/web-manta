// A path addresses one value inside a section's properties: property names and
// list positions, from the outside in. ["items", 2, "title"] is the title of the
// third item. Operations (setProp, the item operations) and unconfirmed facts use it.

import * as z from "zod";

import { limits } from "./limits";

/**
 * One step of a path: a property name (a letter, then letters, digits or
 * underscores, so never "__proto__") or a list position.
 */
export const pathSegmentSchema = z.union([
  z
    .string()
    .max(64)
    .regex(/^[A-Za-z][A-Za-z0-9_]*$/u),
  z.int().min(0).max(limits.listItems),
]);

export const pathSchema = z.array(pathSegmentSchema).max(limits.pathDepth);

export type PathSegment = z.infer<typeof pathSegmentSchema>;
export type Path = z.infer<typeof pathSchema>;

/** An object made by a literal or `JSON.parse` (or with no prototype): not an array, not a class instance. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export type PathLookup = { found: true; value: unknown } | { found: false };

/**
 * The value at `path` inside `root`. Only own properties of plain objects and
 * positions inside arrays are followed; anything else is "not found", including
 * a value that throws when it is read (a getter or a revoked proxy). Never throws.
 */
export function getAtPath(root: unknown, path: readonly PathSegment[]): PathLookup {
  try {
    let current: unknown = root;
    for (const segment of path) {
      if (typeof segment === "number") {
        if (!Array.isArray(current) || segment < 0 || segment >= current.length) {
          return { found: false };
        }
        current = current[segment];
      } else {
        if (!isPlainObject(current) || !Object.hasOwn(current, segment)) return { found: false };
        current = current[segment];
      }
    }
    return { found: true, value: current };
  } catch {
    return { found: false };
  }
}

/** Whether `path` leads to a value inside `root`. */
export const hasPath = (root: unknown, path: readonly PathSegment[]): boolean =>
  getAtPath(root, path).found;

/** Whether two paths are the same, step by step. */
export const pathsEqual = (a: readonly PathSegment[], b: readonly PathSegment[]): boolean =>
  a.length === b.length && a.every((segment, index) => segment === b[index]);

/** Whether `path` starts with every step of `prefix` (a path starts with itself). */
export const pathStartsWith = (
  path: readonly PathSegment[],
  prefix: readonly PathSegment[],
): boolean =>
  prefix.length <= path.length && prefix.every((segment, index) => segment === path[index]);
