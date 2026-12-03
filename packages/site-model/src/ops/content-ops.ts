// Inside a section: writing a value into its content (`setProp`), adding,
// removing and moving the entries of a list (`insertItem`, `removeItem`,
// `moveItem`), and changing its layout (`setLayout`). A section on a page and the
// shared header and footer are changed the same way.
//
// Each operation builds the new content from the trusted content of the one
// section it changes and the operation's private value, then checks the whole
// section against its block, layout and place with `validateSection`, so the
// result is always a section its block accepts and every problem is named by the
// field's label.
//
// Details to check follow their value: an entry that moves takes its details with
// it, and a value that goes (removed, or replaced by a starting value) takes the
// details at and under it. A value written in place of another keeps the details
// whose path still leads to a value. Nothing here clears a detail because of who
// made the change: `factsClearedBy` lists what an owner's edit clears, as
// operations of their own.

import * as z from "zod";

import {
  validateSection,
  type BlockRegistry,
  type PropsSchema,
  type SectionError,
} from "../registry";
import { describeFieldAt, startingValueAt } from "../schema/fields";
import { hasPath, pathStartsWith, pathsEqual, type Path } from "../schema/path";
import { readExactly } from "../schema/problems";
import { fail, ok, type Result } from "../schema/result";
import { copyPlain, sameValue } from "../schema/same-value";
import type { Section, Site, UnconfirmedFact } from "../schema/site";
import {
  isPlainObject,
  insertShift,
  listName,
  moveShift,
  noSuchEntry,
  placeIn,
  removeShift,
  removeValue,
  replacedAt,
  sectionSchemaOf,
  shiftFacts,
  type Shift,
} from "./content";
import { editedContentError, faultError, refuse, unknownNode, type OpError } from "./errors";
import { removeFactsWhere, restoreFacts } from "./facts";
import {
  capitalised,
  findSection,
  inserted,
  moved,
  placementOf,
  removed,
  replaceSection,
  type FoundSection,
} from "./locate";
import type { Op, OpOf } from "./schema";
import type { OpHandler, OpResult } from "./types";

/** The section named by `sectionId`, or the refusal for one the site does not have. */
function sectionFor(site: Site, sectionId: string): Result<FoundSection, OpError> {
  const found = findSection(site, sectionId);
  return found ? ok(found) : unknownNode("section", sectionId, ["sectionId"]);
}

const partWords =
  "The part of the section this change is for isn't there. It may have been removed or switched off. Choose something in the section and try again.";

const notAListWords =
  "That part of the section isn't a list, so nothing could be added, removed or moved in it. Choose a list in the section and try again.";

const noStartWords =
  "This change didn't say what to put there, and that part of the section has no starting content. Say what to put there and try again.";

/** The refusal for a part of the section that is not there. */
const noSuchPart = (sectionId: string, at: Path = ["path"]) =>
  refuse("unknown-node", partWords, at, { kind: "section", id: sectionId });

/** The section with new content, checked against its block, layout and place. */
function checked(
  found: FoundSection,
  next: Section,
  registry: BlockRegistry,
): Result<Section, SectionError> {
  return validateSection(next, registry, { placement: placementOf(found) });
}

/** A copy of the site with the found section's content replaced. */
const withContent = (site: Site, found: FoundSection, next: Section): Site =>
  replaceSection(site, found, next);

// ---------------------------------------------------------------------------
// setProp
// ---------------------------------------------------------------------------

/**
 * Whether a detail goes with a `setProp`: it is in the section, at or under the
 * path, and its value goes. Everything at and under the path goes when the value
 * is switched off (`null`) or replaced by a starting value (no `value`); with a
 * value written, a detail stays while its path still leads to a value in it.
 * `touches` lists these details. One exception is decided by `setProp` itself,
 * which reads the registry: a starting value strictly equal to the value there
 * keeps them (`touches`, which does not read the registry, still lists them: it
 * may list more than changes, never less).
 */
export const goesWithSetProp =
  (op: OpOf<"setProp">) =>
  (fact: UnconfirmedFact): boolean =>
    fact.sectionId === op.sectionId &&
    pathStartsWith(fact.path, op.path) &&
    (op.value === undefined ||
      op.value === null ||
      !hasPath(op.value, fact.path.slice(op.path.length)));

const emptyEntryWords =
  "An entry in a list can't be left empty, so nothing was changed. Remove the entry instead.";

const emptySectionWords =
  "A section can't be left with nothing in it, so nothing was changed. Remove the section instead.";

/**
 * Writes a value into a section's content: replaces what is at `path`, switches
 * an optional field on, or switches it off with `null`. With no `value`, the
 * field's starting value is written, and the details at and under the path go,
 * unless the starting value is strictly equal to the value there. The inverse
 * writes back what was there, or switches the field off again, then puts back
 * the details that went.
 */
export const setProp: OpHandler<"setProp"> = (site, op, { registry }) => {
  const found = sectionFor(site, op.sectionId);
  if (!found.ok) return found;
  const where = found.value;
  const { section } = where;
  const layout = sectionSchemaOf(section, registry);
  if (!layout.ok) return layout;
  const { schema } = layout.value;

  const place = placeIn(section.props, op.path);
  if (place.kind === "nowhere") return noSuchPart(op.sectionId);
  if (place.kind === "out-of-range") {
    return noSuchEntry(schema, place.list, place.length, ["path", place.step], false);
  }
  // A key the group does not have: only a field the layout has can be switched on.
  if (place.kind === "absent" && describeFieldAt(schema, op.path) === undefined) {
    return noSuchPart(op.sectionId);
  }
  const lastStep = op.path[op.path.length - 1];
  const before = place.kind === "present" ? { value: place.value } : undefined;

  let value: unknown;
  // A starting value strictly equal to the value there changes nothing a detail
  // is about, so the details stay, whoever sends it: otherwise one accepted
  // operation that changes no content would take a flag away.
  let keepsFacts = false;
  if (op.value === null) {
    if (op.path.length === 0) return refuse("invalid-op", emptySectionWords, ["value"]);
    if (typeof lastStep === "number") return refuse("invalid-op", emptyEntryWords, ["value"]);
    // Switching off a field that is already off changes nothing.
    if (before === undefined) {
      return ok({
        site,
        inverse: [{ type: "setProp", sectionId: op.sectionId, path: op.path, value: null }],
      });
    }
    value = removeValue;
  } else if (op.value === undefined) {
    const start = startingValueAt(schema, op.path);
    if (!start.found) return refuse("invalid-op", noStartWords, ["value"]);
    value = start.value;
    keepsFacts = before !== undefined && sameValue(before.value, value);
  } else {
    value = op.value;
  }

  const next: Section = { ...section, props: replacedAt(section.props, op.path, value) };
  const valid = checked(where, next, registry);
  if (!valid.ok) {
    // Only a value the operation gave is reported under "value": a field switched
    // off or given its starting value has nothing of the operation's to point at.
    const written = op.value === undefined || op.value === null ? undefined : op.path;
    return fail(editedContentError(valid.error, written, "value", ["path"]));
  }
  const facts = keepsFacts ? { site, removed: [] } : removeFactsWhere(site, goesWithSetProp(op));
  const back: Op =
    before === undefined
      ? { type: "setProp", sectionId: op.sectionId, path: op.path, value: null }
      : { type: "setProp", sectionId: op.sectionId, path: op.path, value: before.value };
  return ok({
    site: withContent(facts.site, where, next),
    inverse: [back, ...restoreFacts(facts.removed)],
  });
};

// ---------------------------------------------------------------------------
// The entries of a list
// ---------------------------------------------------------------------------

/** The list at `path` in a found section, with its layout schema, or the refusal. */
function listIn(
  found: FoundSection,
  path: Path,
  registry: BlockRegistry,
): Result<{ list: readonly unknown[]; schema: PropsSchema }, OpError> {
  const layout = sectionSchemaOf(found.section, registry);
  if (!layout.ok) return layout;
  const { schema } = layout.value;
  const place = placeIn(found.section.props, path);
  if (place.kind === "out-of-range") {
    return noSuchEntry(schema, place.list, place.length, ["path", place.step], false);
  }
  if (place.kind !== "present") return noSuchPart(found.section.id);
  if (!Array.isArray(place.value)) {
    return refuse("unknown-node", notAListWords, ["path"], {
      kind: "section",
      id: found.section.id,
    });
  }
  return ok({ list: place.value, schema });
}

/** Changes the list at `path` to `next` and moves the details in it by `shift`, after checking the section. */
function changeList(
  site: Site,
  found: FoundSection,
  path: Path,
  next: unknown[],
  shift: Shift,
  registry: BlockRegistry,
  explain: (error: SectionError) => OpError,
): Result<{ site: Site; removed: ReturnType<typeof shiftFacts>["removed"] }, OpError> {
  const section: Section = { ...found.section, props: replacedAt(found.section.props, path, next) };
  const valid = checked(found, section, registry);
  if (!valid.ok) return fail(explain(valid.error));
  const facts = shiftFacts(site, found.section.id, path, shift);
  return ok({ site: withContent(facts.site, found, section), removed: facts.removed });
}

/**
 * Replaces the message of a list's own limit with one that says what the change
 * was: the list is full, or cannot lose another entry.
 */
function withListMessage(
  error: OpError,
  list: Path,
  code: "too-many" | "too-few",
  message: string,
): OpError {
  const first = error.problems[0];
  if (error.field === undefined || first?.code !== code || !pathsEqual(error.field, list))
    return error;
  return { ...error, message, problems: [{ ...first, message }, ...error.problems.slice(1)] };
}

const entries = (count: number) => (count === 1 ? "1 entry" : `${count} entries`);

/**
 * Adds an entry to a list at `index` (0 to the number of entries): the value
 * given, or the list's starting entry. The details in the entries after it move
 * with them. The inverse removes it.
 */
export const insertItem: OpHandler<"insertItem"> = (site, op, { registry }) => {
  const found = sectionFor(site, op.sectionId);
  if (!found.ok) return found;
  const where = found.value;
  const listed = listIn(where, op.path, registry);
  if (!listed.ok) return listed;
  const { list, schema } = listed.value;
  if (op.index > list.length) return noSuchEntry(schema, op.path, list.length, ["index"], true);
  const entryPath: Path = [...op.path, op.index];
  let value: unknown = op.value;
  if (value === undefined) {
    const start = startingValueAt(schema, entryPath);
    if (!start.found) return refuse("invalid-op", noStartWords, ["value"]);
    value = start.value;
  }
  const full = `${capitalised(listName(schema, op.path))} already has ${entries(list.length)}, the most it can hold. Remove one before adding another.`;
  const changed = changeList(
    site,
    where,
    op.path,
    inserted(list, op.index, value),
    insertShift(op.index),
    registry,
    (error) =>
      withListMessage(
        editedContentError(error, op.value === undefined ? undefined : entryPath, "value", [
          "path",
        ]),
        op.path,
        "too-many",
        full,
      ),
  );
  if (!changed.ok) return changed;
  return ok({
    site: changed.value.site,
    inverse: [{ type: "removeItem", sectionId: op.sectionId, path: op.path, index: op.index }],
  });
};

/**
 * Removes the entry at `index` from a list, and the details to check in it; the
 * details in the entries after it move with them. The inverse puts the entry back
 * at its place, then the details at theirs.
 */
export const removeItem: OpHandler<"removeItem"> = (site, op, { registry }) => {
  const found = sectionFor(site, op.sectionId);
  if (!found.ok) return found;
  const where = found.value;
  const listed = listIn(where, op.path, registry);
  if (!listed.ok) return listed;
  const { list, schema } = listed.value;
  if (op.index >= list.length) return noSuchEntry(schema, op.path, list.length, ["index"], false);
  const least = `${capitalised(listName(schema, op.path))} needs at least ${entries(list.length)}, so this one can't be removed. Add another entry first, or change this one instead.`;
  const changed = changeList(
    site,
    where,
    op.path,
    removed(list, op.index),
    removeShift(op.index),
    registry,
    (error) =>
      withListMessage(
        editedContentError(error, undefined, "value", ["path"]),
        op.path,
        "too-few",
        least,
      ),
  );
  if (!changed.ok) return changed;
  return ok({
    site: changed.value.site,
    inverse: [
      {
        type: "insertItem",
        sectionId: op.sectionId,
        path: op.path,
        index: op.index,
        value: list[op.index],
      },
      ...restoreFacts(changed.value.removed),
    ],
  });
};

/**
 * Moves the entry at `from` to `to` (its place once moved), with the details in
 * it; the details in the entries between move with theirs. Moving an entry to
 * where it is changes nothing. The inverse moves it back.
 */
export const moveItem: OpHandler<"moveItem"> = (site, op, { registry }) => {
  const found = sectionFor(site, op.sectionId);
  if (!found.ok) return found;
  const where = found.value;
  const listed = listIn(where, op.path, registry);
  if (!listed.ok) return listed;
  const { list, schema } = listed.value;
  if (op.from >= list.length) return noSuchEntry(schema, op.path, list.length, ["from"], false);
  if (op.to >= list.length) return noSuchEntry(schema, op.path, list.length, ["to"], false);
  const inverse: Op[] = [
    { type: "moveItem", sectionId: op.sectionId, path: op.path, from: op.to, to: op.from },
  ];
  if (op.from === op.to) return ok({ site, inverse });
  const changed = changeList(
    site,
    where,
    op.path,
    moved(list, op.from, op.to),
    moveShift(op.from, op.to),
    registry,
    (error) => editedContentError(error, undefined, "value", ["path"]),
  );
  if (!changed.ok) return changed;
  return ok({ site: changed.value.site, inverse });
};

// ---------------------------------------------------------------------------
// setLayout
// ---------------------------------------------------------------------------

/** Whether a field of a layout's schema may be left out. */
const isOptional = (schema: z.ZodType): boolean => schema instanceof z.ZodExactOptional;

/**
 * The content of a section in a new layout, from what it holds now: each field of
 * the new layout whose key the old layout also has keeps its value if the value
 * passes the new field (an optional field left out stays left out); every other
 * field takes the new layout's starting content (`defaults()`), as a private copy,
 * or stays out where that leaves it out. `kept` lists the keys whose value was
 * kept.
 */
function contentInLayout(
  props: unknown,
  oldSchema: PropsSchema | undefined,
  newSchema: PropsSchema,
  starting: Record<string, unknown>,
): { props: Record<string, unknown>; kept: Set<string> } {
  const old = isPlainObject(props) ? props : {};
  const oldShape: Record<string, unknown> = oldSchema?.shape ?? {};
  const newShape = newSchema.shape as Record<string, z.ZodType>;
  const next: Record<string, unknown> = {};
  const kept = new Set<string>();
  for (const key of Object.keys(newShape)) {
    const field = newShape[key] as z.ZodType;
    if (Object.hasOwn(oldShape, key)) {
      if (!Object.hasOwn(old, key)) {
        if (isOptional(field)) continue;
      } else if (readExactly(field, old[key], "section", "save").ok) {
        next[key] = old[key];
        kept.add(key);
        continue;
      }
    }
    if (Object.hasOwn(starting, key)) next[key] = starting[key];
  }
  return { props: next, kept };
}

/**
 * Whether a detail goes with a `setLayout` that gives the new content (`props`):
 * it is in the section and its path no longer leads to a value. `touches` lists
 * the same details.
 */
export const goesWithNewContent =
  (sectionId: string, props: unknown) =>
  (fact: UnconfirmedFact): boolean =>
    fact.sectionId === sectionId && !hasPath(props, fact.path);

/**
 * Changes a section's layout. Without `props`, what the two layouts share is kept
 * (`contentInLayout`) and the details under every other field go; setting the
 * layout a section already has changes nothing. With `props`, that is the new
 * content, and the details whose path no longer leads to a value go. The inverse
 * gives back the old layout with the old content exactly, then the details.
 */
export const setLayout: OpHandler<"setLayout"> = (site, op, { registry }): OpResult => {
  const found = sectionFor(site, op.sectionId);
  if (!found.ok) return found;
  const where = found.value;
  const { section } = where;
  const target = sectionSchemaOf(section, registry, op.layout, ["layout"]);
  if (!target.ok) return target;
  const back: Op = {
    type: "setLayout",
    sectionId: op.sectionId,
    layout: section.layout,
    props: section.props,
  };

  let props: unknown;
  let goes: (fact: UnconfirmedFact) => boolean;
  if (op.props !== undefined) {
    props = op.props;
    goes = goesWithNewContent(op.sectionId, props);
  } else {
    if (op.layout === section.layout) {
      return ok({
        site,
        inverse: [{ type: "setLayout", sectionId: op.sectionId, layout: op.layout }],
      });
    }
    const current = sectionSchemaOf(section, registry);
    const starting = copyPlain(target.value.definition.defaults(op.layout));
    if (!starting.ok || !isPlainObject(starting.value)) return fail(faultError(["layout"]));
    const made = contentInLayout(
      section.props,
      current.ok ? current.value.schema : undefined,
      target.value.schema,
      starting.value,
    );
    props = made.props;
    goes = (fact) =>
      fact.sectionId === op.sectionId &&
      (fact.path.length === 0 || !made.kept.has(String(fact.path[0])));
  }

  const next: Section = { ...section, layout: op.layout, props };
  const valid = checked(where, next, registry);
  if (!valid.ok) {
    return fail(
      editedContentError(valid.error, op.props === undefined ? undefined : [], "props", ["layout"]),
    );
  }
  const facts = removeFactsWhere(site, goes);
  return ok({
    site: withContent(facts.site, where, next),
    inverse: [back, ...restoreFacts(facts.removed)],
  });
};
