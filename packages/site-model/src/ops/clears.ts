// What an owner's edit clears. A detail to check says the owner hasn't confirmed
// something the AI wrote; when the owner writes that text themselves, the flag
// has done its job. `applyOp` never clears a detail because of who made a change
// (an accepted operation does the same thing whoever sends it, so undo and redo
// replay exactly): `applyTransaction` (history/) asks `clearedAfter`, the same
// rule as this function, after each of an owner's edits, and adds the
// `confirmFact` operations it returns to the transaction as operations of their own.

import type { BlockRegistry } from "../registry";
import { pathStartsWith, type Path } from "../schema/path";
import { fail, ok, type Result } from "../schema/result";
import type { Site } from "../schema/site";
import { dispatch } from "./apply";
import { faultError, type OpError } from "./errors";
import { readOp } from "./read-op";
import type { Op, OpOf } from "./schema";

/**
 * The part of a section an operation writes over, if it writes text a person
 * could have been asked to check: `setProp` writes over its path (the field, or
 * everything inside it), and `setLayout` with new content over the whole content.
 * Adding, removing or moving entries, and a layout change that keeps what the
 * layouts share, rewrite nothing that was there.
 */
function writtenOver(op: Op): { sectionId: string; path: Path } | undefined {
  switch (op.type) {
    case "setProp":
      return { sectionId: op.sectionId, path: op.path };
    case "setLayout":
      return op.props === undefined ? undefined : { sectionId: op.sectionId, path: [] };
    default:
      return undefined;
  }
}

/**
 * The `confirmFact` operations for the details an edit clears, given the
 * operation (read) and the site just after it: the details still there at or
 * under what it wrote over, in the order the site lists them. `factsClearedBy`
 * is this after applying the operation; a transaction, which has just applied
 * it, asks this directly instead of applying it a second time.
 */
export function clearedAfter(op: Op, after: Site): OpOf<"confirmFact">[] {
  const over = writtenOver(op);
  if (over === undefined) return [];
  // The details still there after the edit (none of them moved: only list
  // operations move details), at or under what it wrote over.
  return after.unconfirmed
    .filter((fact) => fact.sectionId === over.sectionId && pathStartsWith(fact.path, over.path))
    .map((fact) => ({ type: "confirmFact" as const, factId: fact.id }));
}

/**
 * The `confirmFact` operations for the details to check an owner's edit clears,
 * in the order they are listed in the site, given the operation and the site
 * before it. An edit clears the details **at or under** the part of the section it
 * writes over (a value written at a detail's place, or at a group or entry that
 * holds it). An edit **inside** a detail's value (one entry of a list that is
 * flagged as a whole) or **beside** it clears nothing: the rest of the value is
 * still unconfirmed. A detail the operation itself removes is not listed: it is
 * already gone. Adding, removing or moving entries, a layout change that keeps
 * what the layouts share, and every operation outside a section clear nothing.
 *
 * Applied after the edit, the operations confirm exactly those details; their
 * inverses put them back. Pure and deterministic; never throws. An operation
 * applying would refuse gives the same error. A `ReadOperation` is used as it
 * was read.
 */
export function factsClearedBy(
  op: unknown,
  site: Site,
  registry: BlockRegistry,
): Result<OpOf<"confirmFact">[], OpError> {
  try {
    const read = readOp(op);
    if (!read.ok) return read;
    const applied = dispatch(site, read.value, { registry, actor: "owner" });
    if (!applied.ok) return applied;
    return ok(clearedAfter(read.value, applied.value.site));
  } catch {
    return fail(faultError());
  }
}
