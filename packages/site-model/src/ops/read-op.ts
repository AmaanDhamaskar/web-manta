// Reading an operation. An operation arrives from a model or a request and can
// hold a whole page; it is read exactly like everything else the package
// accepts: through `readExactly` (a private copy, parsed, compared with the
// original, never throwing), with the schema of its own type, so a problem is
// named by that operation's labels. What is applied is the private result, so
// the site never shares an object with the caller's operation, and a value that
// answers differently each time it is read is read no more than the readers read it.

import { getAtPath, type Path } from "../schema/path";
import { inputProblem, readExactly } from "../schema/problems";
import { fail, ok, type Result } from "../schema/result";
import { negativeZeroPaths, negativeZerosIn, pathTree } from "../schema/same-value";
import { opError, readingError, type OpError } from "./errors";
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

/**
 * Reads `value` as an operation, never throwing. Its `type` is looked up first
 * (through `getAtPath`, which never throws), then the whole value is read with
 * that operation's schema. A `-0` anywhere is refused as an ordinary problem by
 * the readers: inside a section's properties by `validateSection` when the
 * section is checked against its block (so it is named by the field's label),
 * everywhere else here.
 */
export function readOp(value: unknown): Result<Op, OpError> {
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
