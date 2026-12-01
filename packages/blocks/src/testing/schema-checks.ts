// Checks on a layout's schema that every block's tests run: every field has a
// label and help text, and a full sample really is full.

import { describeFields, type FieldDescription, type PropsSchema } from "@builder/site-model";

/** Where a field is, for a message: "menu[].label". */
const fieldName = (prefix: string, field: FieldDescription): string =>
  field.key === null ? `${prefix}[]` : prefix === "" ? field.key : `${prefix}.${field.key}`;

/**
 * Every field of a schema, at any depth (a group's fields, a list's item and the
 * item's fields), with no label or no help text, by name. Empty when every field
 * has both.
 */
export function fieldsWithoutText(schema: PropsSchema): string[] {
  const missing: string[] = [];
  const visit = (fields: readonly FieldDescription[], prefix: string) => {
    for (const field of fields) {
      const name = fieldName(prefix, field);
      if (!field.label?.trim()) missing.push(`${name} has no label`);
      if (!field.help?.trim()) missing.push(`${name} has no help text`);
      if (field.fields) visit(field.fields, name);
      if (field.item) visit([field.item], name);
    }
  };
  visit(describeFields(schema), "");
  return missing;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * What a sample leaves out that a full sample must hold: every optional field
 * present and every list with at least one item, at every depth (in each item of a
 * list, and in a group). Pictures, links, formatted text and addresses are single
 * values; their own optional parts are not asked for. Empty when the sample is full.
 */
export function missingFromSample(schema: PropsSchema, sample: unknown): string[] {
  const missing: string[] = [];
  const visitGroup = (fields: readonly FieldDescription[], value: unknown, prefix: string) => {
    if (!isRecord(value)) return;
    for (const field of fields) {
      if (field.key === null) continue;
      const name = fieldName(prefix, field);
      const present = Object.hasOwn(value, field.key) ? value[field.key] : undefined;
      if (present === undefined) {
        missing.push(field.optional ? `${name} is left out` : `${name} is missing`);
      } else {
        visitValue(field, present, name);
      }
    }
  };
  const visitValue = (field: FieldDescription, value: unknown, name: string) => {
    if (field.kind === "group") visitGroup(field.fields ?? [], value, name);
    if (field.kind === "list") {
      const items: unknown[] = Array.isArray(value) ? value : [];
      if (items.length === 0) missing.push(`${name} has no item`);
      const item = field.item;
      if (item) items.forEach((entry, index) => visitValue(item, entry, `${name}[${index}]`));
    }
  };
  visitGroup(describeFields(schema), sample, "");
  return missing;
}
