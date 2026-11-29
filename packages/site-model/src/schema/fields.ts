// Reading labels, help text and the kind of every field back from a schema.
// The properties panel chooses a control from a field's kind, the catalogue given
// to the AI describes each block with it, and validation messages name a field by
// its label (docs/site-model.md, "Labels and help text").

import * as z from "zod";

import { emailAddressSchema, webAddressSchema } from "./addresses";
import { fieldMeta, freshStart, type FieldMeta } from "./labels";
import { limits } from "./limits";
import type { Path, PathLookup, PathSegment } from "./path";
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
}

function unwrap(schema: z.ZodType): Unwrapped {
  const metas: FieldMeta[] = [];
  const unsupported: string[] = [];
  const checks: z.core.$ZodCheck[] = [];
  let optional = false;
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
      current = current.in as z.ZodType;
    } else {
      break;
    }
  }
  if (current._zod.traits.has("$ZodCheck")) checks.push(current as unknown as z.core.$ZodCheck);
  // The outermost wrapper speaks last: a label on `field(x).exactOptional()`'s inner
  // schema and one on `field(x.exactOptional())` both count, and the outer one wins.
  const meta = metas.reduceRight<FieldMeta>((merged, own) => ({ ...merged, ...own }), {});
  return { core: current, optional, unsupported, checks, meta };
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
 * optional field's starting
 * value (what switching it on fills in). Not found where the schema has no such
 * field, or where the field is neither a list's item nor optional. Every list and
 * optional field of a block that `createRegistry` accepted has one, and it passes
 * the field's own schema exactly as written.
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
 * steps and `.refine()` carry none. (Zod's size checks carry another, but no kind
 * the allow-list accepts has a size.) Copied onto any other kind of check, the
 * length function switches it off, since a number or a group has no length.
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
 * The checks whose `when` Zod calls even when it is falsy: on a list, a length
 * check before the list is parsed (Zod 4.6.7's `capSize`, which checks a list
 * longer than its limit first, matching checks by this same pattern). Elsewhere
 * Zod runs a check whose `when` is falsy as one with none.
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

/** Why a check stops a field from being stored exactly as written, or from failing in plain words; null if it is allowed. */
function judgeCheck(check: z.core.$ZodCheck, kind: FieldKind): string | null {
  const def = check._zod.def as {
    check?: string;
    format?: string;
    inclusive?: boolean;
    type?: string;
    error?: unknown;
    when?: unknown;
  };
  // Zod runs a check with a `when` only when that function says so, whatever the
  // check is: `.max(5, { when: () => false })` limits nothing, and Zod's own length
  // `when` copied onto a number's `.max()` switches it off.
  if (hasForeignWhen(def, kind)) {
    return "has a check with a when option that is not Zod's own for that check, which can stop it from running or make reading fail; use the same check without its when option";
  }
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
 * by identity and accepted only on a length check), unions, literals,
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
      const problem = judgeCheck(check, kind);
      if (problem) problems.push({ where: here, problem });
    }
    if (kind === "link" || kind === "image") return;
    if (checkingKind(kind) === "text" && !(core instanceof z.ZodString)) {
      // Text is a z.string(). A string format is itself a check, reported above
      // with its own reason; any other kind of text (one a future Zod adds) is
      // refused here, as an unknown check is.
      const asCheck = core._zod.traits.has("$ZodCheck")
        ? judgeCheck(core as unknown as z.core.$ZodCheck, kind)
        : null;
      if (asCheck === null) {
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
      } else if (maxItems > limits.listItems) {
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
