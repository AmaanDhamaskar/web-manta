// Reading and changing a section's content (its properties) for the operations
// inside a section, and keeping the details to check that point into it true.
//
// The site is trusted: a section's content passed its layout's schema when it was
// stored, so it is plain data (plain objects, arrays and primitives). Only the
// content of the section an operation changes is read, never another's.

import { layoutOf, type BlockDefinition, type BlockRegistry, type PropsSchema } from "../registry";
import { labelAlong } from "../schema/fields";
import { pathStartsWith, type Path } from "../schema/path";
import { ok, type Result } from "../schema/result";
import type { Section, Site, UnconfirmedFact } from "../schema/site";
import { refuse, type OpError } from "./errors";
import type { PlacedFact } from "./facts";
import { capitalised } from "./locate";

type Plain = Record<string, unknown>;

export const isPlainObject = (value: unknown): value is Plain => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

// ---------------------------------------------------------------------------
// The block and layout of a section
// ---------------------------------------------------------------------------

/** A section's block definition and the schema of its layout. */
export interface SectionSchema {
  definition: BlockDefinition;
  schema: PropsSchema;
}

/**
 * The block and the layout schema of a section in the site, or the refusal
 * `validateSection` would give for a block or layout the registry does not have
 * (a block definition that changed after the section was stored).
 */
export function sectionSchemaOf(
  section: Section,
  registry: BlockRegistry,
  layout: string = section.layout,
  at: Path = [],
): Result<SectionSchema, OpError> {
  const definition = registry.get(section.block);
  if (definition === undefined) {
    return refuse(
      "invalid-section",
      "This kind of section isn't available. Choose another kind of section.",
      at,
    );
  }
  const found = layoutOf(definition, layout);
  if (found === undefined) {
    return refuse(
      "invalid-section",
      `“${definition.label}” doesn't have that layout. Choose one of its layouts.`,
      at,
    );
  }
  return ok({ definition, schema: found.schema });
}

// ---------------------------------------------------------------------------
// Finding a place in the content
// ---------------------------------------------------------------------------

/** What is at a path in a section's content. */
export type ContentPlace =
  /** A value is there. */
  | { kind: "present"; value: unknown }
  /** The path ends in a key of a group that the group does not have (an optional field switched off). */
  | { kind: "absent" }
  /** A step goes past the end of a list: `step` is its place in the path, `list` the list's path. */
  | { kind: "out-of-range"; step: number; list: Path; length: number }
  /** A step leads nowhere: a key a group does not have before the last step, a position in something that is not a list. */
  | { kind: "nowhere" };

/** What is at `path` inside `props`, following only plain objects and arrays. */
export function placeIn(props: unknown, path: Path): ContentPlace {
  let current = props;
  for (const [step, segment] of path.entries()) {
    const last = step === path.length - 1;
    if (typeof segment === "number") {
      if (!Array.isArray(current)) return { kind: "nowhere" };
      if (segment >= current.length) {
        return { kind: "out-of-range", step, list: path.slice(0, step), length: current.length };
      }
      current = current[segment];
    } else {
      if (!isPlainObject(current)) return { kind: "nowhere" };
      if (!Object.hasOwn(current, segment)) return last ? { kind: "absent" } : { kind: "nowhere" };
      current = current[segment];
    }
  }
  return { kind: "present", value: current };
}

/** Removes the value at a path: `replacedAt` with this in place of a value. */
export const removeValue: unique symbol = Symbol("remove");

/**
 * A copy of `root` with the value at `path` replaced by `value` (or its key
 * deleted, for `removeValue`). Only the objects and arrays on the way are copied;
 * everything else is shared with `root`. The path must lead through plain objects
 * and arrays (`placeIn` says it does): its last step may name a key the group
 * does not have yet, which is then added at the end.
 */
export function replacedAt(root: unknown, path: Path, value: unknown): unknown {
  return replaceFrom(root, path, 0, value);
}

function replaceFrom(node: unknown, path: Path, depth: number, value: unknown): unknown {
  if (depth === path.length) return value;
  const segment = path[depth];
  const last = depth === path.length - 1;
  if (Array.isArray(node) && typeof segment === "number") {
    const copy = node.slice();
    copy[segment] = replaceFrom(node[segment], path, depth + 1, value);
    return copy;
  }
  const copy: Plain = { ...(node as Plain) };
  const key = segment as string;
  if (last && value === removeValue) {
    // The copy is this function's own: deleting from it changes nothing given.
    Reflect.deleteProperty(copy, key);
  } else {
    copy[key] = replaceFrom(copy[key], path, depth + 1, value);
  }
  return copy;
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const entryCount = (count: number) => (count === 1 ? "1 entry" : `${count} entries`);

/**
 * The list at `list` named for a person: its label in quotes, or "this list"
 * when it has none of its own. `list` is a prefix of a path the operation's
 * schema accepted, so it is a path too.
 */
export function listName(schema: PropsSchema, list: Path): string {
  const name = labelAlong(schema, list);
  return name?.exact === true ? `“${name.label}”` : "this list";
}

/** The refusal for a position past the end of a list. */
export function noSuchEntry(
  schema: PropsSchema,
  list: Path,
  length: number,
  at: Path,
  orEnd: boolean,
) {
  const range = orEnd
    ? "Choose a place from the start of the list to the end."
    : "Choose an entry that's in the list.";
  return refuse(
    "out-of-range",
    `${capitalised(listName(schema, list))} has ${entryCount(length)}, so there's no such place in it. ${range}`,
    at,
  );
}

// ---------------------------------------------------------------------------
// Details to check that point into a list
// ---------------------------------------------------------------------------

/**
 * Where an entry's position goes when a list changes: its new position, or
 * `undefined` when the entry is removed. Given the position before.
 */
export type Shift = (index: number) => number | undefined;

/** Positions after an entry is inserted at `at`. */
export const insertShift =
  (at: number): Shift =>
  (index) =>
    index >= at ? index + 1 : index;

/** Positions after the entry at `at` is removed. */
export const removeShift =
  (at: number): Shift =>
  (index) =>
    index === at ? undefined : index > at ? index - 1 : index;

/** Positions after the entry at `from` is moved to `to` (its place once moved). */
export const moveShift =
  (from: number, to: number): Shift =>
  (index) => {
    if (index === from) return to;
    if (from < to && index > from && index <= to) return index - 1;
    if (to < from && index >= to && index < from) return index + 1;
    return index;
  };

/** The details to check that point into a list, after it changes. */
export interface ShiftedFacts {
  /** The site with those details moved or removed (the same site when none is). */
  site: Site;
  /** The details removed with an entry, with the places they had in the list. */
  removed: PlacedFact[];
  /** The details that point somewhere else now (as they were before), in list order. */
  moved: UnconfirmedFact[];
}

/**
 * Moves the details to check that point at or into an entry of the list at
 * `list` in section `sectionId` to follow it (`shift`), and removes those whose
 * entry is removed. A detail on the list itself, or anywhere else, is left alone.
 * Every place in the list of details is kept, so the inverse puts a removed one
 * back with `flagUnconfirmed` at the place it had.
 */
export function shiftFacts(site: Site, sectionId: string, list: Path, shift: Shift): ShiftedFacts {
  const removed: PlacedFact[] = [];
  const moved: UnconfirmedFact[] = [];
  const kept: UnconfirmedFact[] = [];
  for (const [index, fact] of site.unconfirmed.entries()) {
    const step = fact.path[list.length];
    if (
      fact.sectionId !== sectionId ||
      typeof step !== "number" ||
      !pathStartsWith(fact.path, list)
    ) {
      kept.push(fact);
      continue;
    }
    const to = shift(step);
    if (to === undefined) {
      removed.push({ fact, index });
    } else if (to === step) {
      kept.push(fact);
    } else {
      moved.push(fact);
      const path = fact.path.slice();
      path[list.length] = to;
      kept.push({ ...fact, path });
    }
  }
  return removed.length === 0 && moved.length === 0
    ? { site, removed, moved }
    : { site: { ...site, unconfirmed: kept }, removed, moved };
}
