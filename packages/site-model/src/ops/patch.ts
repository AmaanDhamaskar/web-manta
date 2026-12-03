// Patches: the keys a change names, at any depth. `null` removes a key; a group
// (a plain object) is patched key by key; anything else (text, a number, a list)
// replaces the value whole. The patch has been read by its schema, which accepts
// `null` only for optional keys and holds no `undefined`, so the result is
// always valid for the same schema when the value patched was.

type Plain = Record<string, unknown>;

const isGroup = (value: unknown): value is Plain =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A copy of `target` with `patch` applied. Nothing given is changed; a key that
 * `null` removes is deleted from the copy, never written as `undefined`.
 */
export function applyPatch<T extends object>(target: T, patch: object): T {
  const result: Plain = { ...(target as Plain) };
  for (const [key, change] of Object.entries(patch as Plain)) {
    const current = result[key];
    if (change === null) {
      // The copy is this function's own: deleting from it changes nothing given.
      Reflect.deleteProperty(result, key);
    } else if (isGroup(change) && isGroup(current)) {
      result[key] = applyPatch(current, change);
    } else {
      result[key] = change;
    }
  }
  return result as T;
}

/**
 * The patch that undoes `patch` on `target`: for each key it names, the value
 * `target` holds there (a group key by key), or `null` where `target` has no such key.
 */
export function inversePatch<P extends object>(target: object, patch: P): P {
  const before = target as Plain;
  const inverse: Plain = {};
  for (const [key, change] of Object.entries(patch as Plain)) {
    if (!Object.hasOwn(before, key)) {
      inverse[key] = null;
      continue;
    }
    const current = before[key];
    inverse[key] = isGroup(change) && isGroup(current) ? inversePatch(current, change) : current;
  }
  return inverse as P;
}
