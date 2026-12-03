// The guard on a block's `longest` hook. The hook is there to make a generated
// longest-words value valid where the generator cannot (a pattern, a rule); it
// is never there to make a sample easier to lay out. It stops an author's
// accident, not someone trying to get round it. So the hook may change only
// what the generated sample got wrong, and never to anything shorter:
// - at a path where the generated sample fails (a value against its own schema,
//   a rule that names a field with `path`, or a rule on a group, a list or the
//   whole content), the value may change, but no text may end shorter and no
//   list with fewer items than generated, at any depth, and an on/off, a number
//   or a choice under it keeps its generated value unless it is itself at such
//   a path; the failing value itself may not be removed, an optional field under
//   it may, but no part of a picture (its `assetId` and `wanted` are optional,
//   and `checkBlock`'s fullness check, which takes a picture as one value, does
//   not look for them); an optional field may be added there (including one a
//   rule names with `path`, and the optional group it is in), held to the
//   generator's sample with optional fields present: every text at least as
//   long, every list with at least as many items, every on/off, number or
//   choice at the same value, except one the rule itself names, which may take
//   any value its schema allows; every picture with every part it has there;
//   and every link leading to a web address;
// - everything else must come back exactly as generated.
// A refused hook's output is not used: `longestSampleOf` falls back to the
// generated sample, so neither the gallery nor the browser scan lays out what
// the guard refused, and `checkBlock` reports what the hook did. An optional
// field removed under a failing rule passes the guard; `checkBlock`'s fullness
// check then fails the sample, in the kinds with optional fields present.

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
export function valueAtPath(root: unknown, path: Path): unknown {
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

/** One walk of the guard: its input and where the generated sample fails. */
interface Walk {
  readonly input: GuardInput;
  readonly issues: readonly Path[];
}

/**
 * What a value under a failing rule is compared with: the generated sample, or,
 * where the generated sample leaves the field out, the sample with every
 * optional field present.
 */
type Against = "generated" | "reference";

/** Field kinds that hold no text: under a failing rule each keeps its generated value. */
const settingKinds = new Set(["toggle", "number", "choice"]);

/** Where a refusal says the value it was compared with came from. */
const thanWhat = (against: Against): string =>
  against === "generated"
    ? "than generated"
    : "than the generator makes it with every optional field present (this kind's generated sample leaves it out, so that is the length an added field is held to)";

/** A text that ended shorter, with both lengths, as Zod's `.max()` counts them. */
function madeShorter(walk: Walk, path: Path, adjusted: string, before: string, against: Against) {
  const max = describeFieldAt(walk.input.schema, path)?.maxLength;
  const limit = max === before.length ? ", the field's `.max()`" : "";
  const from = against === "generated" ? "generated" : "there";
  return `made "${name(path)}" shorter ${thanWhat(against)}: ${adjusted.length} long, ${from} ${before.length}${limit}`;
}

/**
 * Under a rule across fields: texts no shorter, lists no fewer items, an on/off,
 * a number or a choice unchanged unless the rule names it, an added field as
 * long as the generator would make it, only optional fields removed, and no
 * part of a picture.
 */
function noShorter(
  walk: Walk,
  before: unknown,
  adjusted: unknown,
  path: Path,
  against: Against,
): string[] {
  const field = describeFieldAt(walk.input.schema, path);
  const named = walk.issues.some((issue) => samePath(issue, path));
  if (field !== undefined && settingKinds.has(field.kind) && !named) {
    // A setting (an on/off that hides a text, a number of items shown) is not
    // what the rule found wrong unless the rule names it.
    return deepEqual(before, adjusted)
      ? []
      : [
          `changed "${name(path)}" under a failing rule: an on/off, a number or a choice keeps the value ${against === "generated" ? "it was generated with" : "the generator gives it with every optional field present"} (${JSON.stringify(before)}) unless the rule names it with \`path\``,
        ];
  }
  // A choice the rule names may be set to any of its options, as a number or an
  // on/off there may take any valid value: an option's name is not a text a
  // visitor reads at that length. The schema refuses a value that is no option.
  if (field?.kind === "choice" && named) return [];
  if (typeof before === "string") {
    if (typeof adjusted !== "string")
      return [`replaced the text "${name(path)}" with something else`];
    return adjusted.length >= before.length
      ? []
      : [madeShorter(walk, path, adjusted, before, against)];
  }
  if (Array.isArray(before)) {
    if (!Array.isArray(adjusted)) return [`replaced the list "${name(path)}" with something else`];
    if (adjusted.length < before.length) {
      return [
        against === "generated"
          ? `left fewer items in "${name(path)}" than generated: ${adjusted.length}, generated ${before.length}`
          : `left fewer items in "${name(path)}" ${thanWhat(against)}: ${adjusted.length}, there ${before.length}, each as long as there`,
      ];
    }
    return before.flatMap((item, index) =>
      noShorter(walk, item, adjusted[index], [...path, index], against),
    );
  }
  if (isRecord(before)) {
    if (!isRecord(adjusted)) return [`replaced the group "${name(path)}" with something else`];
    const link = path.slice(0, -1);
    if (
      path.at(-1) === "to" &&
      describeFieldAt(walk.input.schema, link)?.kind === "link" &&
      adjusted.kind !== before.kind
    ) {
      // A link's target is a union: compared key by key, a link to a page would
      // read as "removed …to.href".
      return [
        `made the link "${name(link)}" lead somewhere other than a web address: the generated link leads to one, and so must a link the hook changes or adds`,
      ];
    }
    const problems: string[] = [];
    const picture = describeFieldAt(walk.input.schema, path)?.kind === "image";
    for (const key of Object.keys(before)) {
      const inner = [...path, key];
      if (Object.hasOwn(adjusted, key)) {
        problems.push(...noShorter(walk, before[key], adjusted[key], inner, against));
      } else if (picture) {
        // A picture's file and note are optional, but the fullness check takes a
        // picture as one value and would not see one go.
        problems.push(
          against === "reference"
            ? `added the picture "${name(path)}" without "${name(inner)}": a picture the hook adds keeps every part the sample with every optional field present gives it`
            : `removed "${name(inner)}" from the picture "${name(path)}": a picture under a failing rule keeps every part it was generated with`,
        );
      } else if (describeFieldAt(walk.input.schema, inner)?.optional !== true) {
        // Compared with the reference, the group itself was added by the hook.
        problems.push(
          against === "reference"
            ? `added "${name(path)}" without its required field "${name(inner)}"`
            : `removed "${name(inner)}"`,
        );
      }
    }
    for (const key of Object.keys(adjusted)) {
      if (Object.hasOwn(before, key)) continue;
      const inner = [...path, key];
      if (describeFieldAt(walk.input.schema, inner) === undefined) {
        problems.push(`added "${name(inner)}", which is not a field of this layout`);
        continue;
      }
      const reference = valueAtPath(walk.input.reference, inner);
      if (reference !== undefined) {
        problems.push(...noShorter(walk, reference, adjusted[key], inner, "reference"));
      }
    }
    return problems;
  }
  // Anything else (a value the schema does not describe as an on/off, a number
  // or a choice of its own): any value its schema allows.
  return [];
}

/** Everything but what fails the schema must come back as generated. */
function unchanged(walk: Walk, generated: unknown, adjusted: unknown, path: Path): string[] {
  const { input, issues } = walk;
  if (issues.some((issue) => samePath(issue, path))) {
    // A value that fails (its own schema, or a rule that names it) may be
    // replaced, and a group or list whose rule fails may change, but nothing
    // may end shorter than generated.
    if (adjusted === undefined) {
      // Left out as generated: the validity check reports it.
      if (generated === undefined) return [];
      return [
        `removed "${name(path)}", which fails its own schema or a rule: replace it with a valid value instead`,
      ];
    }
    // An optional field the generated sample leaves out, which a rule names with
    // `path`, is added no shorter than the generator makes it with optional
    // fields present.
    return generated === undefined
      ? noShorter(walk, valueAtPath(input.reference, path), adjusted, path, "reference")
      : noShorter(walk, generated, adjusted, path, "generated");
  }
  if (deepEqual(generated, adjusted)) return [];
  if (generated === undefined) {
    if (describeFieldAt(input.schema, path) === undefined) {
      return [`added "${name(path)}", which is not a field of this layout`];
    }
    // An optional group the generated sample leaves out, holding a field a rule
    // names: added no shorter than with optional fields present.
    return issues.some((issue) => startsWith(issue, path))
      ? noShorter(walk, valueAtPath(input.reference, path), adjusted, path, "reference")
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
      unchanged(walk, item, adjusted[index], [...path, index]),
    );
  }
  if (isRecord(generated) && isRecord(adjusted)) {
    const link = path.slice(0, -1);
    if (
      path.at(-1) === "to" &&
      describeFieldAt(input.schema, link)?.kind === "link" &&
      adjusted.kind !== generated.kind
    ) {
      // A link's target is a union: compared key by key, a link to a page would
      // read as three changes (its kind, its web address removed, its page added).
      return [
        `made the link "${name(link)}" lead somewhere other than a web address, where the generated sample already filled it validly`,
      ];
    }
    const keys = new Set([...Object.keys(generated), ...Object.keys(adjusted)]);
    return [...keys].flatMap((key) =>
      unchanged(walk, generated[key], adjusted[key], [...path, key]),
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
  return unchanged({ input, issues }, input.generated, input.adjusted, []);
}
