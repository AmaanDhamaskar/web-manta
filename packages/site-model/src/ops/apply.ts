// Applying an operation: read it, then hand it to the handler for its type.
//
// Adding an operation is adding its schema to `schema.ts`, a handler here, and a
// case in `touches.ts`; the type of `handlers` makes a missing handler a type
// error (docs/site-model.md, "Adding an operation").

import type { BlockRegistry } from "../registry";
import { fail, type Result } from "../schema/result";
import type { Site } from "../schema/site";
import { addAsset, confirmFact, flagUnconfirmed, removeAsset } from "./asset-ops";
import { insertItem, moveItem, removeItem, setLayout, setProp } from "./content-ops";
import { faultError, type OpError } from "./errors";
import { addPage, movePage, removePage, updatePage } from "./page-ops";
import { readOpToApply } from "./read-op";
import type { Actor, Op, OpType } from "./schema";
import {
  addSection,
  duplicateSection,
  moveSection,
  removeSection,
  replaceShared,
  setHidden,
} from "./section-ops";
import { setBrand, setBrief, setSiteLanguage, setSiteName } from "./site-ops";
import type { Applied, OpContext, OpHandler } from "./types";

const handlers: { [T in OpType]: OpHandler<T> } = {
  setSiteName,
  setSiteLanguage,
  setBrief,
  setBrand,
  addPage,
  removePage,
  movePage,
  updatePage,
  addSection,
  removeSection,
  moveSection,
  duplicateSection,
  setHidden,
  replaceShared,
  addAsset,
  removeAsset,
  flagUnconfirmed,
  confirmFact,
  setProp,
  insertItem,
  removeItem,
  moveItem,
  setLayout,
};

/** Hands a read operation to the handler for its type. */
export function dispatch(site: Site, op: Op, context: OpContext): Result<Applied, OpError> {
  // `handlers` holds the handler for each type, so the one for `op.type` takes `op`;
  // TypeScript cannot relate the two through the union by itself.
  const handler = handlers[op.type] as OpHandler<OpType>;
  return handler(site, op, context);
}

/**
 * Applies one operation to a site and returns the new site with the operations
 * that undo it (applied to the new site in order, they give back this site
 * exactly), or an `OpError` with a plain-language message.
 *
 * - **Pure.** The site given is never changed; the new one may share the parts
 *   that did not change. Nothing here reads a clock or a random source: an
 *   operation that creates a node carries its id, so the same operation on equal
 *   sites gives strictly equal results, in the browser and on the server.
 * - **The operation is read, the site is trusted.** The operation is read through
 *   the guarded readers (`readOp`), or taken from a `ReadOperation` that
 *   `readOperation` already read (copied, not read again, so the new site shares
 *   nothing with it), and each section it carries is checked
 *   against its block with `validateSection`. The site was valid when stored and
 *   is not read again: the cost follows the size of the change and the number of
 *   pages and sections, never the content of sections the operation does not carry.
 * - **The result is always shaped like a site** (it would pass `parseSite`):
 *   limits on lists, the last page, unique slugs and ids, sections valid for their
 *   block and place. Rules across nodes that a later operation in the same
 *   change may restore (links, pictures in use, one home page, fonts) are the
 *   invariants', checked after a whole transaction.
 * - **The actor** decides only what is refused, never what an accepted
 *   operation does: the AI cannot change a locked look, nor the lock, nor
 *   confirm a detail to check.
 * - **Never throws**, whatever the operation holds; anything unexpected is a
 *   `fault` error.
 */
export function applyOp(
  site: Site,
  op: unknown,
  registry: BlockRegistry,
  actor: Actor,
): Result<Applied, OpError> {
  try {
    const read = readOpToApply(op);
    if (!read.ok) return read;
    return dispatch(site, read.value, { registry, actor });
  } catch {
    return fail(faultError());
  }
}
