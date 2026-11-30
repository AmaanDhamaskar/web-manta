// Reading labels, help text and the kind of every field back from a schema.
// The properties panel chooses a control from a field's kind, the catalogue given
// to the AI describes each block with it, and validation messages name a field by
// its label (docs/site-model.md, "Labels and help text").

import * as z from "zod";

import { emailAddressSchema, webAddressSchema } from "./addresses";
import { fieldMeta, freshStart, type FieldMeta } from "./labels";
import { limits } from "./limits";
import { getAtPath, type Path, type PathLookup, type PathSegment } from "./path";
import { imageSchema, linkSchema } from "./values";

/**
 * How many levels of groups and lists the readers follow: as many as a `Path`
 * can address. A schema that nests deeper (or refers to itself) is cut off there
 * rather than exhausting the stack.
 */
const maxSchemaDepth = limits.pathDepth;

/** What a generic panel needs to choose a control. */
export type FieldKind =
  | "text"
  | "longText"
  | "richText"
  | "choice"
  | "toggle"
  | "number"
  | "link"
  | "image"
  | "webAddress"
  | "emailAddress"
  | "group"
  | "list"
  | "unsupported";

export interface FieldDescription {
  /** The property name, or null for the item of a list. */
  key: string | null;
  /**
   * Where the field is: from the root of the schema described, or, inside a list's
   * `item`, from the item.
   */
  path: Path;
  label?: string;
  help?: string;
  kind: FieldKind;
  /** The field may be left out. */
  optional: boolean;
  /** Text kinds: the fewest and most characters. */
  minLength?: number;
  maxLength?: number;
  /** Numbers: the smallest and largest value, and whether it must be whole. */
  min?: number;
  max?: number;
  integer?: boolean;
  /** Choices, in order, with the label a person sees for each. */
  options?: { value: string; label: string }[];
  /** Groups: the fields inside. */
  fields?: FieldDescription[];
  /** Lists: the fewest and most items, and what one item is. */
  minItems?: number;
  maxItems?: number;
  item?: FieldDescription;
  /**
   * A list's item, and an optional field: the value a new one starts with (what
   * "Add an item" adds, or what switching the field on fills in). A fresh copy for
   * every description, which the caller may change freely.
   */
  start?: unknown;
}

/**
 * A schema's definition as Zod itself reads it. Zod parses with the definition it
 * was given when the schema was built, which nothing outside can reach;
 * `_zod.def` is its documented reference to that same object (in Zod 4.6.7's
 * types, "Schema definition", not marked internal), and the one Zod's own clone
 * and checks read. The classic `.def` is a second, writable reference beside it.
 */
const defOf = (schema: z.core.$ZodType): z.core.$ZodTypeDef => schema._zod.def;

/** A schema with its wrappers taken off, and what the wrappers said. */
interface Unwrapped {
  core: z.ZodType;
  optional: boolean;
  /**
   * Why the wrappers stop the field from being stored exactly as written: a plain
   * optional (use `.exactOptional()`), a default, null, a fallback, a read-only or
   * required-again wrapper, a transform.
   */
  unsupported: string[];
  /** The checks on every level, wrappers included, and the core itself if it is one (a format). */
  checks: z.core.$ZodCheck[];
  meta: FieldMeta;
  /** A transform was crossed: the core reads the input, and what comes after it reads its output. */
  piped: boolean;
}

function unwrap(schema: z.ZodType): Unwrapped {
  const metas: FieldMeta[] = [];
  const unsupported: string[] = [];
  const checks: z.core.$ZodCheck[] = [];
  let optional = false;
  let piped = false;
  let current: z.ZodType = schema;
  for (;;) {
    metas.push(fieldMeta.get(current) ?? {});
    checks.push(...(defOf(current).checks ?? []));
    if (current instanceof z.ZodExactOptional) {
      optional = true;
      current = current.unwrap() as z.ZodType;
    } else if (current instanceof z.ZodOptional) {
      optional = true;
      unsupported.push(
        "a plain optional, which can hold an explicit empty value; use .exactOptional()",
      );
      current = current.unwrap() as z.ZodType;
    } else if (current instanceof z.ZodDefault || current instanceof z.ZodPrefault) {
      unsupported.push("a default value; use the block's defaults for starting values");
      current = current.unwrap() as z.ZodType;
    } else if (current instanceof z.ZodNullable) {
      unsupported.push("an empty (null) value; use .exactOptional()");
      current = current.unwrap() as z.ZodType;
    } else if (current instanceof z.ZodCatch) {
      unsupported.push(
        "a fallback value, which replaces what was written; use .refine() with a message to refuse a bad value instead",
      );
      current = current.unwrap() as z.ZodType;
    } else if (current instanceof z.ZodReadonly) {
      unsupported.push(
        "a read-only wrapper, which freezes the value it returns; use the field without .readonly()",
      );
      current = current.unwrap() as z.ZodType;
    } else if (current instanceof z.ZodNonOptional) {
      unsupported.push(
        "a required-again wrapper (.nonoptional()); use the field without .exactOptional() to make it required",
      );
      current = current.unwrap() as z.ZodType;
    } else if (current instanceof z.ZodPipe) {
      unsupported.push(
        "a transform, which changes the value as it is read; use .refine() with a message to check the value instead",
      );
      piped = true;
      current = current.in as z.ZodType;
    } else {
      break;
    }
  }
  if (current._zod.traits.has("$ZodCheck")) checks.push(current as unknown as z.core.$ZodCheck);
  // The outermost wrapper speaks last: a label on `field(x).exactOptional()`'s inner
  // schema and one on `field(x.exactOptional())` both count, and the outer one wins.
  const meta = metas.reduceRight<FieldMeta>((merged, own) => ({ ...merged, ...own }), {});
  return { core: current, optional, unsupported, checks, meta, piped };
}

/**
 * The label `choice()` gave one value, if it gave one: an own key of the labels
 * only, so a value such as "constructor" is not labelled by what every object
 * inherits.
 */
const choiceLabel = (meta: FieldMeta, value: string): string | undefined =>
  meta.options !== undefined && Object.hasOwn(meta.options, value)
    ? meta.options[value]
    : undefined;

/**
 * A choice's values in the order `choice()` was given them. Zod's enum keeps
 * values that look like whole numbers in number order, so the order comes from
 * the labels; a value the enum has that the order does not name (an enum narrowed
 * or widened after `choice()`) keeps its place after those it names.
 */
function choiceOrder(core: z.ZodEnum, meta: FieldMeta): string[] {
  const values = core.options.map(String);
  const written = (meta.order ?? []).filter((value) => values.includes(value));
  return [...written, ...values.filter((value) => !written.includes(value))];
}

/** The definition of an object schema, as Zod reads it. */
const objectDefOf = (object: z.ZodObject): z.core.$ZodObjectDef => object._zod.def;

/** The checks a schema's definition holds, as Zod reads them. */
const checksOf = (schema: z.core.$ZodType): readonly z.core.$ZodCheck[] =>
  defOf(schema).checks ?? [];

/**
 * Whether `core` runs every rule the shared schema runs: the shared schema's own
 * checks, the identical objects, first and in order. A copy made by `field()`,
 * `.max()` or `.refine()` keeps them and may add its own after them, which are
 * judged like any field's.
 */
function startsWithChecksOf(core: z.ZodType, shared: z.ZodType): boolean {
  const own = checksOf(core);
  return checksOf(shared).every((check, index) => own[index] === check);
}

/**
 * Whether `core` parses with exactly the shared object schema's own fields: an
 * object with the same keys (every own key, symbols included, since Zod 4.6.7
 * parses symbol keys of a shape too; each enumerable exactly where the shared
 * one's is, since Zod skips a key that is not), each holding the identical schema
 * as a plain value (not a getter, which could answer differently when Zod reads
 * it), the same handling of unknown keys, and the shared schema's own rules (the
 * picture's rule about decoration). A copy made by `field()`, `.refine()` or
 * `.exactOptional()` keeps them; a schema that only claims to come from the shared
 * one (Zod's `clone(…, { parent: true })` with other fields or without its rules,
 * a custom schema whose parent is set to it) does not.
 */
function parsesAs(core: z.ZodType, shared: z.ZodObject): boolean {
  if (!(core instanceof z.ZodObject)) return false;
  const own = objectDefOf(core);
  const theirs = objectDefOf(shared);
  const ownShape = own.shape as object;
  const theirShape = theirs.shape as object;
  const keys = Reflect.ownKeys(ownShape);
  return (
    startsWithChecksOf(core, shared) &&
    own.catchall === theirs.catchall &&
    keys.length === Reflect.ownKeys(theirShape).length &&
    keys.every((key) => {
      const mine = Object.getOwnPropertyDescriptor(ownShape, key);
      const original = Object.getOwnPropertyDescriptor(theirShape, key);
      // A getter's descriptor has no value, so it never matches.
      return (
        mine !== undefined &&
        original !== undefined &&
        mine.value === original.value &&
        mine.enumerable === original.enumerable
      );
    })
  );
}

/**
 * Whether `core` parses as the shared text schema: a `z.string()` that does not
 * convert other kinds of value (coercion) and runs the shared schema's own checks
 * first (the identical objects, read from the definition Zod parses with). Checks
 * added after them are judged like any text's.
 */
const parsesAsText = (core: z.ZodType, shared: z.ZodString): boolean =>
  core instanceof z.ZodString &&
  (defOf(core) as { coerce?: boolean }).coerce !== true &&
  startsWithChecksOf(core, shared);

/** The shared text values whose own checks are not judged, by kind. */
const sharedText = { webAddress: webAddressSchema, emailAddress: emailAddressSchema } as const;

/**
 * The shared value a schema is, if it truly is one. The registry's mark is only
 * a claim (a schema inherits it from the one it was copied from); a link or a
 * picture must also parse with the shared schema's own fields and rules, a web or
 * email address must run the shared schema's own checks, and formatted text must
 * be text, whose checks are then judged like any text's.
 */
function sharedKind(core: z.ZodType, meta: FieldMeta): FieldKind | undefined {
  if (meta.kind === "link" && parsesAs(core, linkSchema)) return "link";
  if (meta.kind === "image" && parsesAs(core, imageSchema)) return "image";
  if (meta.kind === "webAddress" && parsesAsText(core, webAddressSchema)) return "webAddress";
  if (meta.kind === "emailAddress" && parsesAsText(core, emailAddressSchema)) {
    return "emailAddress";
  }
  if (meta.kind === "richText" && core instanceof z.ZodString) return "richText";
  return undefined;
}

/** Whether a field of this kind holds text, so its lengths and text checks apply. */
const isTextKind = (kind: FieldKind): boolean =>
  kind === "text" ||
  kind === "longText" ||
  kind === "richText" ||
  kind === "webAddress" ||
  kind === "emailAddress";

function kindOf(core: z.ZodType, meta: FieldMeta): FieldKind {
  const shared = sharedKind(core, meta);
  if (shared) return shared;
  // By type, not class: a string format such as z.email() is not a ZodString.
  // findFieldProblems refuses every text field that is not one.
  if (defOf(core).type === "string") return meta.multiline ? "longText" : "text";
  if (core instanceof z.ZodEnum) return "choice";
  if (core instanceof z.ZodBoolean) return "toggle";
  if (core instanceof z.ZodNumber) return "number";
  if (core instanceof z.ZodObject) return "group";
  if (core instanceof z.ZodArray) return "list";
  return "unsupported";
}

/** The fields of an object schema, in order. */
const shapeEntries = (object: z.ZodObject): [string, z.ZodType][] =>
  Object.keys(object.shape).map((key) => [key, object.shape[key] as z.ZodType]);

/** The fewest and most items an array schema allows, read from its checks. */
function itemBounds(array: z.ZodArray): { minItems?: number; maxItems?: number } {
  const bounds: { minItems?: number; maxItems?: number } = {};
  for (const check of defOf(array).checks ?? []) {
    const def = check._zod.def as { check?: string; minimum?: unknown; maximum?: unknown };
    if (def.check === "min_length" && typeof def.minimum === "number") {
      bounds.minItems = Math.max(bounds.minItems ?? 0, def.minimum);
    }
    if (def.check === "max_length" && typeof def.maximum === "number") {
      bounds.maxItems = Math.min(bounds.maxItems ?? Infinity, def.maximum);
    }
  }
  return bounds;
}

/** How many more fields a reader may visit before it stops: see `limits.schemaFields`. */
interface Budget {
  left: number;
}

/**
 * A fresh copy of the starting value of a field, where a field needs one: a list's
 * item (`isItem`) or an optional field. Anywhere else a starting value is ignored.
 */
function startWhereNeeded(schema: z.ZodType, isItem: boolean): { value: unknown } | undefined {
  const { optional, meta } = unwrap(schema);
  return isItem || optional ? freshStart(meta) : undefined;
}

function describe(
  schema: z.ZodType,
  key: string | null,
  path: Path,
  depth: number,
  budget: Budget,
  isItem = false,
): FieldDescription {
  const { core, optional, meta } = unwrap(schema);
  budget.left -= 1;
  const cut = depth > maxSchemaDepth || budget.left < 0;
  const kind = cut ? "unsupported" : kindOf(core, meta);
  const description: FieldDescription = { key, path, kind, optional };
  if (meta.label !== undefined) description.label = meta.label;
  if (meta.help !== undefined) description.help = meta.help;
  const start = startWhereNeeded(schema, isItem);
  if (start) description.start = start.value;

  if (isTextKind(kind) && core instanceof z.ZodString) {
    if (core.minLength !== null) description.minLength = core.minLength;
    if (core.maxLength !== null) description.maxLength = core.maxLength;
  } else if (kind === "number" && core instanceof z.ZodNumber) {
    if (core.minValue !== null && Number.isFinite(core.minValue)) description.min = core.minValue;
    if (core.maxValue !== null && Number.isFinite(core.maxValue)) description.max = core.maxValue;
    description.integer = core.isInt;
  } else if (kind === "choice" && core instanceof z.ZodEnum) {
    description.options = choiceOrder(core, meta).map((value) => ({
      value,
      label: choiceLabel(meta, value) ?? value,
    }));
  } else if (kind === "group" && core instanceof z.ZodObject) {
    description.fields = shapeEntries(core).map(([childKey, child]) =>
      describe(child, childKey, [...path, childKey], depth + 1, budget),
    );
  } else if (kind === "list" && core instanceof z.ZodArray) {
    Object.assign(description, itemBounds(core));
    description.item = describe(core.element as z.ZodType, null, [], depth + 1, budget, true);
  }
  return description;
}

/**
 * Every field of an object schema (a block layout's properties, or any part of a
 * site), with nested groups and list items described inside their parents.
 * Link, picture and formatted text fields are leaves: a panel edits each as one value.
 * Past 16 levels, or past `limits.schemaFields` fields in all, a field is
 * described as `unsupported` and not followed further.
 */
export function describeFields(schema: z.ZodType): FieldDescription[] {
  return describe(schema, null, [], 0, { left: limits.schemaFields + 1 }).fields ?? [];
}

/**
 * Whether a path step can be a position in a list: a whole number that is not
 * negative. No upper limit here: a site's own lists hold more than a `Path` can
 * address (500 unconfirmed facts), and a problem in one is still named by its label.
 */
const isListPosition = (segment: unknown): boolean =>
  typeof segment === "number" && Number.isInteger(segment) && segment >= 0;

/**
 * One step down a schema, or undefined where the schema has no such step: a
 * property name into a group or a record, a list position into a list.
 */
function step(schema: z.ZodType, segment: PathSegment): z.ZodType | undefined {
  const { core } = unwrap(schema);
  if (core instanceof z.ZodObject) {
    if (typeof segment !== "string" || !Object.hasOwn(core.shape, segment)) return undefined;
    return (core.shape as Record<string, z.ZodType>)[segment];
  }
  if (core instanceof z.ZodArray) {
    return isListPosition(segment) ? (core.element as z.ZodType) : undefined;
  }
  if (core instanceof z.ZodRecord) {
    return typeof segment === "string" ? (core.valueType as z.ZodType) : undefined;
  }
  return undefined;
}

/**
 * The schemas along `path`, from the root (index 0) to the field itself, as far
 * as the path goes. A union (a link's target) is followed into the option where
 * the rest of the path goes furthest (the first such option, on a tie). Every step
 * counts against `limits.schemaFields`, so a union that contains itself cannot make
 * the search exponential.
 */
function schemasAlong(
  schema: z.ZodType,
  path: readonly PathSegment[],
  unionDepth = 0,
  budget: Budget = { left: limits.schemaFields },
): z.ZodType[] {
  const trail: z.ZodType[] = [schema];
  let current = schema;
  for (const [index, segment] of path.entries()) {
    budget.left -= 1;
    if (budget.left < 0) return trail;
    const { core } = unwrap(current);
    if (core instanceof z.ZodUnion) {
      if (unionDepth >= maxSchemaDepth) return trail;
      const rest = path.slice(index);
      let best: z.ZodType[] = [];
      for (const option of core.options as readonly z.ZodType[]) {
        const along = schemasAlong(option, rest, unionDepth + 1, budget);
        if (along.length > best.length) best = along;
      }
      // The option itself stands at the same place as the union; skip it.
      return [...trail, ...best.slice(1)];
    }
    const next = step(current, segment);
    if (next === undefined) return trail;
    trail.push(next);
    current = next;
  }
  return trail;
}

/** The description of the field at `path` (list positions as numbers), if the schema has one. */
export function describeFieldAt(
  schema: z.ZodType,
  path: readonly PathSegment[],
): FieldDescription | undefined {
  const trail = schemasAlong(schema, path);
  if (trail.length !== path.length + 1) return undefined;
  const last = trail[trail.length - 1];
  if (last === undefined) return undefined;
  const key = path[path.length - 1];
  return describe(
    last,
    typeof key === "string" ? key : null,
    [...path],
    0,
    { left: limits.schemaFields + 1 },
    typeof key === "number",
  );
}

/**
 * The value a new field at `path` starts with, as a fresh copy the caller may
 * change freely (no two calls share an object): for a path ending in a list
 * position (a whole number that is not negative: `-1`, `1.5` or `null` lead
 * nowhere, as in every path lookup here), the list's starting item (what "Add an
 * item" or `insertItem` adds there); for a path ending in a property name, the
 * optional field's starting value (what switching it on fills in). Not found
 * where the schema has no such field, or where the field is neither a list's
 * item nor optional. Every list and optional field of a block that
 * `createRegistry` accepted has one, and it passes the field's own schema
 * exactly as written.
 */
export function startingValueAt(schema: z.ZodType, path: readonly PathSegment[]): PathLookup {
  const trail = schemasAlong(schema, path);
  const last = trail[trail.length - 1];
  if (path.length === 0 || trail.length !== path.length + 1 || last === undefined) {
    return { found: false };
  }
  const start = startWhereNeeded(last, typeof path[path.length - 1] === "number");
  return start ? { found: true, value: start.value } : { found: false };
}

/**
 * The nearest label along `path`: the field's own if it has one, otherwise the
 * closest enclosing field's. `exact` says which.
 */
export function labelAlong(
  schema: z.ZodType,
  path: readonly PathSegment[],
): { label: string; help?: string; exact: boolean } | undefined {
  const trail = schemasAlong(schema, path);
  for (let index = trail.length - 1; index >= 0; index -= 1) {
    const at = trail[index];
    if (at === undefined) continue;
    const { meta } = unwrap(at);
    if (meta.label !== undefined) {
      const found: { label: string; help?: string; exact: boolean } = {
        label: meta.label,
        exact: index === path.length,
      };
      if (meta.help !== undefined) found.help = meta.help;
      return found;
    }
  }
  return undefined;
}

/** A limit on a value or a length, and whether the limit itself is allowed. */
export interface Bound {
  value: number;
  inclusive: boolean;
}

/** The range of each of Zod's number formats (`z.int()` is "safeint"). */
const numberFormatRanges: Readonly<Record<string, readonly [number, number]>> =
  z.core.util.NUMBER_FORMAT_RANGES;

/**
 * The bound one check sets in one direction, if it sets one there: a finite
 * number. A whole number's format (`z.int()`, `.int()`) sets its own range.
 */
function boundOfCheck(
  check: z.core.$ZodCheck,
  direction: "upper" | "lower",
  measure: "length" | "value",
): Bound | undefined {
  const def = check._zod.def as {
    check?: string;
    format?: unknown;
    maximum?: unknown;
    minimum?: unknown;
    length?: unknown;
    value?: unknown;
    inclusive?: unknown;
  };
  let value: unknown;
  let inclusive = true;
  if (measure === "length") {
    if (def.check === "length_equals") value = def.length;
    else if (def.check === (direction === "upper" ? "max_length" : "min_length")) {
      value = direction === "upper" ? def.maximum : def.minimum;
    }
  } else if (def.check === (direction === "upper" ? "less_than" : "greater_than")) {
    value = def.value;
    inclusive = def.inclusive !== false;
  } else if (
    def.check === "number_format" &&
    typeof def.format === "string" &&
    Object.hasOwn(numberFormatRanges, def.format)
  ) {
    const range = numberFormatRanges[def.format];
    value = direction === "upper" ? range?.[1] : range?.[0];
  }
  return typeof value === "number" && Number.isFinite(value) ? { value, inclusive } : undefined;
}

/** Whether `bound` lets fewer values through than `than` in that direction. */
export function isTighter(
  bound: Bound,
  than: Bound | undefined,
  direction: "upper" | "lower",
): boolean {
  if (than === undefined) return true;
  if (bound.value !== than.value) {
    return direction === "upper" ? bound.value < than.value : bound.value > than.value;
  }
  return !bound.inclusive && than.inclusive;
}

/**
 * Whether a check may not run: it carries a `when` Zod would call that is not
 * Zod's own for that kind of check, so it limits only when that `when` says so.
 */
function mayNotRun(check: z.core.$ZodCheck): boolean {
  const def = check._zod.def as { check?: string; format?: string; when?: unknown };
  return def.when ? zodsOwnWhen.get(checkKey(def))?.has(def.when) !== true : false;
}

/**
 * The options of a union that may have read the value `here`: for a
 * discriminated union, the one option whose discriminator accepts the value's own
 * tag, where exactly one does (Zod then reads that option alone); otherwise every
 * option.
 */
function optionsThatRead(union: z.ZodUnion, here: PathLookup): readonly z.ZodType[] {
  const options = union.options as readonly z.ZodType[];
  if (!(union instanceof z.ZodDiscriminatedUnion) || !here.found) return options;
  const { discriminator } = union._zod.def as { discriminator?: unknown };
  if (typeof discriminator !== "string") return options;
  const tag = getAtPath(here.value, [discriminator]);
  if (!tag.found) return options;
  const chosen = options.filter(
    (option) =>
      option._zod.propValues?.[discriminator]?.has(tag.value as z.core.util.Primitive) === true,
  );
  return chosen.length === 1 ? chosen : options;
}

/**
 * What a certain lookup found at a path: the field, certainly nothing (the schema
 * has no such place, so no value there was read), or something it cannot be sure
 * of.
 */
type CertainLookup =
  { kind: "field"; schema: z.ZodType } | { kind: "absent" } | { kind: "unknown" };

const absent: CertainLookup = { kind: "absent" };
const unknownField: CertainLookup = { kind: "unknown" };

/** The kinds of value that hold nothing inside them, so no path goes further into one. */
const leafTypes: ReadonlySet<string> = new Set([
  "string",
  "number",
  "int",
  "boolean",
  "bigint",
  "symbol",
  "null",
  "undefined",
  "void",
  "never",
  "nan",
  "date",
  "enum",
  "literal",
  "template_literal",
]);

/**
 * One step down a core that is not a union, for a certain lookup: into a group's
 * own field, a list's item or a record's entry; certainly nowhere for a key a
 * group without a catchall does not name (Zod refuses or drops it), a step a list
 * cannot take, or any step into a value with nothing inside; and unknown into
 * anything the lookup cannot see into (a key a catchall reads, a lazy schema, an
 * intersection, a tuple, a map, any other kind).
 */
function certainStep(core: z.ZodType, segment: PathSegment): CertainLookup {
  if (core instanceof z.ZodObject) {
    if (typeof segment === "string" && Object.hasOwn(core.shape, segment)) {
      return {
        kind: "field",
        schema: (core.shape as Record<string, z.ZodType>)[segment] as z.ZodType,
      };
    }
    const { catchall } = objectDefOf(core);
    return catchall === undefined || catchall instanceof z.ZodNever ? absent : unknownField;
  }
  if (core instanceof z.ZodArray) {
    return isListPosition(segment) ? { kind: "field", schema: core.element as z.ZodType } : absent;
  }
  if (core instanceof z.ZodRecord) {
    return typeof segment === "string"
      ? { kind: "field", schema: core.valueType as z.ZodType }
      : unknownField;
  }
  return leafTypes.has(defOf(core).type) ? absent : unknownField;
}

/**
 * The field at `path` in `here`, only where the path leads to one field for
 * certain: through a union, the one option that reaches the rest of the path (for
 * a discriminated union, among the options its discriminator allows for the
 * value's own tag) while every other option certainly does not; an option the
 * lookup cannot see into, or one that is itself uncertain, makes the union
 * uncertain, so there is never a guess among options. Never through a transform,
 * whose two sides read different values. Unknown past the depth and field limits
 * of the other readers.
 */
function certainFieldAt(
  schema: z.ZodType,
  path: readonly PathSegment[],
  here: PathLookup,
  unionDepth: number,
  budget: Budget,
): CertainLookup {
  let current = schema;
  let at = here;
  for (const [index, segment] of path.entries()) {
    budget.left -= 1;
    if (budget.left < 0) return unknownField;
    const { core, piped } = unwrap(current);
    if (piped) return unknownField;
    if (core instanceof z.ZodUnion) {
      if (unionDepth >= maxSchemaDepth) return unknownField;
      const rest = path.slice(index);
      const found = optionsThatRead(core, at).map((option) =>
        certainFieldAt(option, rest, at, unionDepth + 1, budget),
      );
      if (found.some((lookup) => lookup.kind === "unknown")) return unknownField;
      const fields = found.filter((lookup) => lookup.kind === "field");
      if (fields.length > 1) return unknownField;
      return fields[0] ?? absent;
    }
    const next = certainStep(core, segment);
    if (next.kind !== "field") return next;
    current = next.schema;
    at = at.found ? getAtPath(at.value, [segment]) : at;
  }
  return unwrap(current).piped ? unknownField : { kind: "field", schema: current };
}

/**
 * The tightest limit of the field at `path` in `value` (the value that was
 * parsed: `readExactly` passes its private copy, never the caller's value, whose
 * getters could answer differently), in one direction, when an issue's limit
 * (`issued`) is certainly one of that field's own: the field is
 * found for certain (`certainFieldAt`) and one of its own checks sets exactly
 * that limit. Read from every check on the field (wrappers too) that certainly
 * runs: on its length (`.max()`, `.min()`, `.length()` on text and lists) or on
 * its value (`.max()`, `.min()`, strict bounds and a whole number's own range on a
 * number). A value that fails a looser limit fails this one too, so a message
 * that names it is what the person must meet. Undefined where any of that is
 * uncertain: the message then names the issue's own limit.
 */
export function ownLimitAt(
  schema: z.ZodType,
  value: unknown,
  path: readonly PathSegment[],
  direction: "upper" | "lower",
  measure: "length" | "value",
  issued: Bound,
): Bound | undefined {
  const at = certainFieldAt(schema, path, { found: true, value }, 0, {
    left: limits.schemaFields,
  });
  if (at.kind !== "field") return undefined;
  const bounds = unwrap(at.schema).checks.flatMap((check) => {
    const bound = mayNotRun(check) ? undefined : boundOfCheck(check, direction, measure);
    return bound === undefined ? [] : [bound];
  });
  const carries = bounds.some(
    (bound) => bound.value === issued.value && bound.inclusive === issued.inclusive,
  );
  if (!carries) return undefined;
  return bounds.reduce<Bound | undefined>(
    (tightest, bound) => (isTighter(bound, tightest, direction) ? bound : tightest),
    undefined,
  );
}

export interface FieldProblem {
  /** Where, as text for a developer: "items[].title". */
  where: string;
  problem: string;
}

type CheckingKind = "text" | "number" | "list" | "other";

const checkingKind = (kind: FieldKind): CheckingKind =>
  isTextKind(kind) ? "text" : kind === "number" || kind === "list" ? kind : "other";

/**
 * The checks a field of each kind may carry, all known to leave a value as it
 * was written. A `.refine()` with a message is allowed on any kind.
 */
const allowedChecks: Record<CheckingKind, ReadonlySet<string>> = {
  text: new Set(["min_length", "max_length", "length_equals", "regex"]),
  number: new Set(["greater_than", "less_than", "multiple_of", "number_format"]),
  list: new Set(["min_length", "max_length", "length_equals"]),
  other: new Set(),
};

/**
 * Whether a check or schema was built by Zod as the given kind. Every check
 * carries its traits at run time, though Zod 4.6.7's types declare them only on
 * schemas.
 */
const hasTrait = (thing: { _zod: object }, trait: string): boolean =>
  (thing._zod as { traits?: ReadonlySet<string> }).traits?.has(trait) === true;

/** What to use instead of one of Zod's string formats: the shared value for it, where there is one. */
function formatInstead(format: string | undefined): string {
  if (format === "url") return "use the shared web address value (webAddressSchema)";
  if (format === "email") return "use the shared email address value (emailAddressSchema)";
  if (format === "e164") {
    return "use the shared link value (linkSchema) for a phone number people can call, otherwise use .regex()";
  }
  return "use .regex(), or the shared web or email address value (webAddressSchema, emailAddressSchema) for an address";
}

/**
 * A check's kind as a key: its `check`, and for a string format its format too
 * ("string_format:regex").
 */
const checkKey = (def: { check?: string; format?: string }): string =>
  def.check === "string_format" ? `string_format:${String(def.format)}` : String(def.check);

/**
 * The `when` functions Zod itself gives each kind of check this package accepts,
 * found by building every accepted kind once and reading its definition, so they
 * are compared by identity, and only on the kind of check Zod gives them to. In
 * Zod 4.6.7, of the checks the allow-list accepts, only the length checks
 * (`min_length`, `max_length`, `length_equals`: `.min()`, `.max()` and `.length()`
 * on text and on lists) carry one, the same function for all three, which runs the
 * check on any value that has a length; patterns, number bounds, whole numbers,
 * steps and `.refine()` carry none. (Zod's size checks carry another, but the
 * allow-list accepts no size check, and judges the kind of check before its
 * `when`.) Copied onto another kind of check, the length function switches the
 * check off where the value has no length (numbers, on/off, groups, pictures,
 * links); on text and lists (a `.regex()`, a `.refine()` on text or a list) the
 * check still runs, and the `when` is refused there only because it is not Zod's
 * own for that kind of check.
 */
const zodsOwnWhen: ReadonlyMap<string, ReadonlySet<unknown>> = (() => {
  const found = new Map<string, Set<unknown>>();
  const probes = [
    z
      .string()
      .min(1)
      .max(1)
      .length(1)
      .regex(/a/u)
      .refine(() => true, "Probe."),
    z.number().min(0).max(1).int().multipleOf(1),
    z.int(),
    z.array(z.never()).min(1).max(1).length(1),
    z.strictObject({}).refine(() => true, "Probe."),
  ];
  for (const schema of probes) {
    // A whole number made with z.int() is itself a check, like a string format.
    const checks = schema._zod.traits.has("$ZodCheck")
      ? [...checksOf(schema), schema as unknown as z.core.$ZodCheck]
      : checksOf(schema);
    for (const check of checks) {
      const def = check._zod.def as { check?: string; format?: string; when?: unknown };
      if (def.when === undefined) continue;
      const key = checkKey(def);
      found.set(key, (found.get(key) ?? new Set()).add(def.when));
    }
  }
  return found;
})();

/**
 * The checks whose falsy `when` is refused: every length check of a list. Zod
 * 4.6.7 calls a falsy `when` only on some of them: before parsing a list, its
 * `capSize` reads the list's leading run of length checks (by this same pattern,
 * stopping at the first check of another kind) and, for a list longer than the
 * limit of a `.max()` or `.length()` in that run, calls that check's `when`, so
 * reading fails. A `.min()`, or a length check after a check of another kind, is
 * never called that way, and Zod runs it as one with no `when`; it is refused
 * all the same, since one rule for a list's length checks is simpler to state and
 * to check, and a falsy `when` is never needed. Elsewhere Zod runs a check whose
 * `when` is falsy as one with none, and it is accepted.
 */
const calledEvenIfFalsy = (key: string, kind: FieldKind): boolean =>
  checkingKind(kind) === "list" && /_(length|size)$|_equals$/u.test(key);

/**
 * Whether a check carries a `when` Zod would act on that is not Zod's own for
 * that kind of check. Zod decides a check has one by truthiness (`if (def.when)`)
 * and then calls it, so a truthy value that is not a function makes reading fail.
 */
function hasForeignWhen(
  def: { check?: string; format?: string; when?: unknown },
  kind: FieldKind,
): boolean {
  const { when } = def;
  if (when === undefined) return false;
  const key = checkKey(def);
  if (zodsOwnWhen.get(key)?.has(when) === true) return false;
  return when ? true : calledEvenIfFalsy(key, kind);
}

/** The definition of a check, as much of it as the judgement reads. */
interface CheckDef {
  check?: string;
  format?: string;
  inclusive?: boolean;
  type?: string;
  error?: unknown;
  when?: unknown;
  minimum?: unknown;
  maximum?: unknown;
  length?: unknown;
}

/**
 * Why a check stops a field from being stored exactly as written, or from failing
 * in plain words; empty if it is allowed. The kind of check is judged first, so a
 * check this package does not accept on that kind of field is refused for what it
 * is, whatever its `when`, with that one reason; an accepted kind of check has its
 * `when` and its limit judged, each with its own reason, so a limit that cannot
 * be used is reported whatever the `when`.
 */
function judgeCheck(check: z.core.$ZodCheck, kind: FieldKind): string[] {
  const def = check._zod.def as CheckDef;
  const ofKind = judgeKindOfCheck(check, def, kind);
  if (ofKind !== null) return [ofKind];
  const reasons: string[] = [];
  // Zod runs a check with a `when` only when that function says so, whatever the
  // check is: `.max(5, { when: () => false })` limits nothing, and Zod's own length
  // `when` copied onto a number's `.max()` switches it off.
  if (hasForeignWhen(def, kind)) {
    reasons.push(
      "has a check with a when option that is not Zod's own for that check, which can stop it from running or make reading fail; use the same check without its when option",
    );
  }
  const limit = judgeLengthLimit(def, kind);
  if (limit !== null) reasons.push(limit);
  return reasons;
}

/** The method that builds each length check, as a block author writes it. */
const lengthMethod: Readonly<Record<string, string>> = {
  min_length: ".min()",
  max_length: ".max()",
  length_equals: ".length()",
};

/**
 * Whether a number can be a limit on a length: a whole number from 0 to
 * `Number.MAX_SAFE_INTEGER`. Past that, whole numbers are not exact (2^53 and
 * 2^53 + 1 are the same number), and no text or list comes near it.
 */
const isUsableLengthLimit = (limit: unknown): boolean =>
  typeof limit === "number" && Number.isSafeInteger(limit) && limit >= 0;

/**
 * Why a length check's limit cannot be used (`.max(Infinity)`, `.max(2.5)`,
 * `.min(-1)`, `.length(NaN)`, `.max(1e308)`); null for any other check, and for a
 * limit that is a whole number from 0 to `Number.MAX_SAFE_INTEGER`.
 */
function judgeLengthLimit(def: CheckDef, kind: FieldKind): string | null {
  const method = def.check === undefined ? undefined : lengthMethod[def.check];
  if (method === undefined) return null;
  const limit =
    def.check === "min_length"
      ? def.minimum
      : def.check === "max_length"
        ? def.maximum
        : def.length;
  if (isUsableLengthLimit(limit)) return null;
  const instead =
    checkingKind(kind) === "list"
      ? `a whole number of items, no more than ${limits.listItems}`
      : "a whole number of characters";
  const found =
    typeof limit === "number"
      ? `of ${String(limit)}, which is not a whole number from 0 to ${Number.MAX_SAFE_INTEGER}`
      : `that is ${notANumber(limit)}, not a number`;
  return `has a limit in ${method} ${found}; use ${method} with ${instead}`;
}

/** What a limit that is not a number is, in words a block author recognises. */
function notANumber(limit: unknown): string {
  if (typeof limit === "bigint") return `the bigint ${String(limit)}n`;
  if (typeof limit === "string") return `the text ${JSON.stringify(limit)}`;
  if (typeof limit === "boolean") return `the value ${String(limit)}`;
  if (limit === null) return "null";
  if (limit === undefined) return "missing";
  return `a value of type ${typeof limit}`;
}

/** Why a kind of check is not accepted on this kind of field; null if it is. */
function judgeKindOfCheck(check: z.core.$ZodCheck, def: CheckDef, kind: FieldKind): string | null {
  const name = def.check === "string_format" ? def.format : def.check;
  if (def.check === "overwrite") {
    return checkingKind(kind) === "text"
      ? "rewrites the value as it is read (such as trimming spaces or changing capitals); use .regex() or .refine() with a message to refuse such text instead"
      : "rewrites the value as it is read; use .refine() with a message to refuse such a value instead";
  }
  if (def.check === "custom") {
    if (def.type !== "custom") {
      return "uses .superRefine() or a check function, whose messages cannot be checked; use .refine() with a message";
    }
    return def.error === undefined
      ? "has a rule with no message of its own to show when it fails; use .refine() with a message"
      : null;
  }
  if (hasTrait(check, "$ZodCustomStringFormat")) {
    // Made with z.stringFormat(name, check), which names its format freely, "regex"
    // included, or by one of Zod's own formats built the same way (z.hex(),
    // z.hash()): only a real .regex() is accepted.
    return `is a text format this package cannot check ("${String(def.format)}"); use .regex(), or .refine() with a message`;
  }
  if (
    def.check === "string_format" &&
    (def.format !== "regex" || !hasTrait(check, "$ZodCheckRegex"))
  ) {
    // Of Zod's string formats only the web-address one changes the text it reads;
    // the others only refuse, but are still off the allow-list.
    const changes = def.format === "url" ? ", which changes the text as Zod reads it" : "";
    return `is a format check (${String(def.format)})${changes}; ${formatInstead(def.format)}`;
  }
  if ((def.check === "greater_than" || def.check === "less_than") && def.inclusive === false) {
    return "uses a strict bound (such as .positive(), .gt() or .lt()); use .min() or .max()";
  }
  if (name !== undefined && allowedChecks[checkingKind(kind)].has(name)) return null;
  return `uses a check this package does not accept (${String(name)}), which may change what was written; use .min(), .max(), .length(), .regex(), or .refine() with a message`;
}

/** Why a schema kind cannot be used in a section's content, and what to use instead. */
function unsupportedReason(core: z.ZodType): string {
  const instead =
    "use text, a number, on/off, a choice, a group, a list, or a shared link, picture or formatted text";
  if (core instanceof z.ZodUnion)
    return `is a union of kinds of value, which a panel cannot edit; ${instead}`;
  if (core instanceof z.ZodLiteral) return "is a fixed value (a literal); use a choice";
  if (core instanceof z.ZodRecord) return `is a record of named entries; use a list of groups`;
  return `is a kind of value this package does not accept (${core.type}); ${instead}`;
}

/**
 * What stops a block's property schema from being described, labelled, bounded,
 * or stored exactly as written. It is an allow-list: a field passes only if it is
 * built from what this package knows to be harmless, and anything else is
 * reported, including constructs a future Zod adds.
 *
 * Accepted:
 * - text: a string with `.min()`, `.max()` (required), `.length()` and `.regex()`;
 * - a number with `.min()`, `.max()`, `.int()`, `.step()` / `.multipleOf()`;
 * - on/off: a boolean; a choice made with `choice()` (every value labelled);
 * - a group: a strict object; a list: an array with `.max()` of at most 100;
 * - every limit of a text's or a list's `.min()`, `.max()` or `.length()` a whole
 *   number from 0 to `Number.MAX_SAFE_INTEGER`;
 * - the shared `linkSchema`, `imageSchema`, `richTextSchema` (with `.max()`),
 *   `webAddressSchema` and `emailAddressSchema`;
 * - `.exactOptional()`, and `.refine()` with a message, on any of these;
 * - every field labelled, with help text (a list's item needs only a label);
 * - and a starting value (`field(…, { start })`) on every list's item and every
 *   optional field. Whether it passes the field's schema is checked by
 *   `createRegistry`, which reads it as it reads starting content.
 *
 * Everything else is reported with a reason: plain `.optional()`, defaults, null,
 * fallbacks, read-only and required-again wrappers, transforms, rewriting checks
 * (`.trim()`, `.toLowerCase()`…), coercion, string formats (`.url()`, `z.email()`…:
 * the reason names the shared value to use) and custom ones (`z.stringFormat()`,
 * whatever it is named, and Zod's formats built the same way), any other kind of
 * text than `z.string()`, strict bounds (`.positive()`, `.lt()`), `.superRefine()`,
 * rules without a message, any check with a `when` option Zod acts on that is not
 * the one Zod itself gives that kind of check (its length checks' own, told apart
 * by identity and accepted only on a length check), a falsy `when` on any length
 * check of a list, a length limit that is not a whole number from 0 to
 * `Number.MAX_SAFE_INTEGER` (`.max(Infinity)`, `.max(2.5)`), unions, literals,
 * records, any other kind, any check kind it does not know, a field under a symbol
 * key, a whole schema that is not a group, a list's item or optional field with no
 * starting value, more than 16 levels, and more than `limits.schemaFields` fields.
 * `createRegistry` runs it on every layout and refuses a block it reports
 * anything for; `validateSection` refuses at run time anything that slips through
 * and changes a value.
 *
 * It reads a block author's schema, once, when the blocks are loaded, and does not
 * guard against the schema itself: a schema whose getter or method throws makes
 * it throw (`createRegistry` then throws too, naming the block and the layout).
 */
export function findFieldProblems(schema: z.ZodType): FieldProblem[] {
  const problems: FieldProblem[] = [];
  const budget: Budget = { left: limits.schemaFields + 1 };
  const visit = (
    current: z.ZodType,
    where: string,
    role: "root" | "field" | "item",
    depth: number,
  ) => {
    const here = where || "(the whole schema)";
    if (budget.left < 0) return;
    budget.left -= 1;
    if (budget.left < 0) {
      problems.push({
        where: "(the whole schema)",
        problem: `is too large: more than ${limits.schemaFields} fields; use fewer fields, or split the content across sections`,
      });
      return;
    }
    if (depth > maxSchemaDepth) {
      problems.push({
        where: here,
        problem: `nests more than ${maxSchemaDepth} levels deep, further than a path can reach; use a flatter structure`,
      });
      return;
    }
    const { core, unsupported, checks, meta, optional } = unwrap(current);
    for (const wrapper of unsupported) problems.push({ where: here, problem: `uses ${wrapper}` });
    // Read from the definition Zod parses with, like everything else here.
    if ((defOf(core) as { coerce?: boolean }).coerce === true) {
      problems.push({
        where: here,
        problem:
          "converts other kinds of value into this one (coercion); use the plain kind, such as z.string() or z.number()",
      });
    }
    // A list's item needs a label ("Opening time", for "Add an opening time"); its
    // help text is optional, since the list's own help explains it.
    if (role !== "root" && meta.label === undefined) {
      problems.push({
        where: here,
        problem: "has no label; use field() to give it a label and help text",
      });
    }
    if (role === "field" && meta.help === undefined) {
      problems.push({
        where: here,
        problem: "has no help text; use field() to give it a label and help text",
      });
    }
    // A new list item, and an optional field being switched on, need a value to
    // start with: the schema carries no defaults.
    if (role === "item" && meta.start === undefined) {
      problems.push({
        where: here,
        problem:
          "has no starting value for a new item; use field() with a start to give the value an added item starts with",
      });
    }
    if (role === "field" && optional && meta.start === undefined) {
      problems.push({
        where: here,
        problem:
          "is optional but has no starting value for when it is switched on; use field() with a start to give one",
      });
    }
    const kind = kindOf(core, meta);
    if (role === "root" && kind !== "group") {
      problems.push({
        where: here,
        problem:
          "is not a group of fields, so a panel cannot show it; use z.strictObject() for a layout's properties",
      });
    }
    if (kind === "unsupported") {
      problems.push({ where: here, problem: unsupportedReason(core) });
      return;
    }
    // A shared address's own checks (its format among them) are what make it the
    // shared value; any added after them are judged like any text's.
    const own: ReadonlySet<z.core.$ZodCheck> =
      kind === "webAddress" || kind === "emailAddress"
        ? new Set(checksOf(sharedText[kind]))
        : new Set();
    for (const check of checks) {
      if (own.has(check)) continue;
      for (const problem of judgeCheck(check, kind)) problems.push({ where: here, problem });
    }
    if (kind === "link" || kind === "image") return;
    if (checkingKind(kind) === "text" && !(core instanceof z.ZodString)) {
      // Text is a z.string(). A string format is itself a check, reported above
      // with its own reason; any other kind of text (one a future Zod adds) is
      // refused here, as an unknown check is.
      const asCheck = core._zod.traits.has("$ZodCheck")
        ? judgeCheck(core as unknown as z.core.$ZodCheck, kind)
        : [];
      if (asCheck.length === 0) {
        problems.push({
          where: here,
          problem: `is a kind of text this package does not know (${core.constructor.name}), so it cannot be checked; use z.string() with .max(), and .regex() or .refine() with a message for anything more`,
        });
      }
    }
    if (checkingKind(kind) === "text" && core instanceof z.ZodString && core.maxLength === null) {
      problems.push({ where: here, problem: "has no upper limit on its length; use .max()" });
    }
    if (core instanceof z.ZodEnum) {
      for (const value of core.options) {
        if (choiceLabel(meta, String(value)) === undefined) {
          problems.push({
            where: here,
            problem: `has no label for the choice "${String(value)}"; use choice() to label every value`,
          });
        }
      }
    }
    if (core instanceof z.ZodObject) {
      if (!(objectDefOf(core).catchall instanceof z.ZodNever)) {
        problems.push({
          where: here,
          problem: "accepts keys it does not name; use z.strictObject()",
        });
      }
      // Zod 4.6.7 parses a field under a symbol key too, but no panel, path or
      // label can reach it.
      if (Object.getOwnPropertySymbols(objectDefOf(core).shape).length > 0) {
        problems.push({
          where: here,
          problem: "has a field under a symbol key, which no panel or path can reach; use a name",
        });
      }
      for (const [key, child] of shapeEntries(core)) {
        visit(child, where ? `${where}.${key}` : key, "field", depth + 1);
      }
    }
    if (core instanceof z.ZodArray) {
      const { maxItems } = itemBounds(core);
      if (maxItems === undefined) {
        problems.push({
          where: here,
          problem: "has no upper limit on its number of items; use .max()",
        });
      } else if (isUsableLengthLimit(maxItems) && maxItems > limits.listItems) {
        // A limit that is not a whole number is reported with its check, above,
        // whatever that check's when.
        problems.push({
          where: here,
          problem: `allows more than ${limits.listItems} items, more than a path can address; use .max(${limits.listItems}) or less`,
        });
      }
      visit(core.element as z.ZodType, `${where}[]`, "item", depth + 1);
    }
  };
  visit(schema, "", "root", 0);
  return problems;
}

/** A starting value a block defines, and the schema it must pass. */
export interface StartingValue {
  /** Where, as text for a developer: "items[]", "items[].price", "action". */
  where: string;
  /** The field's own schema: a list's item schema, or the optional field's schema. */
  schema: z.ZodType;
  /** What `field()` kept, as it is (not a copy): for `createRegistry` to read. */
  start: unknown;
}

/**
 * Every starting value a schema defines where one is needed: on each list's item
 * and each optional field, at any depth (inside groups, list items and optional
 * groups), with the schema it must pass. Shared values are not looked inside.
 * Bounded like the other readers: 16 levels and `limits.schemaFields` fields.
 * For `createRegistry`, which reads each one with `readExactly`.
 */
export function startingValuesIn(schema: z.ZodType): StartingValue[] {
  const found: StartingValue[] = [];
  const budget: Budget = { left: limits.schemaFields + 1 };
  const visit = (current: z.ZodType, where: string, isItem: boolean, depth: number) => {
    budget.left -= 1;
    if (budget.left < 0 || depth > maxSchemaDepth) return;
    const { core, meta, optional } = unwrap(current);
    if ((isItem || optional) && meta.start !== undefined) {
      found.push({ where, schema: current, start: meta.start });
    }
    const kind = kindOf(core, meta);
    if (kind === "group" && core instanceof z.ZodObject) {
      for (const [key, child] of shapeEntries(core)) {
        visit(child, where ? `${where}.${key}` : key, false, depth + 1);
      }
    } else if (kind === "list" && core instanceof z.ZodArray) {
      visit(core.element as z.ZodType, `${where}[]`, true, depth + 1);
    }
  };
  visit(schema, "", false, 0);
  return found;
}
