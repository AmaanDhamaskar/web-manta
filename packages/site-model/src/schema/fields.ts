// Reading labels, help text and the kind of every field back from a schema.
// The properties panel chooses a control from a field's kind, the catalogue given
// to the AI describes each block with it, and validation messages name a field by
// its label (docs/site-model.md, "Labels and help text").

import * as z from "zod";

import { fieldMeta, type FieldMeta } from "./labels";
import { limits } from "./limits";
import type { Path, PathSegment } from "./path";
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
}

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
    checks.push(...((current.def as { checks?: z.core.$ZodCheck[] }).checks ?? []));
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
 * Whether `core` parses with exactly the shared object schema's own fields: an
 * object with the same keys, each holding the identical schema, and the same
 * handling of unknown keys. A copy made by `field()`, `.refine()` or
 * `.exactOptional()` keeps them; a schema that only claims to come from the
 * shared one (Zod's `clone(…, { parent: true })` with other fields, a custom
 * schema whose parent is set to it) does not.
 */
function parsesAs(core: z.ZodType, shared: z.ZodObject): boolean {
  if (!(core instanceof z.ZodObject)) return false;
  const own = core.def.shape as Record<string, unknown>;
  const theirs = shared.def.shape as Record<string, unknown>;
  const keys = Object.keys(theirs);
  return (
    core.def.catchall === shared.def.catchall &&
    Object.keys(own).length === keys.length &&
    keys.every((key) => Object.hasOwn(own, key) && own[key] === theirs[key])
  );
}

/**
 * The shared value a schema is, if it truly is one. The registry's mark is only
 * a claim (a schema inherits it from the one it was copied from); a link or a
 * picture must also parse with the shared schema's own fields, and formatted
 * text must be text, whose checks are then judged like any text's.
 */
function sharedKind(core: z.ZodType, meta: FieldMeta): FieldKind | undefined {
  if (meta.kind === "link" && parsesAs(core, linkSchema)) return "link";
  if (meta.kind === "image" && parsesAs(core, imageSchema)) return "image";
  if (meta.kind === "richText" && core instanceof z.ZodString) return "richText";
  return undefined;
}

function kindOf(core: z.ZodType, meta: FieldMeta): FieldKind {
  const shared = sharedKind(core, meta);
  if (shared) return shared;
  // By type, not class: a string format such as z.email() is not a ZodString.
  if (core.def.type === "string") return meta.multiline ? "longText" : "text";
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
  for (const check of array.def.checks ?? []) {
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

function describe(
  schema: z.ZodType,
  key: string | null,
  path: Path,
  depth: number,
  budget: Budget,
): FieldDescription {
  const { core, optional, meta } = unwrap(schema);
  budget.left -= 1;
  const cut = depth > maxSchemaDepth || budget.left < 0;
  const kind = cut ? "unsupported" : kindOf(core, meta);
  const description: FieldDescription = { key, path, kind, optional };
  if (meta.label !== undefined) description.label = meta.label;
  if (meta.help !== undefined) description.help = meta.help;

  if (
    (kind === "text" || kind === "longText" || kind === "richText") &&
    core instanceof z.ZodString
  ) {
    if (core.minLength !== null) description.minLength = core.minLength;
    if (core.maxLength !== null) description.maxLength = core.maxLength;
  } else if (kind === "number" && core instanceof z.ZodNumber) {
    if (core.minValue !== null && Number.isFinite(core.minValue)) description.min = core.minValue;
    if (core.maxValue !== null && Number.isFinite(core.maxValue)) description.max = core.maxValue;
    description.integer = core.isInt;
  } else if (kind === "choice" && core instanceof z.ZodEnum) {
    description.options = core.options.map((value) => {
      const text = String(value);
      return { value: text, label: meta.options?.[text] ?? text };
    });
  } else if (kind === "group" && core instanceof z.ZodObject) {
    description.fields = shapeEntries(core).map(([childKey, child]) =>
      describe(child, childKey, [...path, childKey], depth + 1, budget),
    );
  } else if (kind === "list" && core instanceof z.ZodArray) {
    Object.assign(description, itemBounds(core));
    description.item = describe(core.element as z.ZodType, null, [], depth + 1, budget);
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

/** One step down a schema, or undefined where the schema has no such step. */
function step(schema: z.ZodType, segment: PathSegment): z.ZodType | undefined {
  const { core } = unwrap(schema);
  if (core instanceof z.ZodObject) {
    if (typeof segment !== "string" || !Object.hasOwn(core.shape, segment)) return undefined;
    return (core.shape as Record<string, z.ZodType>)[segment];
  }
  if (core instanceof z.ZodArray) {
    return typeof segment === "number" ? (core.element as z.ZodType) : undefined;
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
  return describe(last, typeof key === "string" ? key : null, [...path], 0, {
    left: limits.schemaFields + 1,
  });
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
  kind === "text" || kind === "longText" || kind === "richText"
    ? "text"
    : kind === "number" || kind === "list"
      ? kind
      : "other";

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

/** Why a check stops a field from being stored exactly as written, or from failing in plain words; null if it is allowed. */
function judgeCheck(check: z.core.$ZodCheck, kind: FieldKind): string | null {
  const def = check._zod.def as {
    check?: string;
    format?: string;
    inclusive?: boolean;
    type?: string;
    error?: unknown;
  };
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
  if (def.check === "string_format" && def.format !== "regex") {
    // Of Zod's string formats only the web-address one changes the text it reads;
    // the others only refuse, but are still off the allow-list.
    const changes = def.format === "url" ? ", which changes the text as Zod reads it" : "";
    return `is a format check (${String(def.format)})${changes}; for a web address, email address or phone number use the shared link value (linkSchema), otherwise use .regex()`;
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
 * - the shared `linkSchema`, `imageSchema` and `richTextSchema` (with `.max()`);
 * - `.exactOptional()`, and `.refine()` with a message, on any of these;
 * - and every field labelled, with help text (a list's item needs only a label).
 *
 * Everything else is reported with a reason: plain `.optional()`, defaults, null,
 * fallbacks, read-only and required-again wrappers, transforms, rewriting checks
 * (`.trim()`, `.toLowerCase()`…), coercion, string formats (`.url()`, `z.email()`…),
 * strict bounds (`.positive()`, `.lt()`), `.superRefine()`, rules without a
 * message, unions, literals, records, any other kind, any check kind it does not
 * know, more than 16 levels, and more than `limits.schemaFields` fields.
 * `packages/blocks` runs it on every layout; `validateSection` refuses at run time
 * anything that slips through and changes a value.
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
    const { core, unsupported, checks, meta } = unwrap(current);
    for (const wrapper of unsupported) problems.push({ where: here, problem: `uses ${wrapper}` });
    if ((core.def as { coerce?: boolean }).coerce === true) {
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
    const kind = kindOf(core, meta);
    if (kind === "unsupported") {
      problems.push({ where: here, problem: unsupportedReason(core) });
      return;
    }
    for (const check of checks) {
      const problem = judgeCheck(check, kind);
      if (problem) problems.push({ where: here, problem });
    }
    if (kind === "link" || kind === "image") return;
    if (checkingKind(kind) === "text" && core instanceof z.ZodString && core.maxLength === null) {
      problems.push({ where: here, problem: "has no upper limit on its length; use .max()" });
    }
    if (core instanceof z.ZodEnum) {
      for (const value of core.options) {
        if (meta.options?.[String(value)] === undefined) {
          problems.push({
            where: here,
            problem: `has no label for the choice "${String(value)}"; use choice() to label every value`,
          });
        }
      }
    }
    if (core instanceof z.ZodObject) {
      if (!(core.def.catchall instanceof z.ZodNever)) {
        problems.push({
          where: here,
          problem: "accepts keys it does not name; use z.strictObject()",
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
