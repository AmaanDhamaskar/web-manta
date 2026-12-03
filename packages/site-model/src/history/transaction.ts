// Applying a transaction: all of its operations or none.

import { actorSchema } from "../ops/schema";
import type { BlockRegistry } from "../registry";
import { fail, ok, type Result } from "../schema/result";
import type { Site } from "../schema/site";
import {
  faultTransactionError,
  placeWords,
  transactionError,
  type TransactionError,
} from "./errors";
import { addStep, closeState, openState, readMeta } from "./open";
import { historyLimits, type Transaction, type TransactionInput } from "./schema";

/** Whether a value is a plain object: made by a literal or `JSON.parse`, or with no prototype. */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Reads each own key of a plain object once, into a new object. Anything else
 * gives `undefined`. A getter or proxy that throws makes this throw; the caller
 * catches it.
 */
function readRecordOnce(value: unknown): Record<string, unknown> | undefined {
  if (!isPlainRecord(value)) return undefined;
  const copy: Record<string, unknown> = {};
  for (const name of Object.keys(value)) {
    if (name === "__proto__") return undefined;
    copy[name] = value[name];
  }
  return copy;
}

/** Reads each entry of a plain array once, into a new array. Anything else gives `undefined`. */
function readListOnce(value: unknown): unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return undefined;
  const keys = Object.keys(value);
  if (keys.length !== value.length || !keys.every((name, index) => name === String(index))) {
    return undefined;
  }
  const copy: unknown[] = [];
  for (let index = 0; index < keys.length; index += 1) copy.push(value[index]);
  return copy;
}

const notATransaction = (): TransactionError =>
  transactionError(
    "invalid-transaction",
    "This change couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.",
  );

/**
 * Applies a transaction to a site: all of its operations or none.
 *
 * The operations are applied in order with `applyOp`'s rules, as `actor`. For an
 * owner's transaction, each edit inside a section is followed by the
 * `confirmFact` operations for the details to check it clears (`factsClearedBy`,
 * computed on the site just before that edit within the transaction), applied
 * and stored as operations of their own; a `confirmFact` the input holds for a
 * detail that clearing already confirmed is already done and is not applied
 * again, so the stored form of a transaction, posted again, gives the same
 * transaction. An AI's transaction gets none. Each operation may be a value to
 * read or a `ReadOperation`; every value is read once.
 *
 * Then the invariants are checked on the result. A transaction may break one
 * half-way if a later operation repairs it; one that ends broken is refused
 * whole. On a site that already had problems (one read from disk), a transaction
 * is accepted when it adds none and comes back exactly when undone and redone;
 * one that would not is refused (`would-not-undo`) unless the owner confirmed it
 * can't be undone (`final`), and is then stored as final: undo stops at it. An
 * AI's transaction that takes away a detail to check while keeping its value is
 * refused (`flag-removed`).
 *
 * Returns the new site with the stored `Transaction` (the operations as applied,
 * and their inverse), or a `TransactionError` saying which operation failed and
 * why, or what problem the site would have been left with; the site given is
 * unchanged. Deterministic (the id and the time are passed in); never throws;
 * changes nothing it is given.
 */
export function applyTransaction(
  site: Site,
  input: TransactionInput,
  registry: BlockRegistry,
): Result<{ site: Site; transaction: Transaction }, TransactionError> {
  try {
    const record = readRecordOnce(input);
    if (record === undefined) return fail(notATransaction());
    const { ops: opsValue, actor: actorValue, ...metaValue } = record;
    const ops = readListOnce(opsValue);
    const actor = actorSchema.safeParse(actorValue);
    if (ops === undefined || !actor.success) return fail(notATransaction());
    if (ops.length === 0) {
      return fail(
        transactionError(
          "invalid-transaction",
          "There were no changes in this step, so nothing was changed. Try again.",
        ),
      );
    }
    if (ops.length > historyLimits.ops) {
      return fail(
        transactionError(
          "invalid-transaction",
          "This change is too big to save as one step, so nothing was changed. Make it in smaller steps.",
        ),
      );
    }
    const meta = readMeta(metaValue);
    if (!meta.ok) return meta;
    const opened = openState(site, registry, actor.data);
    if (!opened.ok) return opened;
    let state = opened.value;
    for (const op of ops) {
      const added = addStep(state, op, registry, false);
      if (!added.ok) {
        const failed = added.error;
        const message =
          ops.length === 1
            ? failed.error.message
            : `Nothing was changed: ${placeWords(failed.index, ops.length)} (${failed.does}) couldn't be made. ${failed.error.message}`;
        return fail(transactionError("op-refused", message, { failed }));
      }
      state = added.value;
    }
    const closed = closeState(state, state.steps.length, registry, meta.value);
    if (!closed.ok) return closed;
    return ok(closed.value);
  } catch {
    return fail(faultTransactionError());
  }
}
