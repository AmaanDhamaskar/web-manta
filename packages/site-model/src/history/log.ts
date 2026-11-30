// Undo and redo in a log that is never rewritten.
//
// The log is every stored transaction, oldest first. Undo appends a transaction
// that replays the inverse of the last change still in effect; redo appends one
// that replays the inverse of the last undo. What undo and redo would do next
// (the cursor) is worked out from the log alone, by walking it with two stacks:
//
//   - a change or a version brought back is in effect: it goes on the done stack,
//     and the redo stack is emptied (a new change ends the redo side; what was
//     undone stays in the log, nothing is lost from it, but redo no longer
//     reaches it);
//   - an undo takes the top of the done stack (it must be the transaction it
//     undoes) and puts the undo on the redo stack;
//   - a redo takes the top of the redo stack (it must be the undo it undoes) and
//     puts the redo on the done stack, so the next undo replays the redo's
//     inverse: undoing an undo is redo, and undoing a redo undoes the change
//     again, never a third thing;
//   - a change or a restore the owner made knowing it can't be undone (`final`)
//     empties both stacks: undo stops at it.
//
// Undo and redo replay as the owner and add nothing (no `confirmFact` for what
// an edit clears, no rule about the AI's flags): what they replay was accepted
// when it was made, and must rebuild a site exactly whoever made it.

import type { TransactionId } from "../ids";
import type { InvariantProblem } from "../invariants";
import type { BlockRegistry } from "../registry";
import { readExactly } from "../schema/problems";
import { fail, ok, type Result } from "../schema/result";
import type { Site } from "../schema/site";
import {
  faultTransactionError,
  problemWordsOf,
  transactionError,
  type FailedOp,
  type TransactionError,
} from "./errors";
import { describedWrongly, replayOps, undoable } from "./open";
import { stampSchema, transactionSchema, type Stamp, type Transaction } from "./schema";

/** One step undo or redo would take: the transaction whose inverse it would replay, and its label. */
export interface CursorStep {
  transactionId: TransactionId;
  /** The label of the change it is about, as the top bar shows it: "Undo: Changed the heading". */
  label: string;
}

/** What undo and redo would do next. A side with nothing to do is left out. */
export interface HistoryCursor {
  undo?: CursorStep;
  redo?: CursorStep;
}

interface Stacks {
  done: Transaction[];
  redo: Transaction[];
  /** Every id in the log. */
  ids: Set<string>;
}

const damaged = (): TransactionError =>
  transactionError(
    "damaged-history",
    "Undo isn't available right now, because the list of your changes couldn't be read. Your site itself is fine, and you can keep working.",
  );

/** Walks the log into its two stacks, or says it does not fit together. */
function stacksOf(log: readonly Transaction[]): Result<Stacks, TransactionError> {
  if (!Array.isArray(log)) return fail(damaged());
  let done: Transaction[] = [];
  let redo: Transaction[] = [];
  const ids = new Set<string>();
  for (const transaction of log as readonly unknown[]) {
    if (typeof transaction !== "object" || transaction === null) return fail(damaged());
    const entry = transaction as Transaction;
    if (typeof entry.id !== "string" || ids.has(entry.id)) return fail(damaged());
    ids.add(entry.id);
    switch (entry.kind) {
      case "change":
      case "restore":
        if (entry.final === true) {
          done = [];
        } else {
          done.push(entry);
        }
        redo = [];
        break;
      case "undo":
      case "redo": {
        const undoes: unknown = entry.undoes;
        const from = entry.kind === "undo" ? done : redo;
        if (typeof undoes !== "string" || from.at(-1)?.id !== undoes) return fail(damaged());
        from.pop();
        (entry.kind === "undo" ? redo : done).push(entry);
        break;
      }
      default:
        return fail(damaged());
    }
  }
  return ok({ done, redo, ids });
}

const stepOf = (transaction: Transaction | undefined): CursorStep | undefined =>
  transaction === undefined
    ? undefined
    : { transactionId: transaction.id, label: transaction.label };

/**
 * What undo and redo would do next, from the log alone (oldest first): the
 * transaction each would replay the inverse of, with the label to show. Fails
 * with `damaged-history` for a log that does not fit together (an undo of
 * something that was not the last change in effect, a redo of something that
 * was not the last undo, an id twice). Never throws.
 */
export function historyCursor(
  log: readonly Transaction[],
): Result<HistoryCursor, TransactionError> {
  try {
    const stacks = stacksOf(log);
    if (!stacks.ok) return stacks;
    const cursor: HistoryCursor = {};
    const undo = stepOf(stacks.value.done.at(-1));
    const redo = stepOf(stacks.value.redo.at(-1));
    if (undo !== undefined) cursor.undo = undo;
    if (redo !== undefined) cursor.redo = redo;
    return ok(cursor);
  } catch {
    return fail(damaged());
  }
}

function readStamp(stamp: unknown, ids: ReadonlySet<string>): Result<Stamp, TransactionError> {
  const read = readExactly(stampSchema, stamp, "change", "save");
  if (!read.ok) return fail(describedWrongly(read.error));
  const value = read.value.read as Stamp;
  if (ids.has(value.id)) {
    return fail(
      transactionError(
        "invalid-transaction",
        "This couldn't be saved because the builder gave it a name the history already has, not because of anything you did. Nothing was changed. Try again.",
      ),
    );
  }
  return ok(value);
}

/**
 * The words for an undo or redo that cannot be made: what no longer fits, in
 * plain words, and what the person can do. The refused operation's own advice
 * is left out: it is about a change the person did not ask for.
 */
function cannotReplay(
  code: "cannot-undo" | "cannot-redo",
  label: string,
  failed: FailedOp | undefined,
  problems: InvariantProblem[],
): TransactionError {
  const what = code === "cannot-undo" ? "undone" : "redone";
  const why =
    failed !== undefined
      ? `it would mean ${failed.does}, which no longer fits your site`
      : problems.length > 0
        ? `it would bring back ${problemWordsOf(problems[0])}`
        : "it wouldn't come back exactly as it was";
  return transactionError(
    code,
    `“${label}” can't be ${what}, because ${why}. Nothing was changed. You can keep working, or bring back a saved version.`,
    failed !== undefined ? { failed, problems } : { problems },
  );
}

type Replay = Result<{ site: Site; transaction: Transaction }, TransactionError>;

function replayStep(
  site: Site,
  target: Transaction,
  registry: BlockRegistry,
  stamp: Stamp,
  kind: "undo" | "redo",
): Replay {
  const code = kind === "undo" ? "cannot-undo" : "cannot-redo";
  const replayed = replayOps(site, target.inverse, registry, target.startedWithProblems === true);
  if (!replayed.ok) {
    if (replayed.unreadable === true) {
      return fail(
        transactionError(
          "unreadable-site",
          "Your site can't be changed right now, because it couldn't be opened properly. Nothing was changed. Reload the page; if that doesn't help, bring back a saved version.",
        ),
      );
    }
    return fail(cannotReplay(code, target.label, replayed.failed, replayed.problems));
  }
  // From a site with problems, the undo or redo must itself come back exactly.
  if (replayed.startedWithProblems && !undoable(site, replayed.site, replayed.inverse, registry)) {
    return fail(cannotReplay(code, target.label, undefined, []));
  }
  const transaction: Extract<Transaction, { kind: "undo" | "redo" }> = {
    id: stamp.id,
    at: stamp.at,
    actor: "owner",
    kind,
    label: target.label,
    undoes: target.id,
    ops: replayed.ops,
    inverse: replayed.inverse,
  };
  if (replayed.startedWithProblems) transaction.startedWithProblems = true;
  if (replayed.endProblems.length > 0) transaction.endsWithProblems = true;
  return ok({ site: replayed.site, transaction });
}

/**
 * Undoes the last change still in effect: appends nothing itself, but returns
 * the site after it and the transaction to append, which replays that change's
 * inverse as the owner (`kind: "undo"`, `undoes` its id, its label). `site` is
 * the site after the whole log. Replayed operations are checked again: a section
 * brought back is checked against today's blocks, and if one no longer fits (its
 * block's definition changed since the change was made) the undo is refused
 * (`cannot-undo`) with a plain message, nothing changes, and the history stays as
 * it was: a new change, redo, or bringing back a version all still work. On a
 * whole site the result must be whole (a refusal otherwise, which with the same
 * blocks would be a fault). `nothing-to-undo` when there is nothing. Never throws.
 */
export function undo(
  site: Site,
  log: readonly Transaction[],
  registry: BlockRegistry,
  stamp: Stamp,
): Replay {
  try {
    const stacks = stacksOf(log);
    if (!stacks.ok) return stacks;
    const read = readStamp(stamp, stacks.value.ids);
    if (!read.ok) return read;
    const target = stacks.value.done.at(-1);
    if (target === undefined) {
      return fail(
        transactionError("nothing-to-undo", "There's nothing to undo. Nothing was changed."),
      );
    }
    return replayStep(site, target, registry, read.value, "undo");
  } catch {
    return fail(faultTransactionError());
  }
}

/**
 * Redoes the last undo, if nothing has changed since: returns the site after it
 * and the transaction to append, which replays that undo's inverse as the owner
 * (`kind: "redo"`, `undoes` the undo's id, the label of the change). Refused like
 * `undo` (`cannot-redo`, `nothing-to-redo`). Never throws.
 */
export function redo(
  site: Site,
  log: readonly Transaction[],
  registry: BlockRegistry,
  stamp: Stamp,
): Replay {
  try {
    const stacks = stacksOf(log);
    if (!stacks.ok) return stacks;
    const read = readStamp(stamp, stacks.value.ids);
    if (!read.ok) return read;
    const target = stacks.value.redo.at(-1);
    if (target === undefined) {
      return fail(
        transactionError("nothing-to-redo", "There's nothing to redo. Nothing was changed."),
      );
    }
    return replayStep(site, target, registry, read.value, "redo");
  } catch {
    return fail(faultTransactionError());
  }
}

/**
 * Applies a stored transaction's operations again, exactly as stored, as the
 * owner and with nothing added, and returns the site: for bringing a site
 * forward along its own log (M1-T04, after a stop between writing the log and
 * writing the site). Given the site the transaction started from, it gives
 * exactly the site that was returned with it, whatever its kind and whatever
 * today's blocks are: the rules a transaction is held to when it is made (no
 * problem added, the AI's flags, coming back when undone) were met when it was
 * accepted, so they are not asked again, and nothing about the site's problems
 * is checked here. What today's blocks make of the result is the full check's
 * to say, as for any site read from disk. It refuses only what `applyOp`
 * refuses (an operation that no longer applies) and a transaction that cannot
 * be read. Never throws.
 */
export function replayTransaction(
  site: Site,
  transaction: Transaction,
  registry: BlockRegistry,
): Result<Site, TransactionError> {
  try {
    const read = readExactly(transactionSchema, transaction, "change", "open");
    if (!read.ok) {
      return fail(
        transactionError(
          "invalid-transaction",
          "This change couldn't be applied because of a fault in the builder, not anything you did. Nothing was changed. Try again.",
          { input: read.error },
        ),
      );
    }
    const stored = read.value.read as Transaction;
    const replayed = replayOps(site, stored.ops, registry, true, false);
    if (!replayed.ok) {
      if (replayed.failed !== undefined) {
        return fail(
          transactionError("op-refused", replayed.failed.error.message, {
            failed: replayed.failed,
          }),
        );
      }
      return fail(
        transactionError(
          "unreadable-site",
          "Your site can't be changed right now, because it couldn't be opened properly. Nothing was changed. Reload the page.",
        ),
      );
    }
    return ok(replayed.site);
  } catch {
    return fail(faultTransactionError());
  }
}
