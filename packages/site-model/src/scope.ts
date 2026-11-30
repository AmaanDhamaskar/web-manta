// What an AI edit may change (docs/site-model.md, "Scope and locality"): a
// section, the shared header or footer, a page, or the whole site. An operation
// is inside a scope when every node `touches` says it changes is inside it, so
// the answer needs nothing but the node references.

import * as z from "zod";

import { pageIdSchema, sectionIdSchema } from "./ids";
import { opError, type OpError } from "./ops/errors";
import { findPage, findSection, pageName, slotName } from "./ops/locate";
import { sharedSlotSchema, type SharedSlot } from "./ops/schema";
import { touches, type NodeRef } from "./ops/touches";
import { readExactly } from "./schema/problems";
import { fail, ok, type Result } from "./schema/result";
import type { Site } from "./schema/site";

/**
 * What was selected: the whole site, one page, one section (of a page, or the
 * shared header or footer by its current id), or the shared header or footer by
 * its place. A replaced header gets a new id, so the editor names a selected
 * header or footer by its place (`shared`), which still means the same slot
 * after a replacement; a `section` scope naming the shared section's current id
 * means the same as its place.
 */
export const scopeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("site") }),
  z.strictObject({ kind: z.literal("page"), pageId: pageIdSchema }),
  z.strictObject({ kind: z.literal("section"), sectionId: sectionIdSchema }),
  z.strictObject({ kind: z.literal("shared"), slot: sharedSlotSchema }),
]);
export type Scope = z.infer<typeof scopeSchema>;

/**
 * Whether an operation stays inside a scope. When it does not, `outside` lists
 * the nodes it would change outside the scope (in the order `touches` gives them)
 * and `message` says so in plain words, for the owner and the AI's repair loop.
 */
export type ScopeAnswer = { within: true } | { within: false; outside: NodeRef[]; message: string };

/** A scope resolved against a site: a shared section is always its slot. */
type Resolved =
  | { kind: "site" }
  | { kind: "page"; pageId: string; words: string }
  | { kind: "section"; sectionId: string }
  | { kind: "slot"; slot: SharedSlot };

function resolve(scope: Scope, site: Site): Result<Resolved, OpError> {
  switch (scope.kind) {
    case "site":
      return ok({ kind: "site" });
    case "shared":
      return ok({ kind: "slot", slot: scope.slot });
    case "page": {
      const found = findPage(site, scope.pageId);
      if (!found) {
        return fail(
          opError(
            "unknown-node",
            "The page you selected isn't in your site any more, so nothing was changed. Select a page and try again.",
            [],
            { kind: "page", id: scope.pageId },
          ),
        );
      }
      return ok({ kind: "page", pageId: scope.pageId, words: pageName(found.page) });
    }
    case "section": {
      const found = findSection(site, scope.sectionId);
      if (!found) {
        return fail(
          opError(
            "unknown-node",
            "The section you selected isn't in your site any more, so nothing was changed. Select a section and try again.",
            [],
            { kind: "section", id: scope.sectionId },
          ),
        );
      }
      return ok(
        found.shared === undefined
          ? { kind: "section", sectionId: scope.sectionId }
          : { kind: "slot", slot: found.shared },
      );
    }
  }
}

/** Whether one node is inside a resolved scope. */
function inside(ref: NodeRef, scope: Resolved): boolean {
  switch (scope.kind) {
    case "site":
      return true;
    case "page":
      // The page itself (its address, name, description and list of sections),
      // its sections and the details to check in them.
      return ref.kind === "page"
        ? ref.pageId === scope.pageId
        : (ref.kind === "section" || ref.kind === "fact") && ref.place === scope.pageId;
    case "section":
      // The section and the details to check in it; never its page.
      return (ref.kind === "section" || ref.kind === "fact") && ref.sectionId === scope.sectionId;
    case "slot":
      // Whatever section is in that slot, before and after a replacement, and the
      // details to check in it.
      return (ref.kind === "section" || ref.kind === "fact") && ref.place === scope.slot;
  }
}

/** What the scope is called in a message. */
function scopeWords(scope: Resolved): string {
  switch (scope.kind) {
    case "site":
      return "your site";
    case "page":
      return scope.words;
    case "section":
      return "the section you selected";
    case "slot":
      return slotName(scope.slot);
  }
}

const unreadableScope =
  "What you selected couldn't be read because of a fault in the builder, not anything you did, so nothing was changed. Select what you want changed and ask again.";

/**
 * Whether `op` changes only what `scope` covers in `site`:
 * - a **site** scope covers everything;
 * - a **page** scope covers the page (its address, name, description and list of
 *   sections: adding, removing, moving within it and copying its sections), its
 *   sections and the details to check in them; not the site's list of pages (so
 *   not adding, removing or moving a page), not another page (so not moving a
 *   section to it), and not the shared header or footer;
 * - a **section** scope covers the section (its content, its layout, hiding it)
 *   and the details to check in it (flagging them; confirming is the owner's
 *   alone and refused for the AI when applied); not its page, so not removing,
 *   moving or copying it;
 * - a **shared** scope, or a section scope naming the current header or footer,
 *   covers whatever section is in that slot (replacing it included) and the
 *   details to check in it.
 * The site's name and language, the brief, the look and the pictures are outside
 * every scope but the site.
 *
 * It runs `touches`, so an operation that cannot be read, or that names a node
 * the site does not have, gives the error `touches` gives; a scope naming a page
 * or section the site does not have gives `unknown-node`, and a scope that is
 * not one gives `fault`. It checks nothing else: an operation inside its scope
 * may still be refused when applied. Never throws, and changes nothing.
 */
export function isWithinScope(op: unknown, scope: Scope, site: Site): Result<ScopeAnswer, OpError> {
  try {
    const read = readExactly(scopeSchema, scope, "change", "save");
    if (!read.ok) return fail(opError("fault", unreadableScope));
    const resolved = resolve(read.value.read as Scope, site);
    if (!resolved.ok) return resolved;
    const touched = touches(op, site);
    if (!touched.ok) return touched;
    const outside = touched.value.filter((ref) => !inside(ref, resolved.value));
    if (outside.length === 0) return ok({ within: true });
    const words = scopeWords(resolved.value);
    return ok({
      within: false,
      outside,
      message: `This change reaches beyond ${words}, so it wasn't made. Change only ${words}, or ask for a change to the whole site.`,
    });
  } catch {
    return fail(opError("fault", unreadableScope));
  }
}
