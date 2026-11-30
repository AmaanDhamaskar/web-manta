// Reading an operation. An operation arrives from a model or a request and can
// hold a whole page; it is read exactly like everything else the package
// accepts: through `readExactly` (a private copy, parsed, compared with the
// original, never throwing), with the schema of its own type, so a problem is
// named by that operation's labels. What is applied is the private result, so
// the site never shares an object with the caller's operation, and a value that
// answers differently each time it is read is read no more than the readers read it.
//
// An operation can be read once for several uses (`readOperation`): the harness
// checks it against a scope and then applies it, both from what was read.

import { getAtPath, type Path } from "../schema/path";
import { inputProblem, readExactly } from "../schema/problems";
import { fail, ok, type Result } from "../schema/result";
import { copyPlain, negativeZeroPaths, negativeZerosIn, pathTree } from "../schema/same-value";
import { faultError, opError, readingError, type OpError } from "./errors";
import { opVariants, type Op, type OpType } from "./schema";

const unknownType =
  "This change isn't one the builder knows how to make, so nothing was changed. Try again.";

/**
 * Where an operation carries a section's content (its properties): the content
 * of each section it adds, and the value it writes into a section. That content
 * is read again with its block's schema once it is in place (`validateSection`),
 * which refuses a `-0` in it, named by the field's label; `readOp` refuses every
 * other `-0`.
 */
export function contentCarried(op: Op): Path[] {
  switch (op.type) {
    case "addSection":
    case "replaceShared":
      return [["section", "props"]];
    case "addPage":
      return op.page.sections.map((_, index) => ["page", "sections", index, "props"]);
    case "setProp":
    case "insertItem":
      return op.value === undefined ? [] : [["value"]];
    case "setLayout":
      return op.props === undefined ? [] : [["props"]];
    default:
      return [];
  }
}

/** Freezes a plain value and everything inside it. */
function frozenDeep<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const inner of Object.values(value)) frozenDeep(inner);
    Object.freeze(value);
  }
  return value;
}

/** The only key that makes a `ReadOperation`: kept in this module. */
const making: unique symbol = Symbol("making a read operation");

/** The private operation inside a `ReadOperation`, or `undefined` for anything else. */
let privateOp: (value: unknown) => Op | undefined;

/**
 * An operation that has been read once, by `readOperation`: validated by its own
 * schema, held privately and frozen, so it cannot change after it was read.
 * `touches`, `isWithinScope`, `factsClearedBy`, `applyOp` and the history's
 * functions accept one wherever they accept an operation, and use what was read
 * instead of reading it again; a value that would read differently the second
 * time cannot pass one check as one operation and be applied as another.
 *
 * It cannot be forged: the operation is in a private field, which only this
 * module reads (a lookalike object, a proxy of one, or an object made from its
 * prototype has no such field, and is read as an ordinary, unread operation),
 * and only this module can make one. `type` names the kind of operation;
 * `JSON.stringify` writes the operation itself.
 */
export class ReadOperation {
  readonly #op: Op;
  /** The kind of operation. */
  readonly type: OpType;

  /** Made only by `readOperation`. */
  constructor(key: typeof making, op: Op) {
    if (key !== making) throw new TypeError("A read operation is made by readOperation.");
    this.#op = frozenDeep(op);
    this.type = op.type;
    Object.freeze(this);
  }

  /** A fresh copy of the operation, for `JSON.stringify`. */
  toJSON(): unknown {
    const copy = copyPlain(this.#op);
    return copy.ok ? copy.value : undefined;
  }

  static {
    privateOp = (value) =>
      typeof value === "object" && value !== null && #op in value ? value.#op : undefined;
  }
}

/**
 * The operation in a value that may already have been read: what a
 * `ReadOperation` holds (frozen, shared: for reading only), or the private
 * result of reading anything else.
 */
export function readOp(value: unknown): Result<Op, OpError> {
  const already = privateOp(value);
  if (already !== undefined) return ok(already);
  return readUnread(value);
}

/**
 * The operation in a value, as a private copy the caller may put into a site:
 * a copy of what a `ReadOperation` holds (copying is all; it is not parsed
 * again), or the private result of reading anything else. A site never shares
 * an object with a `ReadOperation`, so the same one applied twice gives two
 * sites that share nothing through it.
 */
export function readOpToApply(value: unknown): Result<Op, OpError> {
  const already = privateOp(value);
  if (already === undefined) return readUnread(value);
  const copy = copyPlain(already);
  return copy.ok ? ok(copy.value as Op) : fail(faultError());
}

/**
 * Reads an operation once, for every check and for applying it: the harness
 * reads what a model wrote, then checks it against a scope (`isWithinScope`),
 * and applies it (`applyOp`, or `addOperation` in an open transaction), each
 * using what was read here. Gives the same errors `applyOp` gives for an
 * operation that cannot be read. A value that is already a `ReadOperation` is
 * returned as it is. Never throws.
 */
export function readOperation(value: unknown): Result<ReadOperation, OpError> {
  try {
    if (privateOp(value) !== undefined) return ok(value as ReadOperation);
    const read = readUnread(value);
    if (!read.ok) return read;
    return ok(new ReadOperation(making, read.value));
  } catch {
    return fail(faultError());
  }
}

/**
 * Reads `value` as an operation, never throwing. Its `type` is looked up first
 * (through `getAtPath`, which never throws), then the whole value is read with
 * that operation's schema. A `-0` anywhere is refused as an ordinary problem by
 * the readers: inside a section's properties by `validateSection` when the
 * section is checked against its block (so it is named by the field's label),
 * everywhere else here.
 */
function readUnread(value: unknown): Result<Op, OpError> {
  const type = getAtPath(value, ["type"]);
  const variant =
    type.found && typeof type.value === "string" && Object.hasOwn(opVariants, type.value)
      ? opVariants[type.value as OpType]
      : undefined;
  if (variant === undefined) return fail(opError("invalid-op", unknownType, ["type"]));
  const read = readExactly(variant, value, "change", "save", { negativeZero: "later" });
  if (!read.ok) return fail(readingError(read.error));
  // The private result: equal to what was given, and shared with no one.
  const op = read.value.read as Op;
  // Every -0 outside the content the operation carries, which is read again with
  // its block's schema and refuses its own.
  const zeros = negativeZerosIn(op);
  if (zeros !== undefined) {
    const skip = pathTree(contentCarried(op));
    const problems = negativeZeroPaths(zeros, skip).map((path) =>
      inputProblem(variant, { kind: "negative-zero", path }, "change"),
    );
    if (problems.length > 0) return fail(readingError(problems));
  }
  return ok(op);
}
