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
 * A choice between fixed values, each with the label a person sees, in the order
 * given: `choice({ left: "Left", centre: "Centre" }, { label, help })`.
 */
export function choice<const Options extends Readonly<Record<string, string>>>(
  options: Options,
  text: FieldText,
): z.ZodEnum<{ [Value in keyof Options & string]: Value }> {
  const values = Object.keys(options) as [keyof Options & string, ...(keyof Options & string)[]];
  const schema = z.enum(values) as unknown as z.ZodEnum<{
    [Value in keyof Options & string]: Value;
  }>;
  fieldMeta.add(schema, { label: text.label, help: text.help, options: { ...options } });
  return schema;
}

/**
 * A copy of the label, help text and other notes registered on this exact schema
 * (or on the schema it was copied from). Wrappers such as `.optional()` are not
 * looked through; `describeFields` does that.
 */
export function readFieldMeta(schema: z.ZodType): FieldMeta {
  const meta = fieldMeta.get(schema) ?? {};
  return meta.options ? { ...meta, options: { ...meta.options } } : { ...meta };
}

/**
 * The JSON Schema of `schema`, with every field's label, help text and kind
 * carried as extra keywords (`label`, `help`, `kind`, `multiline`, `options`).
 * For the catalogue given to the AI, which needs a schema it can read.
 */
export const toLabelledJsonSchema = (schema: z.ZodType): z.core.JSONSchema.BaseSchema =>
  z.toJSONSchema(schema, { metadata: fieldMeta });
