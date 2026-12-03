// What applying an operation can fail with. Every error carries a message a
// first-time site owner can act on (what happened, then what to do), and, as data
// beside it, where in the operation the mistake is and, for a mistake in a
// section's content, the path of the field inside the section's properties.

import type { SectionError } from "../registry";
import { pathStartsWith, type Path } from "../schema/path";
import { faultMessage, type Problem } from "../schema/problems";
import { fail } from "../schema/result";

export type OpErrorCode =
  /** The operation is not shaped like one: an unknown type, a missing or wrong value. */
  | "invalid-op"
  /** It names a page, section, picture or detail to check that the site does not have. */
  | "unknown-node"
  /** A new id it carries is already used in the site (or twice in the operation). */
  | "id-taken"
  /** A position outside the list it is for. */
  | "out-of-range"
  /** A page address another page already has (the home page's empty one included). */
  | "slug-taken"
  /** A list would go over its limit, or the site would be left with no page. */
  | "limit-reached"
  /** The shared header or footer cannot be removed, moved or copied. */
  | "shared-section"
  /** A section's content does not fit its block: block, layout, place or properties. */
  | "invalid-section"
  /** The AI tried to change the look while it is locked, or to change the lock itself. */
  | "brand-locked"
  /** Only the owner can do this: the AI tried to confirm a detail to check. */
  | "owner-only"
  /** That part of the section is already a detail to check. */
  | "already-flagged"
  /** Reading the operation threw or changed it: a fault in the builder, not anyone's doing. */
  | "fault";

/** The node an error is about, as data for the AI's repair loop; never shown to a person. */
export interface OpErrorNode {
  kind: "page" | "section" | "asset" | "fact";
  id: string;
}

export interface OpError {
  code: OpErrorCode;
  /** The first problem, in plain language: what happened, then what to do. */
  message: string;
  /** Where in the operation the mistake is (`["section", "props", "items", 0]`); `[]` for the whole. */
  path: Path;
  /**
   * For a mistake in a section's content (`invalid-section` in its properties):
   * the path of the field inside the section's properties, for the editor to point at.
   */
  field?: Path;
  /** Every problem found, each with its path from the root of the operation. */
  problems: Problem[];
  /** The page, section, picture or detail the error is about, when there is one. */
  node?: OpErrorNode;
}

/** An error with one problem. */
export function opError(
  code: OpErrorCode,
  message: string,
  path: Path = [],
  node?: OpErrorNode,
): OpError {
  const error: OpError = {
    code,
    message,
    path,
    problems: [{ code: "not-allowed", path, message }],
  };
  if (node !== undefined) error.node = node;
  return error;
}

/** The failed result for an error with one problem. */
export const refuse = (code: OpErrorCode, message: string, path: Path = [], node?: OpErrorNode) =>
  fail(opError(code, message, path, node));

const unknownWords: Record<OpErrorNode["kind"], string> = {
  page: "That page isn't in your site. It may have been removed. Choose another page and try again.",
  section:
    "That section isn't in your site. It may have been removed. Choose another section and try again.",
  asset:
    "That picture isn't in your site. It may have been removed already. Choose another picture and try again.",
  fact: "There's nothing to confirm: that detail has already been confirmed or removed. Nothing needs doing.",
};

/** The refusal for a node an operation names that the site does not have. */
export const unknownNode = (kind: OpErrorNode["kind"], id: string, path: Path) =>
  refuse("unknown-node", unknownWords[kind], path, { kind, id });

/** A fault in the builder: something threw, or reading changed a value. */
export const faultError = (path: Path = []): OpError =>
  opError("fault", faultMessage("change", "save"), path);

/** Whether a problem is a fault rather than a mistake in what was written. */
export const isFault = (problem: Problem | undefined): boolean =>
  problem?.code === "changed-by-reading" || problem?.code === "reading-failed";

const prefixed = (prefix: Path, problem: Problem): Problem => ({
  ...problem,
  path: [...prefix, ...problem.path],
});

/**
 * The error for problems found reading an operation: the readers' plain-language
 * problems, with their paths from the root of the operation; a fault keeps its own
 * words.
 */
export function readingError(problems: Problem[]): OpError {
  const first = problems[0];
  if (isFault(first)) return faultError(first?.path ?? []);
  return {
    code: "invalid-op",
    message: first?.message ?? "This change isn't one the builder can make. Try again.",
    path: first?.path ?? [],
    problems,
  };
}

/**
 * The error for a section an operation carries that `validateSection` refused.
 * `at` is where the section is in the operation (`["section"]`,
 * `["page", "sections", 2]`). A problem in the properties also gets `field`, its
 * path inside the properties.
 */
export function sectionContentError(at: Path, error: SectionError): OpError {
  if (error.code === "changed-by-reading" || error.code === "reading-failed") {
    return faultError(at);
  }
  const inProps = error.code === "invalid-props";
  const base: Path = inProps ? [...at, "props"] : at;
  const result: OpError = {
    code: "invalid-section",
    message: error.message,
    path: [...base, ...error.path],
    problems: error.problems.map((problem) => prefixed(base, problem)),
  };
  if (inProps) result.field = error.path;
  return result;
}

/**
 * The error for a section changed inside (`setProp`, the item operations,
 * `setLayout`) that `validateSection` refused once the change was in place. A
 * problem inside the content the operation wrote (at `written`, a path inside the
 * section's properties) is reported at the same place under `valueKey` in the
 * operation (`["value", "title"]`); any other problem in the content (a list now
 * too long, a rule across fields) at `otherwise` (`["path"]`, `["layout"]`).
 * `field` is always the path inside the section's properties. A fault keeps its
 * own words.
 */
export function editedContentError(
  error: SectionError,
  written: Path | undefined,
  valueKey: string,
  otherwise: Path,
): OpError {
  if (error.code === "changed-by-reading" || error.code === "reading-failed") {
    return faultError(otherwise);
  }
  const inProps = error.code === "invalid-props";
  const at = (path: Path): Path =>
    inProps && written !== undefined && pathStartsWith(path, written)
      ? [valueKey, ...path.slice(written.length)]
      : otherwise;
  const result: OpError = {
    code: "invalid-section",
    message: error.message,
    path: at(error.path),
    problems: error.problems.map((problem) => ({ ...problem, path: at(problem.path) })),
  };
  if (inProps) result.field = error.path;
  return result;
}
