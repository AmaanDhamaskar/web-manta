// Plain-language labels and help text on schema fields. One source feeds the
// properties panel, the catalogue given to the AI, and the wording of validation
// messages (docs/site-model.md, "Labels and help text").
//
// The text lives in a Zod registry of this package's own, keyed by schema
// instance. `field` labels a copy of the schema, so a shared schema (a link, a
// picture) can carry a different label at every place it is used. A copy keeps
// what its original had (Zod registries look through a copy to its original), so
// the label of a field survives `.max()`, `.refine()` and the like, and a copy of
// the shared link schema is still known to be a link.

import * as z from "zod";

/** The shared value types a block builds its fields from. */
export type ValueKind = "link" | "image" | "richText";

/** What a person sees for one field. */
export interface FieldText {
  /** A short name: "Heading", "Button", "Main colour". */
  label: string;
  /** One or two sentences: what the field is for, and how to fill it in. */
  help: string;
}

export interface FieldMeta {
  label?: string;
  help?: string;
  /** Set on the shared value schemas (`linkSchema`, `imageSchema`, `richTextSchema`). */
  kind?: ValueKind;
  /** A text field meant for more than one line. */
  multiline?: boolean;
  /** For a choice: the label shown for each value. */
  options?: Readonly<Record<string, string>>;
  /**
   * For a choice: its values in the order a person sees them, as written. Zod's
   * enum, like any object, puts values that look like whole numbers first and in
   * number order; `describeFields` lists the choices in this order instead.
   */
  order?: readonly string[];
}

/**
 * The registry that holds every label and help text. It stays inside this
 * package: anything that could add to it could relabel every use of a shared
 * schema, or wipe every label. Others read through `readFieldMeta` and
 * `toLabelledJsonSchema`.
 */
export const fieldMeta = z.registry<FieldMeta>();

/**
 * A copy of `schema` carrying a label and help text. Pass `multiline: true` for a
 * text field meant for more than one line. Any other key in `text` is ignored.
 */
export function field<T extends z.ZodType>(
  schema: T,
  text: FieldText & { multiline?: boolean },
): T {
  const copy = schema.clone();
  // Only these keys: the kind that marks a shared value is set by this package's
  // own shared schemas alone, never through `field`.
  const meta: FieldMeta = { label: text.label, help: text.help };
  if (text.multiline !== undefined) meta.multiline = text.multiline;
  fieldMeta.add(copy, meta);
  return copy;
}

/**
 * Whether JavaScript moves `key` to the front of an object's keys, in number
 * order, whatever order it was written in: a whole number written the plain way
 * ("0", "3", "12"), below 2³² − 1. "01", "-1" and "1.5" keep their place.
 */
const isIndexKey = (key: string): boolean => {
  const number = Number(key);
  return Number.isInteger(number) && number >= 0 && number < 2 ** 32 - 1 && String(number) === key;
};

/** A choice's values and labels, as a list of pairs, in the order a person sees them. */
export type ChoicePairs = readonly (readonly [value: string, label: string])[];

/**
 * A choice between fixed values, each with the label a person sees, in the order
 * given: `choice({ left: "Left", centre: "Centre" }, { label, help })`.
 *
 * JavaScript puts the keys of an object that look like whole numbers ("1", "30")
 * first and in number order, so an object cannot keep their order as written.
 * Such a choice is listed as pairs instead, which keep it:
 * `choice([["30", "Half an hour"], ["5", "Five minutes"]], { label, help })`.
 * An object with such a key, a value listed twice and an empty list throw: they
 * are mistakes in a block definition, found when it is loaded.
 */
export function choice<const Pairs extends ChoicePairs>(
  options: Pairs,
  text: FieldText,
): z.ZodEnum<{ [Value in Pairs[number][0]]: Value }>;
export function choice<const Options extends Readonly<Record<string, string>>>(
  options: Options,
  text: FieldText,
): z.ZodEnum<{ [Value in keyof Options & string]: Value }>;
export function choice(
  options: ChoicePairs | Readonly<Record<string, string>>,
  text: FieldText,
): z.ZodEnum {
  let pairs: ChoicePairs;
  if (Array.isArray(options)) {
    pairs = options as ChoicePairs;
  } else {
    const record = options as Readonly<Record<string, string>>;
    const moved = Object.keys(record).filter(isIndexKey);
    if (moved.length > 0) {
      throw new Error(
        `choice(): the values ${moved.map((value) => `"${value}"`).join(", ")} look like whole numbers, so JavaScript has already put them in number order. List the choices as pairs to keep the order you mean: choice([["${moved[0] ?? "1"}", "…"], …], { label, help }).`,
      );
    }
    pairs = Object.entries(record);
  }
  const values = pairs.map(([value]) => value);
  if (values.length === 0) throw new Error("choice(): there are no choices; list at least one.");
  const repeated = values.find((value, index) => values.indexOf(value) !== index);
  if (repeated !== undefined) throw new Error(`choice(): the value "${repeated}" is listed twice.`);
  const schema = z.enum(values as [string, ...string[]]);
  fieldMeta.add(schema, {
    label: text.label,
    help: text.help,
    options: Object.fromEntries(pairs),
    order: values,
  });
  return schema;
}

/**
 * A copy of the label, help text and other notes registered on this exact schema
 * (or on the schema it was copied from). Wrappers such as `.optional()` are not
 * looked through; `describeFields` does that.
 */
export function readFieldMeta(schema: z.ZodType): FieldMeta {
  const meta = fieldMeta.get(schema) ?? {};
  const copy: FieldMeta = { ...meta };
  if (meta.options) copy.options = { ...meta.options };
  if (meta.order) copy.order = [...meta.order];
  return copy;
}

/**
 * The JSON Schema of `schema`, with every field's label, help text and kind
 * carried as extra keywords (`label`, `help`, `kind`, `multiline`, `options`,
 * `order`).
 * For the catalogue given to the AI, which needs a schema it can read.
 */
export const toLabelledJsonSchema = (schema: z.ZodType): z.core.JSONSchema.BaseSchema =>
  z.toJSONSchema(schema, { metadata: fieldMeta });
