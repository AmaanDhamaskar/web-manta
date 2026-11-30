// What a transaction, an undo, a redo or bringing back a version can fail with.
// One error type, for the owner and for the AI's repair loop alike: a message in
// plain sentences (what happened, then what to do), and as data beside it which
// operation failed (its place in the transaction and a few words naming what it
// does) with `applyOp`'s error, or the problems the site would have been left
// with. Whatever failed, nothing was changed: the site given is returned as it was.

import type { InvariantCode, InvariantProblem } from "../invariants";
import { ordinal } from "../invariants";
import type { OpError } from "../ops/errors";
import type { Problem } from "../schema/problems";

export type TransactionErrorCode =
  /** What describes the transaction is not shaped like one: its id, time, label, or its list of operations. */
  | "invalid-transaction"
  /** An operation was refused: `failed` says which, and why. */
  | "op-refused"
  /** It would leave the site with a problem (`problems`). */
  | "leaves-problems"
  /** On a site that already has problems: it would add one (`problems` lists those it adds). */
  | "adds-problems"
  /** The AI took away a detail to check but kept its value. */
  | "flag-removed"
  /** An undo or redo cannot be made: what it would bring back no longer fits (`failed` or `problems`). */
  | "cannot-undo"
  | "cannot-redo"
  /** There is nothing to undo, or nothing to redo. */
  | "nothing-to-undo"
  | "nothing-to-redo"
  /**
   * On a site with problems: the change could not be undone afterwards (what it
   * touches cannot be put back by any operation). The owner may make it anyway
   * by confirming it can't be undone (`final`).
   */
  | "would-not-undo"
  /** A version that cannot be brought back as it is (`problems`), or that is another site's. */
  | "version-unfit"
  /** The site is already the same as the version. */
  | "no-change"
  /** An open transaction with no operations to keep. */
  | "empty"
  /** The site cannot be read as a site: nothing can change it until it can be opened. */
  | "unreadable-site"
  /** The log does not fit together (an undo of something that was not the last change). */
  | "damaged-history"
  /** Something unexpected: a fault in the builder, not anyone's doing. */
  | "fault";

/** The operation that failed: where it is in the transaction, and what it does. */
export interface FailedOp {
  /** Its place among the transaction's operations, counting from 0. */
  index: number;
  /** A few words naming what it does: "removing the page “About us”". */
  does: string;
  /** Why `applyOp` refused it. */
  error: OpError;
}

export interface TransactionError {
  code: TransactionErrorCode;
  /** For the owner and the AI's repair loop: what happened, then what to do. No ids, no code words. */
  message: string;
  /** The operation that failed, for `op-refused`, `flag-removed` and a refused undo or redo. */
  failed?: FailedOp;
  /** What the site would have been left with (`leaves-problems`, `adds-problems`, `version-unfit`, a refused undo or redo). */
  problems: InvariantProblem[];
  /** For `invalid-transaction`: the problems in what describes it, each with its path. */
  input?: Problem[];
}

export const transactionError = (
  code: TransactionErrorCode,
  message: string,
  extra: Partial<Pick<TransactionError, "failed" | "problems" | "input">> = {},
): TransactionError => {
  const error: TransactionError = { code, message, problems: extra.problems ?? [] };
  if (extra.failed !== undefined) error.failed = extra.failed;
  if (extra.input !== undefined) error.input = extra.input;
  return error;
};

export const faultTransactionError = (): TransactionError =>
  transactionError(
    "fault",
    "This change couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.",
  );

/** "change 3 of 5" style words for an operation's place, for a transaction of more than one. */
export const placeWords = (index: number, total: number): string =>
  total === 1 ? "the change" : `the ${ordinal(index + 1)} of its ${total} changes`;

/** "There is 1 more problem." / "There are 3 more problems." */
export function moreProblems(count: number): string {
  if (count <= 0) return "";
  return count === 1 ? " There is 1 more problem." : ` There are ${count} more problems.`;
}

const problemWords: Record<InvariantCode, string> = {
  "invalid-site": "parts the builder couldn't read",
  "id-taken": "two parts the builder can't tell apart",
  "slug-taken": "two pages with the same address",
  "no-home-page": "no home page",
  "several-home-pages": "more than one home page",
  "unknown-font": "a font the builder doesn't offer any more",
  "invalid-section": "a section that doesn't fit the builder's sections any more",
  "unknown-block": "a section of a kind the builder doesn't have any more",
  "unknown-layout": "a section in a layout the builder doesn't have any more",
  "wrong-placement": "a section in a place it can't go",
  "invalid-props": "a section whose content doesn't fit it any more",
  "broken-link": "a link to a page or section that isn't there",
  "link-to-shared": "a link to the top or bottom of every page, which can't be linked to",
  "missing-picture": "a picture whose file isn't there",
  "fact-section-missing": "a detail to check about a section that isn't there",
  "fact-path-missing": "a detail to check about something that isn't there",
  "fact-whole-section": "a detail to check about a whole section",
  "fact-repeated": "two details to check about the same thing",
  "more-problems": "more problems than can be listed",
  fault: "something the builder couldn't check",
};

/**
 * What a problem is, in a few plain words and without advice: for a message
 * about something the person cannot change directly (a saved version, a change
 * that couldn't be undone), where the full check's own advice would not apply.
 */
export const problemWordsOf = (problem: InvariantProblem | undefined): string =>
  problem === undefined ? "something that needs fixing" : problemWords[problem.code];
