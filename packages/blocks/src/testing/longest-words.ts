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
 * out (except a number that a failing rule names with `path`: `fitNumbers`). A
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

/** The value at `path` inside `root` set to `value` (the containers on the way exist). */
function setAt(root: unknown, path: readonly PathSegment[], value: unknown): void {
  let container = root as Record<string | number, unknown>;
  for (const step of path.slice(0, -1)) {
    container = container[step] as Record<string | number, unknown>;
  }
  const last = path.at(-1);
  if (last !== undefined) container[last] = value;
}

const samePath = (a: readonly PropertyKey[], b: readonly PathSegment[]): boolean =>
  a.length === b.length && a.every((step, index) => step === b[index]);

/**
 * The whole values `fitNumbers` tries for a number with a maximum, highest
 * first: from `Math.floor(max)` down to its minimum, or to a thousand below its
 * maximum if that is higher or it has no minimum. `undefined` for a field that
 * is not a number with a maximum. `high` is below `low` when there is none to
 * try.
 */
export function numberSearch(field: FieldDescription): { high: number; low: number } | undefined {
  if (field.kind !== "number" || field.max === undefined) return undefined;
  const lowest = field.min ?? field.max - 1000;
  return {
    high: Math.floor(field.max),
    low: Math.ceil(Math.max(lowest, field.max - 1000)),
  };
}

/**
 * A number the schema refuses, brought down to a value it takes: what the
 * description cannot say, tried against the schema itself. For each problem the
 * sample has at a number with a maximum (its own schema refuses the value, as
 * with a step or `multipleOf`, or a rule names it with `path`), whole numbers
 * from the maximum down to a thousand under it, and none under the minimum,
 * until one leaves no problem at that number; if none does, the last one tried
 * stays. A number the sample leaves out (an optional one, in "wide-bare") that a
 * failing rule names is added this way; one inside a group the sample leaves
 * out throws instead (the group is not there to put it in).
 */
function fitNumbers(schema: PropsSchema, sample: unknown): void {
  const result = schema.safeParse(sample);
  if (result.success) return;
  for (const issue of result.error.issues) {
    const path = issue.path.filter(
      (step): step is PathSegment => typeof step === "string" || typeof step === "number",
    );
    const field = describeFieldAt(schema, path);
    const range = field && numberSearch(field);
    if (!range) continue;
    for (let value = range.high; value >= range.low; value -= 1) {
      setAt(sample, path, value);
      const retry = schema.safeParse(sample);
      if (retry.success || !retry.error.issues.some((other) => samePath(other.path, path))) break;
    }
  }
}

/**
 * A layout's content with every field at its limit: text as long as allowed,
 * every list as long as allowed, every optional field present (or, with
 * `optionalFields: false`, every one left out but a number `fitNumbers` adds),
 * in one variant's characters. Links lead to a web address and pictures show
 * the bakery fixture site's picture, so the content passes `validateSection` in
 * the site the fixtures render in. A number its schema or a rule refuses at its
 * maximum is brought down to one that passes where `fitNumbers` finds one.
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
  const sample = groupAt(describeFields(schema), variant, 0, options.optionalFields ?? true);
  fitNumbers(schema, sample);
  return sample;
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
