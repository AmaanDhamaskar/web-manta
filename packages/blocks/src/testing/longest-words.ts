// The longest words a block's fields allow: a sample built from a layout's schema
// with every field at its limit, for the browser scan and the block gallery. A
// block that looks right with its fixtures can still run off a phone's page when
// a field holds as much as it may, and lowercase filler hides it: wide letters
// ("W", "M"), Chinese and Japanese characters (about 1em each), Korean, Thai and
// emoji (wider than a letter, and several code points each) are what break a
// layout. No React here: the gallery and the scan read it through the
// samples entry.

import {
  describeFieldAt,
  describeFields,
  limits,
  type FieldDescription,
  type PathSegment,
  type PropsSchema,
} from "@builder/site-model";

import type { LongestWordsKind } from "../contract/types";

/** The kinds of longest-words sample: wide Latin, Japanese, and Korean, Thai and emoji mixed. */
export const longestWordsVariants = ["wide", "japanese", "mixed"] as const;
export type LongestWordsVariant = (typeof longestWordsVariants)[number];

/** What each variant is, for a person reading the gallery or a failing scan. */
export const longestWordsLabels: Readonly<Record<LongestWordsVariant, string>> = {
  wide: "Longest words, wide letters (W and M)",
  japanese: "Longest words, Japanese",
  mixed: "Longest words, Korean, Thai and emoji",
};

/**
 * The longest-words samples every layout gets: each variant with every optional
 * field present, and the wide letters once more with every optional field left
 * out (except a number `fitNumbers` adds because a failing rule names it with
 * `path`, which it does only in a group or list item the sample has). A
 * field an optional one stands in for (a business name a logo replaces, a
 * heading a picture's caption replaces) is laid out at its longest only when the
 * optional field is not there, so "every optional field present" alone would
 * hide it; leaving the optional fields out, at every depth, covers whatever a
 * later block's optional fields replace without knowing which they are. Wide
 * letters, since an unbroken word of them is what runs off a page.
 *
 * Each entry is frozen, as is the list: a block's `longest` hook is given the
 * entry itself, and one that wrote to it would change the kind for every later
 * sample of every block.
 */
export const longestWordsKinds: readonly (LongestWordsKind & {
  readonly characters: LongestWordsVariant;
  readonly label: string;
})[] = Object.freeze([
  ...longestWordsVariants.map((variant) =>
    Object.freeze({
      id: variant,
      characters: variant,
      optionalFields: true,
      label: longestWordsLabels[variant],
    }),
  ),
  Object.freeze({
    id: "wide-bare",
    characters: "wide" as const,
    optionalFields: false,
    label: "Longest words, wide letters, optional fields left out",
  }),
]);

/**
 * The characters each variant repeats, in order. Each entry is one character as a
 * reader sees it, which may be several code points (a family emoji joined with
 * zero-width joiners, a flag of two regional indicators): a text is never cut
 * inside one. There are no spaces: one unbroken word is what overflows.
 */
const characters: Readonly<Record<LongestWordsVariant, readonly string[]>> = {
  wide: ["W", "M", "W", "W", "M"],
  japanese: ["カ", "ー", "ク", "ス", "ト", "ー", "ル", "の", "ケ", "ー", "キ", "屋"],
  mixed: [
    "메",
    "뉴",
    "판",
    "ภ",
    "า",
    "ษ",
    "า",
    "ไ",
    "ท",
    "ย",
    "🍰",
    "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}",
    "케",
    "이",
    "크",
    "🇬🇧",
  ],
};

/** A character one code unit long, to fill the last place when the next character would not fit. */
const filler: Readonly<Record<LongestWordsVariant, string>> = {
  wide: "W",
  japanese: "カ",
  mixed: "메",
};

/**
 * Text exactly `length` long, as the schema counts it (UTF-16 code units, which
 * is what Zod's `.max()` counts), from the variant's characters starting at
 * `offset`, never cutting a character in two.
 */
export function longestText(length: number, variant: LongestWordsVariant, offset = 0): string {
  const list = characters[variant];
  let text = "";
  for (let index = offset; text.length < length; index += 1) {
    const next = list[index % list.length] ?? filler[variant];
    text += text.length + next.length <= length ? next : filler[variant];
  }
  return text;
}

/** A web address `length` long: a valid address with a long path. */
function longestWebAddress(length: number): string {
  const start = "https://example.com/";
  return start + "w".repeat(Math.max(0, length - start.length));
}

/**
 * The longest email address a mailbox can have and the schema allows: 64
 * characters before the "@", and labels of at most 63 after it.
 */
function longestEmailAddress(length: number): string {
  const local = "w".repeat(64);
  const labels = ["w".repeat(63), "w".repeat(63), "com"];
  const address = `${local}@${labels.join(".")}`;
  return address.length <= length ? address : `${"w".repeat(Math.max(1, length - 12))}@example.com`;
}

/** The picture every sample shows: the bakery fixture site's one picture, described at length. */
const pictureAssetId = "ast_shopfront";

/** A field's value at its limit. `offset` varies the text of the items of a list. */
function valueAt(
  field: FieldDescription,
  variant: LongestWordsVariant,
  offset: number,
  optionalFields: boolean,
): unknown {
  switch (field.kind) {
    case "text":
    case "longText":
    case "richText":
      return longestText(field.maxLength ?? limits.linkLabel, variant, offset);
    case "choice":
      // A choice has no limit: its last option, so a sample is not just the first.
      return field.options?.at(-1)?.value;
    case "toggle":
      return true;
    case "number":
      return field.max ?? field.min ?? 0;
    case "link":
      return {
        label: longestText(limits.linkLabel, variant, offset),
        to: { kind: "url", href: "https://example.com" },
      };
    case "image":
      return {
        assetId: pictureAssetId,
        alt: longestText(limits.imageAlt, variant, offset),
        wanted: longestText(limits.imageWanted, variant, offset + 1),
      };
    case "webAddress":
      return longestWebAddress(field.maxLength ?? limits.url);
    case "emailAddress":
      return longestEmailAddress(field.maxLength ?? limits.email);
    case "group":
      return groupAt(field.fields ?? [], variant, offset, optionalFields);
    case "list": {
      const item = field.item;
      if (!item) return [];
      return Array.from({ length: field.maxItems ?? 1 }, (_, index) =>
        valueAt(item, variant, offset + index, optionalFields),
      );
    }
    case "unsupported":
      throw new Error(
        `Field "${field.path.join(".")}" is of a kind the longest-words sample cannot fill.`,
      );
  }
}

/** Every field of a group at its limit, optional ones included or left out. */
function groupAt(
  fields: readonly FieldDescription[],
  variant: LongestWordsVariant,
  offset: number,
  optionalFields: boolean,
): Record<string, unknown> {
  const value: Record<string, unknown> = {};
  fields.forEach((field, index) => {
    if (field.key === null || (field.optional && !optionalFields)) return;
    value[field.key] = valueAt(field, variant, offset + index, optionalFields);
  });
  return value;
}

/**
 * What holds a number `fitNumbers` writes: a group or a list item (an object),
 * or a list (an array), when the number is itself a list's item.
 */
type Container = Record<string | number, unknown>;

/**
 * The group or list that holds the value at `path` inside `root`, or `undefined`
 * when it, or anything above it, is not in `root` (an optional group or list the
 * sample leaves out, or a list item past the list's end).
 */
function containerAt(root: unknown, path: readonly PathSegment[]): Container | undefined {
  let container: unknown = root;
  for (const step of path.slice(0, -1)) {
    if (container === null || typeof container !== "object") return undefined;
    container = (container as Container)[step];
  }
  // A value that is there but is neither a group nor a list (a text where the
  // schema has a group) cannot come from a sample the generator builds, so no
  // input reaches the `undefined` this gives for it today; it stays so that the
  // `Container` type is true and nothing is written into such a value.
  return container !== null && typeof container === "object" ? (container as Container) : undefined;
}

const samePath = (a: readonly PropertyKey[], b: readonly PathSegment[]): boolean =>
  a.length === b.length && a.every((step, index) => step === b[index]);

/**
 * The whole values `fitNumbers` tries for a number with a maximum, highest
 * first: from `Math.floor(max)` down to its minimum, or to a thousand below its
 * maximum if that is higher or it has no minimum. `undefined` for a field that
 * is not a number with a maximum; for a whole number whose maximum is
 * 9007199254740991 (`Number.MAX_SAFE_INTEGER`), which is how the site model
 * describes `z.int()` with no `.max()` (or a `.max()` at or above it, which
 * allows no more), so that such a number is searched no more than a
 * `z.number()` with no `.max()`; and for a maximum whose whole part is not a
 * safe integer, where taking 1 away may leave the same number. `high` is below
 * `low` when there is none to try.
 */
export function numberSearch(field: FieldDescription): { high: number; low: number } | undefined {
  if (field.kind !== "number" || field.max === undefined) return undefined;
  if (field.integer === true && field.max === Number.MAX_SAFE_INTEGER) return undefined;
  const high = Math.floor(field.max);
  if (!Number.isSafeInteger(high)) return undefined;
  const lowest = field.min ?? field.max - 1000;
  return {
    high,
    low: Math.max(Math.ceil(Math.max(lowest, field.max - 1000)), -Number.MAX_SAFE_INTEGER),
  };
}

/**
 * The most values `fitNumbers` tries in one sample, over all its numbers. A
 * search that would try more stops there, and the number it was trying, with
 * every number after it, stays as generated (`unfinishedNumbers` names them).
 * Each value tried is one parse of the whole sample, and a parse takes longer
 * the larger the sample: a list of twelve items, each holding a number that no
 * value passes, took about 0.2 s for one sample's 12,012 values, and a list of
 * a hundred about 9.4 s for 100,100 (one run each, on the 4-processor container
 * M2-T24 was built in).
 */
export const numberSearchLimit = 5000;

/**
 * A number the schema refuses, brought down to a value it takes: what the
 * description cannot say, tried against the schema itself. For each problem the
 * first parse of the sample has at a number `numberSearch` gives a range for (its
 * own schema refuses the value, as with a step or `multipleOf`, or a rule names
 * it with `path`), whole numbers from the maximum down to a thousand under it,
 * and none under the minimum, until one leaves no problem at that number; if
 * none does, the last one tried stays. A number the sample leaves out (an
 * optional one, in "wide-bare") that a failing rule names is added this way, in
 * the group or list item it belongs in; a number inside a group or list the
 * sample leaves out is left alone, since that group is not there to put it in.
 * After `numberSearchLimit` values in all, it stops: the number it was trying
 * goes back to its generated value (or out again, if it was left out), and so
 * stays every number after it. Returns the paths of the numbers it did not
 * finish, in the order of the problems.
 */
function fitNumbers(schema: PropsSchema, sample: unknown): PathSegment[][] {
  const result = schema.safeParse(sample);
  if (result.success) return [];
  const unfinished: PathSegment[][] = [];
  // Each number's generated value (or that it was left out), before any search
  // of it: a rule can name a number twice, and it is searched once for each.
  const generated = new Map<string, { readonly had: boolean; readonly value: unknown }>();
  let left = numberSearchLimit;
  for (const issue of result.error.issues) {
    const path = issue.path.filter(
      (step): step is PathSegment => typeof step === "string" || typeof step === "number",
    );
    const field = describeFieldAt(schema, path);
    const range = field && numberSearch(field);
    const container = range && containerAt(sample, path);
    const key = path.at(-1);
    if (!range || !container || key === undefined) continue;
    const id = JSON.stringify(path);
    const before = generated.get(id) ?? {
      had: Object.hasOwn(container, key),
      value: container[key],
    };
    generated.set(id, before);
    let finished = range.high < range.low;
    for (let value = range.high; value >= range.low && left > 0; value -= 1) {
      left -= 1;
      container[key] = value;
      const retry = schema.safeParse(sample);
      finished =
        value === range.low ||
        retry.success ||
        !retry.error.issues.some((other) => samePath(other.path, path));
      if (finished) break;
    }
    if (finished) continue;
    if (before.had) container[key] = before.value;
    else delete container[key];
    if (!unfinished.some((other) => samePath(other, path))) unfinished.push(path);
  }
  return unfinished;
}

/** A generated sample and the numbers `fitNumbers` did not finish in it. */
interface Generated {
  readonly sample: unknown;
  readonly unfinished: readonly (readonly PathSegment[])[];
}

/**
 * Each sample made so far, by schema, characters and optional fields. The sample
 * depends on nothing else, and `checkBlock` asks for the same four many times
 * for each field that fails (`recordAt` in longest-check.ts), so a block whose
 * numbers make the search long pays for it once.
 */
const made = new WeakMap<PropsSchema, Map<string, Generated>>();

function generate(
  schema: PropsSchema,
  variant: LongestWordsVariant,
  optionalFields: boolean,
): Generated {
  const key = `${variant} ${String(optionalFields)}`;
  const forSchema = made.get(schema) ?? new Map<string, Generated>();
  made.set(schema, forSchema);
  const known = forSchema.get(key);
  if (known) return known;
  const sample = groupAt(describeFields(schema), variant, 0, optionalFields);
  const unfinished = fitNumbers(schema, sample);
  const entry = { sample, unfinished };
  forSchema.set(key, entry);
  return entry;
}

/**
 * A layout's content with every field at its limit: text as long as allowed,
 * every list as long as allowed, every optional field present (or, with
 * `optionalFields: false`, every one left out but a number `fitNumbers` adds),
 * in one variant's characters. Links lead to a web address and pictures show
 * the bakery fixture site's picture, so the content passes `validateSection` in
 * the site the fixtures render in. A number its schema or a rule refuses at its
 * maximum is brought down to one that passes where `fitNumbers` finds one.
 * A fresh copy at each call, which the caller may change.
 *
 * The sample knows each field's kind and limits only: a text field with a
 * pattern of its own, or a rule written with `.refine()` that no lower number
 * meets, needs the block to adjust its sample (`longest` in its fixtures;
 * `longestSampleOf` applies it). `checkBlock` says which field when one is
 * needed.
 */
export function longestWordsSample(
  schema: PropsSchema,
  variant: LongestWordsVariant,
  options: { optionalFields?: boolean } = {},
): unknown {
  return structuredClone(generate(schema, variant, options.optionalFields ?? true).sample);
}

/**
 * The numbers whose search `fitNumbers` did not finish in this sample, having
 * tried `numberSearchLimit` values in it: each left as generated. A copy at each
 * call, which the caller may change.
 */
export function unfinishedNumbers(
  schema: PropsSchema,
  variant: LongestWordsVariant,
  options: { optionalFields?: boolean } = {},
): readonly (readonly PathSegment[])[] {
  return generate(schema, variant, options.optionalFields ?? true).unfinished.map((path) => [
    ...path,
  ]);
}

/** A picture's value still to add: no file, its note of what it should show at the field's limit. */
function toAdd(value: unknown, offset: number): unknown {
  if (value === null || typeof value !== "object") return value;
  const picture: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  delete picture.assetId;
  return { ...picture, wanted: longestText(limits.imageWanted, "wide", offset) };
}

/** A picture's change, given its value and its count (1 for the first picture found). */
type PictureChange = (value: unknown, count: number) => unknown;

/** Every picture in `value` (a group's or a list's fields, at any depth) changed by `change`. */
function changePictures(
  fields: readonly FieldDescription[],
  value: unknown,
  change: PictureChange,
  found: { count: number },
): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const out: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  for (const field of fields) {
    if (field.key === null || !Object.hasOwn(out, field.key)) continue;
    out[field.key] = changeField(field, out[field.key], change, found);
  }
  return out;
}

function changeField(
  field: FieldDescription,
  value: unknown,
  change: PictureChange,
  found: { count: number },
): unknown {
  if (field.kind === "image") {
    found.count += 1;
    return change(value, found.count);
  }
  if (field.kind === "group") return changePictures(field.fields ?? [], value, change, found);
  if (field.kind === "list" && field.item && Array.isArray(value)) {
    const item = field.item;
    return value.map((entry) => changeField(item, entry, change, found));
  }
  return value;
}

/** A copy of `sample` with every picture changed, or `undefined` when it holds none. */
function withPicturesChanged(schema: PropsSchema, sample: unknown, change: PictureChange): unknown {
  const found = { count: 0 };
  const changed = changePictures(describeFields(schema), sample, change, found);
  return found.count === 0 ? undefined : changed;
}

/**
 * A longest-words sample with every picture in it still to add: no file, and
 * its note of what it should show as long as the field allows, in unbroken wide
 * letters, which only builder markup draws (a placeholder holding the note). A
 * copy; `undefined` when the sample holds no picture. Everything else is left as
 * it is, so a sample a block's `longest` hook adjusted stays adjusted.
 */
export function longestWithPicturesToAdd(schema: PropsSchema, sample: unknown): unknown {
  return withPicturesChanged(schema, sample, toAdd);
}

/**
 * A longest-words sample with every picture's file swapped for `assetId`, a
 * picture whose file the sample's context fails to load, its words kept: in
 * the builder, each picture is drawn as the panel for a file that failed,
 * holding its description. A copy; `undefined` when the sample holds no picture.
 */
export function longestWithFilesThatFail(
  schema: PropsSchema,
  sample: unknown,
  assetId: string,
): unknown {
  return withPicturesChanged(schema, sample, (value) =>
    value === null || typeof value !== "object" ? value : { ...value, assetId },
  );
}
