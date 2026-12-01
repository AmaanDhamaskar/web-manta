// The guard on a block's `longest` hook. The hook is there to make a generated
// longest-words value valid where the generator cannot (a pattern, a rule); it
// is never there to make a sample easier to lay out. So the hook may change only
// what the generated sample got wrong, and never to anything shorter:
// - at a path where the generated sample fails (a value against its own schema,
//   a rule that names a field with `path`, or a rule on a group, a list or the
//   whole content), the value may change, but no text may end shorter and no
//   list with fewer items than generated, at any depth; an optional field may
//   be added there (including one a rule names with `path`, and the optional
//   group it is in) only at least as long as the generator makes it with
//   optional fields present, and only an optional field may be removed;
// - everything else must come back exactly as generated.
// A refused hook's output is not used: `longestSampleOf` falls back to the
// generated sample, so neither the gallery nor the browser scan lays out a
// weakened sample, and `checkBlock` reports what the hook did.

import { describeFieldAt, type PathSegment, type PropsSchema } from "@builder/site-model";

type Path = readonly PathSegment[];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const samePath = (a: Path, b: Path): boolean =>
  a.length === b.length && a.every((step, index) => step === b[index]);

const startsWith = (path: Path, prefix: Path): boolean =>
  path.length > prefix.length && prefix.every((step, index) => step === path[index]);

const name = (path: Path): string => (path.length === 0 ? "the content" : path.join("."));

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isRecord(a)) {
    if (!isRecord(b)) return false;
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]))
    );
  }
  return false;
}

/** The value at `path`, or `undefined`. */
function at(root: unknown, path: Path): unknown {
  let value = root;
  for (const step of path) {
    if (value === null || typeof value !== "object") return undefined;
    value = (value as Record<string | number, unknown>)[step];
  }
  return value;
}

/** What the guard needs to judge one hook's output. */
interface GuardInput {
  readonly schema: PropsSchema;
  /** The generated sample, as the hook was given it. */
  readonly generated: unknown;
  /** The same kind generated with every optional field present: how long an added field must be. */
  readonly reference: unknown;
  /** What the hook returned. */
  readonly adjusted: unknown;
}

/**
 * Under a rule across fields: texts no shorter, lists no fewer items, an added
 * field as long as the generator would make it, only optional fields removed.
 */
function noShorter(input: GuardInput, generated: unknown, adjusted: unknown, path: Path): string[] {
  if (typeof generated === "string") {
    return typeof adjusted === "string" && adjusted.length >= generated.length
      ? []
      : [`made "${name(path)}" shorter than generated`];
  }
  if (Array.isArray(generated)) {
    if (!Array.isArray(adjusted) || adjusted.length < generated.length) {
      return [`left fewer items in "${name(path)}" than generated`];
    }
    return generated.flatMap((item, index) =>
      noShorter(input, item, adjusted[index], [...path, index]),
    );
  }
  if (isRecord(generated)) {
    if (!isRecord(adjusted)) return [`replaced the group "${name(path)}"`];
    const problems: string[] = [];
    for (const key of Object.keys(generated)) {
      const inner = [...path, key];
      if (Object.hasOwn(adjusted, key)) {
        problems.push(...noShorter(input, generated[key], adjusted[key], inner));
      } else if (describeFieldAt(input.schema, inner)?.optional !== true) {
        problems.push(`removed "${name(inner)}"`);
      }
    }
    for (const key of Object.keys(adjusted)) {
      if (Object.hasOwn(generated, key)) continue;
      const inner = [...path, key];
      const reference = at(input.reference, inner);
      if (reference !== undefined) {
        problems.push(...noShorter(input, reference, adjusted[key], inner));
      }
    }
    return problems;
  }
  // A number, an on/off or a choice under a rule may take any value the rule allows.
  return [];
}

/** Everything but what fails the schema must come back as generated. */
function unchanged(
  input: GuardInput,
  issues: readonly Path[],
  generated: unknown,
  adjusted: unknown,
  path: Path,
): string[] {
  if (issues.some((issue) => samePath(issue, path))) {
    // A value that fails (its own schema, or a rule that names it) may be
    // replaced, and a group or list whose rule fails may change, but nothing
    // may end shorter than generated.
    // An optional field the generated sample leaves out, which a rule names with
    // `path`, is added no shorter than the generator makes it with optional
    // fields present.
    const before = generated === undefined ? at(input.reference, path) : generated;
    return noShorter(input, before, adjusted, path);
  }
  if (deepEqual(generated, adjusted)) return [];
  if (generated === undefined) {
    // An optional group the generated sample leaves out, holding a field a rule
    // names: added no shorter than with optional fields present.
    return issues.some((issue) => startsWith(issue, path))
      ? noShorter(input, at(input.reference, path), adjusted, path)
      : [`added the optional field "${name(path)}"`];
  }
  if (adjusted === undefined) {
    return issues.some((issue) => startsWith(issue, path))
      ? [
          `removed "${name(path)}", which holds a value that fails its schema: replace that value instead`,
        ]
      : [`removed "${name(path)}"`];
  }
  if (Array.isArray(generated) && Array.isArray(adjusted)) {
    if (adjusted.length !== generated.length) {
      return [`changed the number of items in "${name(path)}"`];
    }
    return generated.flatMap((item, index) =>
      unchanged(input, issues, item, adjusted[index], [...path, index]),
    );
  }
  if (isRecord(generated) && isRecord(adjusted)) {
    const keys = new Set([...Object.keys(generated), ...Object.keys(adjusted)]);
    return [...keys].flatMap((key) =>
      unchanged(input, issues, generated[key], adjusted[key], [...path, key]),
    );
  }
  return [`changed "${name(path)}", which the generated sample already filled validly`];
}

/**
 * What a block's `longest` hook did that it may not, as short phrases ("changed
 * "name", which the generated sample already filled validly"); empty when its
 * output may be used. Validity of the output is checked separately.
 */
export function hookProblems(input: GuardInput): string[] {
  const result = input.schema.safeParse(input.generated);
  const issues: Path[] = result.success
    ? []
    : result.error.issues.map((issue) =>
        issue.path.filter(
          (step): step is PathSegment => typeof step === "string" || typeof step === "number",
        ),
      );
  return unchanged(input, issues, input.generated, input.adjusted, []);
}
