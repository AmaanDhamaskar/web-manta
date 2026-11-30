// A transaction being made, one operation at a time: what the harness uses for
// an AI turn (each operation applied as the model writes it, and checked against
// a scope by the harness), and what `applyTransaction` is made of. Closing it
// checks the invariants on the result and gives the stored `Transaction`;
// stopping it keeps what was applied up to the last point where the site was
// whole, as one transaction the owner can undo.
//
// An open transaction cannot be forged: its state is in a private field that
// only this module reads, so a site cannot be closed into the history that was
// not made from the one it was opened on by `applyOp`.

import type { FactId } from "../ids";
import type { InvariantProblem } from "../invariants";
import { dispatch } from "../ops/apply";
import { clearedAfter } from "../ops/clears";
import type { OpError } from "../ops/errors";
import { readOpToApply } from "../ops/read-op";
import type { Actor, Op } from "../ops/schema";
import type { BlockRegistry } from "../registry";
import { readExactly, type Problem } from "../schema/problems";
import { fail, ok, type Result } from "../schema/result";
import { sameValue } from "../schema/same-value";
import type { Site, UnconfirmedFact } from "../schema/site";
import { describeOp, unreadableOpWords } from "./describe";
import {
  faultTransactionError,
  moreProblems,
  problemWordsOf,
  transactionError,
  type FailedOp,
  type TransactionError,
} from "./errors";
import { removedFlag } from "./flag-rule";
import {
  historyLimits,
  transactionMetaSchema,
  type Transaction,
  type TransactionMeta,
} from "./schema";
import { addedProblems, problemsAfter, problemsOf, unreadable } from "./wholeness";

/** One operation added to an open transaction, with what it brought with it. */
interface Step {
  /** The operation as applied, then the `confirmFact` operations for what an owner's edit cleared. */
  ops: readonly Op[];
  /** Gives back the site before this step, applied in order to the site after it. */
  inverse: readonly Op[];
  /** The ids of the details to check this step removed. */
  removed: readonly FactId[];
  /** The site after this step. */
  site: Site;
}

interface State {
  actor: Actor;
  start: Site;
  /** The full check's problems of `start` (empty: whole). */
  startProblems: readonly InvariantProblem[];
  steps: readonly Step[];
  /** Details this transaction's own clearing confirmed, so a `confirmFact` for one is not applied twice. */
  autoConfirmed: ReadonlySet<FactId>;
}

const key: unique symbol = Symbol("an open transaction");
let stateOf: (value: unknown) => State | undefined;

/**
 * A transaction being made. `site` is the site with every operation added so
 * far; `start` the site it was opened on; `count` how many operations were added.
 * Made by `openTransaction`, changed only by returning a new one
 * (`addOperation`), and closed by `closeTransaction` or `stopTransaction`.
 */
export class OpenTransaction {
  readonly #state: State;

  /** Made by `openTransaction` and `addOperation`. */
  constructor(made: typeof key, state: State) {
    if (made !== key) throw new TypeError("An open transaction is made by openTransaction.");
    this.#state = state;
    Object.freeze(this);
  }

  /** Who is making the changes. */
  get actor(): Actor {
    return this.#state.actor;
  }
  /** The site it was opened on. */
  get start(): Site {
    return this.#state.start;
  }
  /** The site with every operation added so far. */
  get site(): Site {
    return this.#state.steps.at(-1)?.site ?? this.#state.start;
  }
  /** How many operations were added. */
  get count(): number {
    return this.#state.steps.length;
  }

  static {
    stateOf = (value) =>
      typeof value === "object" && value !== null && #state in value ? value.#state : undefined;
  }
}

const notOpen = (): TransactionError =>
  transactionError(
    "fault",
    "This change couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Start the change again.",
  );

const cannotOpen = (): TransactionError =>
  transactionError(
    "unreadable-site",
    "Your site can't be changed right now, because it couldn't be opened properly. Nothing was changed. Reload the page; if that doesn't help, bring back a saved version.",
  );

/** The current site of an open transaction's state. */
const siteOf = (state: State): Site => state.steps.at(-1)?.site ?? state.start;

/**
 * Opens a transaction on a site for one actor. The site gets the full check
 * first unless it is one this package made (see `wholeness.ts`); a site that is
 * not whole can still be changed, by transactions that add no problem to it.
 * Refused only for a site that cannot be read as a site at all. Never throws.
 */
export function openTransaction(
  site: Site,
  registry: BlockRegistry,
  actor: Actor,
): Result<OpenTransaction, TransactionError> {
  try {
    const opened = openState(site, registry, actor);
    return opened.ok ? ok(new OpenTransaction(key, opened.value)) : opened;
  } catch {
    return fail(faultTransactionError());
  }
}

export function openState(
  site: Site,
  registry: BlockRegistry,
  actor: Actor,
): Result<State, TransactionError> {
  const startProblems = problemsOf(site, registry);
  if (unreadable(startProblems)) return fail(cannotOpen());
  return ok({
    actor: actor === "owner" ? "owner" : "ai",
    start: site,
    startProblems,
    steps: [],
    autoConfirmed: new Set(),
  });
}

/** The ids of the details in `before` that are not in `after`. */
function removedIds(before: readonly UnconfirmedFact[], after: readonly UnconfirmedFact[]) {
  if (before === after) return [];
  const still = new Set(after.map((fact) => fact.id as string));
  return before.filter((fact) => !still.has(fact.id)).map((fact) => fact.id);
}

/** Why an operation was refused, as data: its place, what it does, and `applyOp`'s error. */
export type StepFailure = FailedOp;

/**
 * Applies one operation to the state's current site, for `replay` without
 * anything added (undo, redo, a version brought back). An owner's edit is
 * followed by the `confirmFact` operations for the details it clears, each
 * applied too.
 */
export function addStep(
  state: State,
  op: unknown,
  registry: BlockRegistry,
  replay: boolean,
): Result<State, StepFailure> {
  const index = state.steps.length;
  const site = siteOf(state);
  const read = readOpToApply(op);
  if (!read.ok) return fail({ index, does: unreadableOpWords, error: read.error });
  const applied = read.value;
  const owner = state.actor === "owner";
  // The stored form of an owner's transaction, posted again, gives the same
  // transaction: a `confirmFact` for a detail this transaction's own clearing
  // already confirmed is already done.
  if (
    !replay &&
    owner &&
    applied.type === "confirmFact" &&
    state.autoConfirmed.has(applied.factId)
  ) {
    return ok({ ...state, steps: [...state.steps, { ops: [], inverse: [], removed: [], site }] });
  }
  const result = dispatch(site, applied, { registry, actor: replay ? "owner" : state.actor });
  if (!result.ok) {
    return fail({ index, does: describeOp(applied, site, registry), error: result.error });
  }
  const ops: Op[] = [applied];
  const inverses: (readonly Op[])[] = [result.value.inverse];
  let current = result.value.site;
  let autoConfirmed = state.autoConfirmed;
  if (!replay && owner) {
    const clears = clearedAfter(applied, current);
    if (clears.length > 0) {
      const confirmed = new Set(autoConfirmed);
      for (const clear of clears) {
        const done = dispatch(current, clear, { registry, actor: "owner" });
        // A detail still there after the edit can always be confirmed.
        if (!done.ok) throw new Error("A detail an edit cleared couldn't be confirmed.");
        ops.push(clear);
        inverses.push(done.value.inverse);
        current = done.value.site;
        confirmed.add(clear.factId);
      }
      autoConfirmed = confirmed;
    }
  }
  const step: Step = {
    ops,
    inverse: inverses.reverse().flat(),
    removed: removedIds(site.unconfirmed, current.unconfirmed),
    site: current,
  };
  return ok({ ...state, steps: [...state.steps, step], autoConfirmed });
}

/** What adding an operation gave: the open transaction with it, and the operations as applied. */
export interface Added {
  open: OpenTransaction;
  /**
   * The operation as applied, then the `confirmFact` operations an owner's edit
   * cleared (empty for a `confirmFact` this transaction had already made): what
   * a browser applying the same changes applies.
   */
  ops: Op[];
}

/**
 * Applies one operation to an open transaction's site, as its actor (with
 * `applyOp`'s rules), and returns the open transaction with it; an owner's edit
 * inside a section is followed by the `confirmFact` operations for the details
 * it clears (`factsClearedBy`'s rule), applied as operations of their own. A
 * `ReadOperation` is applied as it was read. A refused operation gives
 * `op-refused` with `applyOp`'s error, and the open transaction is unchanged
 * (the one given is still usable). Invariants are not checked here: a build may
 * pass through broken states, and only its end is checked. Never throws.
 */
export function addOperation(
  open: OpenTransaction,
  op: unknown,
  registry: BlockRegistry,
): Result<Added, TransactionError> {
  try {
    const state = stateOf(open);
    if (state === undefined) return fail(notOpen());
    const added = addStep(state, op, registry, false);
    if (!added.ok) {
      const failed = added.error;
      return fail(
        transactionError(
          "op-refused",
          `This change (${failed.does}) wasn't made. ${failed.error.message}`,
          { failed },
        ),
      );
    }
    const step = added.value.steps.at(-1);
    return ok({ open: new OpenTransaction(key, added.value), ops: copyOps(step?.ops ?? []) });
  } catch {
    return fail(faultTransactionError());
  }
}

/**
 * Fresh copies of operations, so a stored transaction shares no object with the
 * site returned beside it (an `addSection`'s section, an inverse's old section).
 */
export const copyOps = (ops: readonly Op[]): Op[] => ops.map((op) => copied(op));

/** A deep copy of plain data already read through the guarded readers (no getters, no cycles, no class instances). */
function copied<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map((item: unknown) => copied(item)) as T;
  const copy: Record<string, unknown> = {};
  for (const [name, inner] of Object.entries(value)) copy[name] = copied(inner);
  return copy as T;
}

/** The stored change made from the first `count` steps. */
function changeOf(
  state: State,
  count: number,
  meta: TransactionMeta,
  endProblems: readonly InvariantProblem[],
): Extract<Transaction, { kind: "change" }> {
  const steps = state.steps.slice(0, count);
  const transaction: Extract<Transaction, { kind: "change" }> = {
    id: meta.id,
    at: meta.at,
    actor: state.actor,
    kind: "change",
    label: meta.label,
    ops: copyOps(steps.flatMap((step) => step.ops)),
    inverse: copyOps([...steps].reverse().flatMap((step) => step.inverse)),
  };
  if (meta.summary !== undefined) transaction.summary = meta.summary;
  if (meta.runId !== undefined) transaction.runId = meta.runId;
  if (state.startProblems.length > 0) transaction.startedWithProblems = true;
  if (endProblems.length > 0) transaction.endsWithProblems = true;
  return transaction;
}

/** The start of a detail's reason, at most 60 characters, cut between words. */
function reasonStart(reason: string): string {
  if (reason.length <= 60) return reason;
  const cut = reason.slice(0, 60);
  const space = cut.lastIndexOf(" ");
  return `${(space > 20 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** The site after the first `count` steps. */
const siteAfter = (state: State, count: number): Site =>
  state.steps[count - 1]?.site ?? state.start;

/** The words for a detail the AI took away while keeping its value: true for the owner and for the AI's repair loop alike. */
export const flagRemovedMessage = (reason: string): string =>
  `This change wasn't made, because it would take away the detail to check “${reasonStart(reason)}” but keep the same value. A detail to check stays until the site's owner confirms it. Make the change with that value marked to check again, or leave it as it was.`;

/** The end of the first `count` steps: its problems, and why it cannot be kept, if it cannot. */
function judgeEnd(
  state: State,
  count: number,
  registry: BlockRegistry,
): { problems: readonly InvariantProblem[]; error?: TransactionError } {
  const end = siteAfter(state, count);
  const problems = problemsAfter(state.start, end, registry);
  if (state.startProblems.length === 0) {
    if (problems.length > 0) {
      const first = problems[0] as InvariantProblem;
      return {
        problems,
        error: transactionError(
          "leaves-problems",
          `Nothing was changed, because this would leave a problem in your site. ${first.message}${moreProblems(problems.length - 1)}`,
          { problems: [...problems] },
        ),
      };
    }
  } else {
    const added = addedProblems(state.startProblems, problems);
    if (added.length > 0) {
      const first = added[0] as InvariantProblem;
      return {
        problems,
        error: transactionError(
          "adds-problems",
          `Nothing was changed, because this would add a problem to your site, which already has some to fix. ${first.message}${moreProblems(added.length - 1)}`,
          { problems: added },
        ),
      };
    }
  }
  if (state.actor !== "owner") {
    const steps = state.steps.slice(0, count);
    const removed = new Set(steps.flatMap((step) => step.removed));
    const flag = removedFlag(state.start, end, removed);
    if (flag !== undefined) {
      const index = steps.findIndex((step) => step.removed.includes(flag.fact.id));
      const stepBefore = state.steps[index - 1]?.site ?? state.start;
      const op = state.steps[index]?.ops[0];
      const message = flagRemovedMessage(flag.fact.reason);
      const failedError: OpError = {
        code: "owner-only",
        message,
        path: [],
        problems: [],
        node: { kind: "fact", id: flag.fact.id },
      };
      return {
        problems,
        error: transactionError("flag-removed", message, {
          failed: {
            index: Math.max(index, 0),
            does: op === undefined ? unreadableOpWords : describeOp(op, stepBefore, registry),
            error: failedError,
          },
        }),
      };
    }
  }
  return { problems };
}

/**
 * Whether a transaction from `start` to `end` comes back exactly: its inverse,
 * replayed as undo replays it, gives `start`, and the inverse of that, as redo
 * replays it, gives `end`. Asked for a transaction that started from a site with
 * problems; from a whole site the property test shows it always does.
 */
export function undoable(
  start: Site,
  end: Site,
  inverse: readonly Op[],
  registry: BlockRegistry,
): boolean {
  const back = applyAll(end, inverse, registry);
  if (back === undefined || !sameValue(back.site, start)) return false;
  const again = applyAll(back.site, back.inverse, registry);
  return again !== undefined && sameValue(again.site, end);
}

/**
 * Applies operations in order as the owner, with nothing added and nothing
 * checked beyond `applyOp`'s own rules, giving the site and the inverse, or
 * `undefined` when one is refused: the replay `undoable` asks about.
 */
function applyAll(
  site: Site,
  ops: readonly Op[],
  registry: BlockRegistry,
): { site: Site; inverse: Op[] } | undefined {
  let current = site;
  const inverses: (readonly Op[])[] = [];
  for (const op of ops) {
    const read = readOpToApply(op);
    if (!read.ok) return undefined;
    const applied = dispatch(current, read.value, { registry, actor: "owner" });
    if (!applied.ok) return undefined;
    inverses.push(applied.value.inverse);
    current = applied.value.site;
  }
  return { site: current, inverse: inverses.reverse().flat() };
}

/** The refusal for a change on a site with problems that could not be undone afterwards. */
export function wouldNotUndo(
  startProblems: readonly InvariantProblem[],
  endProblems: readonly InvariantProblem[],
): TransactionError {
  // The problem it fixes, if it fixes one; otherwise the first the site has.
  const fixed = addedProblems(endProblems, startProblems);
  const what = problemWordsOf(fixed[0] ?? startProblems[0]);
  return transactionError(
    "would-not-undo",
    `Nothing was changed, because this change couldn't be undone afterwards: it changes something in your site that needs fixing (${what}). Only the site's owner can make a change like this, by confirming it can't be undone; confirming also means nothing done before it can be undone any more.`,
    { problems: [...(fixed.length > 0 ? fixed : startProblems)] },
  );
}

const tooBig = (): TransactionError =>
  transactionError(
    "invalid-transaction",
    "This change is too big to save as one step, so nothing was changed. Make it in smaller steps.",
  );

/** What each part describing a transaction is, for the message when the builder gave a wrong one. */
const metaWords: Record<string, string> = {
  id: "the name it is kept under",
  at: "its time",
  label: "its description in the history",
  summary: "its summary",
  runId: "the AI run it came from",
  final: "whether it can be undone",
};

/**
 * The refusal for what describes a transaction, which the app or the harness
 * wrote (never a field the person typed): what is wrong, said so the caller
 * can act on it, and the readers' problems beside it.
 */
export function describedWrongly(
  problems: Problem[],
  subject: "change" | "version" = "change",
): TransactionError {
  const first = problems[0];
  if (
    first === undefined ||
    first.code === "reading-failed" ||
    first.code === "changed-by-reading"
  ) {
    return transactionError("fault", faultTransactionError().message, { input: problems });
  }
  const step = first.path[0];
  const what =
    typeof step === "string" ? (metaWords[step] ?? "how it is described") : "how it is described";
  return transactionError(
    "invalid-transaction",
    subject === "change"
      ? `This change couldn't be saved because the builder gave ${what} wrongly, not because of anything you did. Nothing was changed. Try again.`
      : `This version couldn't be saved because the builder gave ${what} wrongly, not because of anything you did. Your site hasn't changed. Try again.`,
    { input: problems },
  );
}

/** Reads what describes a transaction, privately. */
export function readMeta(meta: unknown): Result<TransactionMeta, TransactionError> {
  const read = readExactly(transactionMetaSchema, meta, "change", "save");
  return read.ok ? ok(read.value.read as TransactionMeta) : fail(describedWrongly(read.error));
}

/** The refusal for the AI asking for a change that can't be undone. */
const ownerOnlyFinal = (): TransactionError =>
  transactionError(
    "invalid-transaction",
    "Only the site's owner can make a change that can't be undone, so nothing was changed. Make the change in a way that can be undone.",
  );

/**
 * Closes the first `count` steps of a state into a stored transaction, or says
 * why they cannot be kept. On a site with problems the transaction must come
 * back exactly when undone and redone (`undoable`); one that would not is
 * refused (`would-not-undo`), unless the owner confirmed it can't be undone
 * (`meta.final`): then it is stored with `final`, and undo stops at it.
 */
export function closeState(
  state: State,
  count: number,
  registry: BlockRegistry,
  meta: TransactionMeta,
): Result<{ site: Site; transaction: Transaction }, TransactionError> {
  if (meta.final === true && state.actor !== "owner") return fail(ownerOnlyFinal());
  const judged = judgeEnd(state, count, registry);
  if (judged.error !== undefined) return fail(judged.error);
  const site = siteAfter(state, count);
  const transaction = changeOf(state, count, meta, judged.problems);
  if (
    transaction.ops.length > historyLimits.ops ||
    transaction.inverse.length > historyLimits.ops
  ) {
    return fail(tooBig());
  }
  if (
    state.startProblems.length > 0 &&
    !undoable(state.start, site, transaction.inverse, registry)
  ) {
    if (meta.final !== true) return fail(wouldNotUndo(state.startProblems, judged.problems));
    transaction.final = true;
  }
  return ok({ site, transaction });
}

/**
 * Closes an open transaction into one stored transaction: the site with every
 * operation added, and the `Transaction` (its operations as applied, with their
 * inverse). Refused, with nothing kept, when the site would not be whole
 * (`leaves-problems`; on a site that already had problems, `adds-problems` when
 * it adds one), when an AI's transaction takes away a detail to check and keeps
 * its value (`flag-removed`), when on a site with problems it would not come
 * back exactly when undone (`would-not-undo`, unless the owner confirmed it
 * can't be undone: `final`), or when no operation was added (`empty`). The open
 * transaction stays usable after a refusal: the harness may add operations that
 * repair what was reported and close again, or stop. Never throws.
 */
export function closeTransaction(
  open: OpenTransaction,
  registry: BlockRegistry,
  meta: TransactionMeta,
): Result<{ site: Site; transaction: Transaction }, TransactionError> {
  try {
    const state = stateOf(open);
    if (state === undefined) return fail(notOpen());
    const read = readMeta(meta);
    if (!read.ok) return read;
    if (state.steps.every((step) => step.ops.length === 0)) {
      return fail(
        transactionError(
          "empty",
          "There were no changes in this step, so nothing was changed. Try again.",
        ),
      );
    }
    return closeState(state, state.steps.length, registry, read.value);
  } catch {
    return fail(faultTransactionError());
  }
}

/** What stopping an open transaction kept, and what it took back. */
export interface Stopped {
  /** The site with the operations kept. */
  site: Site;
  /** The stored transaction of what was kept, or `undefined` when nothing could be kept. */
  transaction: Transaction | undefined;
  /** How many of the operations added were kept: the first ones, up to the last point where the site was whole. */
  kept: number;
  /** The operations after that point, taken back. */
  rolledBack: {
    count: number;
    /**
     * Applied in order to the open transaction's site, gives the site kept: for
     * a browser that applied every operation as it came. Left out when they would
     * not (only on a site that started with a problem no operation can put back,
     * such as a detail to check that points at nothing): the browser then takes `site`.
     */
    inverse?: Op[];
    /** Why they were taken back: what keeping them would have left (empty when nothing was taken back). */
    reason: TransactionError | undefined;
  };
}

/** What stopping took back after the first `count` steps, with the operations that take it back when they do so exactly. */
function takenBack(
  state: State,
  count: number,
  registry: BlockRegistry,
  reason: TransactionError | undefined,
): Stopped["rolledBack"] {
  const inverse = copyOps([...state.steps.slice(count)].reverse().flatMap((step) => step.inverse));
  const rolledBack: Stopped["rolledBack"] = { count: state.steps.length - count, reason };
  if (state.startProblems.length === 0 || inverse.length === 0) return { ...rolledBack, inverse };
  const back = replayOps(siteOf(state), inverse, registry, true);
  return back.ok && sameValue(back.site, siteAfter(state, count))
    ? { ...rolledBack, inverse }
    : rolledBack;
}

/**
 * Stops an open transaction (a build stopped half-way, or one that cannot be
 * finished) and keeps what was applied, as one transaction the owner can undo:
 * every operation added, if they can be closed; otherwise the first ones, up to
 * the last point at which they could (the site whole, or on a site with
 * problems none added and the change coming back exactly; for the AI, no detail
 * to check taken away while its value stayed), and the rest are taken back.
 * When no point after the start qualifies, nothing is kept and no transaction
 * is made. On a site with problems each point looked at costs a full check.
 * Never throws.
 */
export function stopTransaction(
  open: OpenTransaction,
  registry: BlockRegistry,
  meta: TransactionMeta,
): Result<Stopped, TransactionError> {
  try {
    const state = stateOf(open);
    if (state === undefined) return fail(notOpen());
    const read = readMeta(meta);
    if (!read.ok) return read;
    if (read.value.final === true && state.actor !== "owner") return fail(ownerOnlyFinal());
    const total = state.steps.length;
    let reason: TransactionError | undefined;
    for (let count = total; count > 0; count -= 1) {
      if (state.steps.slice(0, count).every((step) => step.ops.length === 0)) break;
      const closed = closeState(state, count, registry, read.value);
      if (closed.ok) {
        return ok({
          site: closed.value.site,
          transaction: closed.value.transaction,
          kept: count,
          rolledBack: takenBack(state, count, registry, reason),
        });
      }
      reason ??= closed.error;
    }
    return ok({
      site: state.start,
      transaction: undefined,
      kept: 0,
      rolledBack: takenBack(state, 0, registry, reason),
    });
  } catch {
    return fail(faultTransactionError());
  }
}

/** What replaying stored operations gave. */
export type Replayed =
  | {
      ok: true;
      site: Site;
      ops: Op[];
      inverse: Op[];
      removed: Set<FactId>;
      /** Whether the site the replay started from had problems. */
      startedWithProblems: boolean;
      /** The problems of the site it gave (empty, unchecked, when asked not to check). */
      endProblems: readonly InvariantProblem[];
    }
  | { ok: false; failed?: StepFailure; problems: InvariantProblem[]; unreadable?: true };

/**
 * Replays operations as the owner with nothing added: for undo, redo, a version
 * brought back and a stored transaction applied again. What the result must be:
 * - `asItIs` (an undo or redo that returns to a site with problems, a stored
 *   transaction applied again, the check that a transaction comes back): accepted
 *   as it is;
 * - otherwise, from a whole site: whole;
 * - from a site with problems: no problem added.
 */
export function replayOps(
  site: Site,
  ops: readonly unknown[],
  registry: BlockRegistry,
  asItIs = false,
  needProblems = true,
): Replayed {
  const opened = openState(site, registry, "owner");
  if (!opened.ok) return { ok: false, problems: [], unreadable: true };
  let state = opened.value;
  for (const op of ops) {
    const added = addStep(state, op, registry, true);
    if (!added.ok) return { ok: false, failed: added.error, problems: [] };
    state = added.value;
  }
  const end = siteOf(state);
  // `needProblems` false: the caller already knows, and the check is not made.
  const problems = asItIs && !needProblems ? [] : problemsAfter(site, end, registry);
  if (!asItIs) {
    const wrong =
      state.startProblems.length === 0
        ? [...problems]
        : addedProblems(state.startProblems, problems);
    if (wrong.length > 0) return { ok: false, problems: wrong };
  }
  return {
    ok: true,
    site: end,
    ops: copyOps(state.steps.flatMap((step) => step.ops)),
    inverse: copyOps([...state.steps].reverse().flatMap((step) => step.inverse)),
    removed: new Set(state.steps.flatMap((step) => step.removed)),
    startedWithProblems: state.startProblems.length > 0,
    endProblems: problems,
  };
}
