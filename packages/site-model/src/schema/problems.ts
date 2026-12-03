// Turning a failed parse into problems a person can act on. Each problem says, in
// plain words, what is wrong and what to do, naming the field by its label; the
// path and a stable code travel beside the message as data, never inside it.

import * as z from "zod";

import { isTighter, labelAlong, ownLimitAt } from "./fields";
import { getAtPath, type Path } from "./path";
import { fail, ok, type Result } from "./result";
import {
  copyPlain,
  firstDifference,
  negativeZeroPaths,
  negativeZerosIn,
  pathTree,
  type CopyFailure,
} from "./same-value";

export type ProblemCode =
  /** A value that must be there is not. */
  | "missing"
  /** Text over its length limit, or under its minimum. */
  | "too-long"
  | "too-short"
  /** A list with more items than allowed, or fewer. */
  | "too-many"
  | "too-few"
  /** A number above its maximum, or below its minimum. */
  | "too-high"
  | "too-low"
  /** A value of the wrong form: wrong type, pattern, choice or kind. */
  | "not-allowed"
  /** A key the schema does not name. */
  | "extra"
  /** A rule of the schema's own, with its own message. */
  | "rule"
  /**
   * The value passed every check but reading it changed it (a fault in a schema,
   * not in what was written), so it is refused rather than stored differently.
   */
  | "changed-by-reading"
  /** Reading the value threw an error inside a schema: a fault in a schema, too. */
  | "reading-failed";

export interface Problem {
  code: ProblemCode;
  /**
   * Where the problem is, from the root of the value checked. For an extra key,
   * the path ends with that key.
   */
  path: Path;
  /** What is wrong and what to do, in words a first-time site owner understands. */
  message: string;
  /** The label the message names, when there is one. */
  field?: string;
}

/** What the value checked is, for messages that cannot name a field. */
export type Subject = "site" | "section" | "page" | "picture" | "change";

/**
 * An issue's path as data: every step a string or a number. The path ends before
 * the first step that is anything else, so it names the closest place that can be
 * named: a symbol (a key Zod reads from a schema's shape, which no `Path` can
 * address and whose text could be mistaken for a real key), or whatever a rule of
 * the schema's own put in its path. No object, symbol or anything with a
 * `toString` of its own reaches a returned path.
 */
function toPath(path: unknown): Path {
  const steps: Path = [];
  if (!Array.isArray(path)) return steps;
  for (const step of path as unknown[]) {
    if (typeof step === "string" || typeof step === "number") steps.push(step);
    else break;
  }
  return steps;
}

function codeOf(issue: z.core.$ZodIssue, value: unknown): ProblemCode {
  switch (issue.code) {
    case "invalid_type": {
      const found = getAtPath(value, toPath(issue.path));
      return found.found && found.value !== undefined ? "not-allowed" : "missing";
    }
    case "too_big":
      if (issue.origin === "string") return "too-long";
      if (issue.origin === "number" || issue.origin === "int" || issue.origin === "bigint") {
        return "too-high";
      }
      return "too-many";
    case "too_small":
      if (issue.origin === "string") return "too-short";
      if (issue.origin === "number" || issue.origin === "int" || issue.origin === "bigint") {
        return "too-low";
      }
      return "too-few";
    case "unrecognized_keys":
      return "extra";
    case "custom":
      return "rule";
    default:
      return "not-allowed";
  }
}

/** The limit a message names, and whether the limit itself is allowed. */
interface Limit {
  value: number | bigint;
  inclusive: boolean;
}

/**
 * The limit a bound's message names: the field's own tightest limit in that
 * direction where the issue's limit is certainly one of that field's own
 * (`ownLimitAt`), otherwise the issue's. A value can fail the shared limit of
 * formatted text (5,000 characters) or the safe range of a whole number
 * (9007199254740991) and the field's own smaller limit together; the message
 * names the one the person must meet, so meeting it is enough. Where the field
 * is uncertain (several options of a union reach the path, a transform), the
 * issue's own limit is named, which is always true. Undefined for any other issue.
 */
function limitFor(
  schema: z.ZodType,
  value: unknown,
  path: Path,
  issue: z.core.$ZodIssue,
): Limit | undefined {
  if (issue.code !== "too_big" && issue.code !== "too_small") return undefined;
  const direction = issue.code === "too_big" ? "upper" : "lower";
  const given: Limit = {
    value: issue.code === "too_big" ? issue.maximum : issue.minimum,
    inclusive: issue.inclusive !== false,
  };
  const measure =
    issue.origin === "string" || issue.origin === "array"
      ? "length"
      : issue.origin === "number" || issue.origin === "int"
        ? "value"
        : undefined;
  if (measure === undefined || typeof given.value !== "number") return given;
  const issued = { value: given.value, inclusive: given.inclusive };
  const own = ownLimitAt(schema, value, path, direction, measure, issued);
  return own !== undefined && isTighter(own, issued, direction) ? own : given;
}

/** Zod's own message for a rule that was given none. */
const zodDefaultRuleMessage = "Invalid input";

const fixIt = "Change it and try again.";

/**
 * The message for one problem. A field's label is quoted as a name, and the
 * sentences around it do not depend on its grammar ("“Pages”", "“What the site
 * should do”" and "“Heading”" all read correctly): what is wrong, then what to do.
 */
function messageFor(
  code: ProblemCode,
  issue: z.core.$ZodIssue,
  name: { label: string; exact: boolean } | undefined,
  subject: Subject,
  limit: Limit | undefined,
): string {
  // A message function may return something that is not text: that counts as no message.
  const given: unknown = issue.message;
  if (code === "rule" && typeof given === "string") {
    const ruleMessage = given.trim();
    if (ruleMessage !== "" && ruleMessage !== zodDefaultRuleMessage) return given;
  }
  if (name === undefined || !name.exact) {
    const where = name === undefined ? `this ${subject}` : `“${name.label}”`;
    if (code === "extra")
      return `Something in ${where} doesn't belong there. Remove it and try again.`;
    return `Something in ${where} isn't filled in correctly. ${fixIt}`;
  }
  const field = `“${name.label}”`;
  const bound = limit === undefined ? "" : String(limit.value);
  switch (code) {
    case "missing":
      return `${field} is missing. Fill it in.`;
    case "too-long":
      return limit !== undefined
        ? `${field} is too long. Shorten it to ${bound} characters or fewer.`
        : `${field} is too long. Shorten it.`;
    case "too-short":
      if (limit === undefined) return `${field} is too short. Add a little more.`;
      return Number(limit.value) <= 1
        ? `${field} is empty. Write something in it.`
        : `${field} is too short. Use at least ${bound} characters.`;
    case "too-many":
      return limit !== undefined
        ? `${field} has too many entries. Remove some so there are ${bound} or fewer.`
        : `${field} has too many entries. Remove some.`;
    case "too-few":
      if (limit === undefined) return `${field} needs more entries. Add some.`;
      return Number(limit.value) <= 1
        ? `${field} is empty. Add at least one.`
        : `${field} needs at least ${bound} entries. Add more.`;
    case "too-high":
      if (limit === undefined) return `${field} is too high. Use a smaller number.`;
      return limit.inclusive
        ? `${field} is too high. Use ${bound} or less.`
        : `${field} is too high. Use a number below ${bound}.`;
    case "too-low":
      if (limit === undefined) return `${field} is too low. Use a larger number.`;
      return limit.inclusive
        ? `${field} is too low. Use ${bound} or more.`
        : `${field} is too low. Use a number above ${bound}.`;
    case "changed-by-reading":
    case "reading-failed":
      return faultMessage(subject, "save");
    case "extra":
      return `${field} has something in it that doesn't belong. Remove it and try again.`;
    case "rule":
    case "not-allowed":
      return `${field} isn't filled in correctly. ${fixIt}`;
  }
}

/** The codes of a bound, whose message names a limit. */
const boundCodes: ReadonlySet<ProblemCode> = new Set([
  "too-long",
  "too-short",
  "too-many",
  "too-few",
  "too-high",
  "too-low",
]);

/**
 * Plain-language problems for the issues of a failed parse of `value` against
 * `schema`. A field is named by its own label; where it has none, the message
 * names the closest enclosing field that has one, or else the `subject`. A bound's
 * message names the field's own tightest limit (`limitFor`), so two limits that a
 * value fails together give the same problem, which is listed once. `read` is
 * what the schema itself parsed (`readExactly`'s private copy; `value` when not
 * given): the limit is looked up in it, so the message follows what was parsed,
 * and `value` is looked at only to tell a missing value from a wrong one.
 */
export function explainIssues(
  schema: z.ZodType,
  value: unknown,
  issues: readonly z.core.$ZodIssue[],
  subject: Subject,
  read: unknown = value,
): Problem[] {
  const seen = new Set<string>();
  return explainEach(schema, value, read, issues, subject).filter((problem) => {
    if (!boundCodes.has(problem.code)) return true;
    const key = JSON.stringify([problem.code, problem.path, problem.message]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Each issue's problems, in order, before a bound named twice is listed once. */
function explainEach(
  schema: z.ZodType,
  value: unknown,
  read: unknown,
  issues: readonly z.core.$ZodIssue[],
  subject: Subject,
): Problem[] {
  return issues.flatMap((issue) => {
    const code = codeOf(issue, value);
    const base = toPath(issue.path);
    // An extra key is a step of the path like any other, so it goes through toPath
    // too: a rule of the schema's own can list anything as a key.
    // The key follows the issue's own path, so a path cut short stays cut short.
    const keys: unknown[] =
      issue.code === "unrecognized_keys" && Array.isArray(issue.keys) ? issue.keys : [];
    const raw: unknown[] = Array.isArray(issue.path) ? issue.path : [];
    const paths = keys.length > 0 ? keys.map((key) => toPath([...raw, key])) : [base];
    return paths.map((path) => {
      // An extra key has no schema of its own: name the object that holds it.
      const name = labelAlong(schema, code === "extra" ? base : path);
      const limit = name?.exact === true ? limitFor(schema, read, path, issue) : undefined;
      const message = messageFor(code, issue, name, subject, limit);
      const problem: Problem = { code, path, message };
      if (name !== undefined) problem.field = name.label;
      return problem;
    });
  });
}

/**
 * What a check is for: saving something (a section, a change, a new site) or
 * opening a site that was saved before. It decides the words of a fault message.
 */
export type Purpose = "save" | "open";

/** For a value that reading failed on or would have changed: a fault in the builder, not the person's doing. */
export const faultMessage = (subject: Subject, purpose: Purpose): string =>
  purpose === "open"
    ? `This ${subject} couldn't be opened because of a fault in the builder, not anything you did. Nothing was changed. Reload the page to try again.`
    : `This ${subject} couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.`;

/**
 * Input that cannot be stored as it was written: an own "__proto__" key,
 * something that is not plain data, too much nesting (all found by `copyPlain`),
 * or a `-0` (`negativeZerosIn`).
 */
export type InputFailure = CopyFailure | { kind: "negative-zero"; path: Path };

/**
 * The problem for input that cannot be stored as it was written. An ordinary
 * problem with its path, named by the closest label, never a fault.
 */
export function inputProblem(schema: z.ZodType, failure: InputFailure, subject: Subject): Problem {
  if (failure.kind === "proto-key") {
    const holder = failure.path.slice(0, -1);
    const name = labelAlong(schema, holder);
    const message =
      name?.exact === true
        ? `“${name.label}” has something in it that doesn't belong. Remove it and try again.`
        : `Something in ${name ? `“${name.label}”` : `this ${subject}`} doesn't belong there. Remove it and try again.`;
    const problem: Problem = { code: "extra", path: failure.path, message };
    if (name) problem.field = name.label;
    return problem;
  }
  const name = labelAlong(schema, failure.path);
  const where = name ? `“${name.label}”` : `this ${subject}`;
  const problem: Problem = {
    code: "not-allowed",
    path: failure.path,
    message:
      name?.exact === true
        ? `${where} isn't filled in correctly. ${fixIt}`
        : `Something in ${where} isn't filled in correctly. ${fixIt}`,
  };
  if (name) problem.field = name.label;
  return problem;
}

/** What `readExactly` read: the caller's own value, and the schema's result, which is exactly equal to it. */
export interface ReadValue {
  /** The caller's value, as given. */
  given: unknown;
  /**
   * The schema's result: private to this read, plain where the schema is plain,
   * and found equal to `given` by deep strict comparison. Reading it cannot run
   * the caller's getters, so a caller that needs parts of the value read again
   * (`validateSection`) takes them from here.
   */
  read: unknown;
}

/**
 * Why `readExactly` refused a value, in parts, for a caller that words it for a
 * developer (`createRegistry`): the schema's own problems, the input that cannot
 * be stored as written (each with its problem), or a fault. `readExactly`'s
 * problems are these, in this order.
 */
export interface ReadRefusal {
  /** The schema's own problems, in plain language. */
  schema: Problem[];
  /** Input that cannot be stored as written: not plain data, or each `-0`. */
  input: { failure: InputFailure; problem: Problem }[];
  /** A fault: reading changed the value, or something threw. */
  fault?: Problem;
}

/** A refusal's problems as one list: the schema's, then the input's, or the fault alone. */
export const refusalProblems = (refusal: ReadRefusal): Problem[] =>
  refusal.fault
    ? [refusal.fault]
    : [...refusal.schema, ...refusal.input.map((entry) => entry.problem)];

/**
 * `readExactly`, with the reasons for a refusal kept apart. Never throws.
 */
export function readExactlyDetailed(
  schema: z.ZodType,
  value: unknown,
  subject: Subject,
  purpose: Purpose,
  options: { negativeZero?: "refuse" | "later" } = {},
): Result<ReadValue, ReadRefusal> {
  // Everything that runs on behalf of the input or the schema is inside the try:
  // copying the input (a getter or a proxy can throw), parsing, reading the
  // error (Zod builds it, running every rule's message function, on the first
  // read of `.error`), turning issues into problems, and comparing the result.
  try {
    const copy = copyPlain(value);
    if (!copy.ok) {
      const problem = inputProblem(schema, copy.error, subject);
      return fail({ schema: [], input: [{ failure: copy.error, problem }] });
    }
    // Looked for before the parse, while the copy is certainly as the input was;
    // which of them to report depends on the schema's own problems.
    const zeroTree = options.negativeZero === "later" ? undefined : negativeZerosIn(copy.value);
    const zeros = (problems: readonly Problem[]): ReadRefusal["input"] =>
      zeroTree === undefined
        ? []
        : negativeZeroPaths(zeroTree, pathTree(problems.map((problem) => problem.path))).map(
            (path) => {
              const failure: InputFailure = { kind: "negative-zero", path };
              return { failure, problem: inputProblem(schema, failure, subject) };
            },
          );
    const parsed = schema.safeParse(copy.value);
    if (!parsed.success) {
      // The limit a message names is looked up in the copy the schema parsed, not
      // in the caller's value, which a getter could answer differently.
      const problems = explainIssues(schema, value, parsed.error.issues, subject, copy.value);
      // Every -0 not at or under a place that already has a problem, after them.
      return fail({ schema: problems, input: zeros(problems) });
    }
    if (zeroTree) return fail({ schema: [], input: zeros([]) });
    const path = firstDifference(value, parsed.data);
    if (path !== undefined) {
      const fault: Problem = {
        code: "changed-by-reading",
        path,
        message: faultMessage(subject, purpose),
      };
      return fail({ schema: [], input: [], fault });
    }
    return ok({ given: value, read: parsed.data });
  } catch {
    const fault: Problem = {
      code: "reading-failed",
      path: [],
      message: faultMessage(subject, purpose),
    };
    return fail({ schema: [], input: [], fault });
  }
}

/**
 * Reads `value` with `schema` without ever handing the caller's value to the
 * schema: a private deep copy is parsed, and the result is compared with the
 * untouched original. Never throws. Returns the original (certainly what was
 * written) beside the schema's result, or:
 * - an ordinary problem for input that is not plain data (`copyPlain`);
 * - the schema's own problems, in plain language;
 * - an ordinary problem for each `-0` in the value (unless `negativeZero:
 *   "later"`, for a caller that reads the part that can hold a number again with a
 *   schema that names it), after the schema's own problems, leaving out a `-0` at
 *   or under a place that already has a problem, and at most `maxNegativeZeros`;
 * - `reading-failed` if anything run on behalf of the input or the schema threw
 *   (a getter or proxy in the input, a rule, a rule's message function, a getter
 *   or proxy in the result);
 * - `changed-by-reading` at the first difference if the result is not exactly
 *   the original, whatever the schema did to its copy.
 *
 * On success the caller's value is read exactly twice: once by the copy, once by
 * the comparison. On a failed parse it is read once by the copy, and looked at
 * again only through `getAtPath` (which never throws), along the path to each
 * problem whose value is missing or of the wrong kind (every step on the way to
 * that place, once per such problem), to tell which; the limit a
 * bound's message names is looked up in the private copy, which is what was
 * parsed.
 */
export function readExactly(
  schema: z.ZodType,
  value: unknown,
  subject: Subject,
  purpose: Purpose,
  options: { negativeZero?: "refuse" | "later" } = {},
): Result<ReadValue, Problem[]> {
  const read = readExactlyDetailed(schema, value, subject, purpose, options);
  return read.ok ? read : fail(refusalProblems(read.error));
}

/**
 * Parses `value` with `schema`, or returns its problems in plain language, by
 * `readExactly`: the caller's value is never changed, and what is returned is the
 * caller's own value, which is exactly what was given. Never throws.
 */
export function parseWith<T extends z.ZodType>(
  schema: T,
  value: unknown,
  subject: Subject,
  purpose: Purpose = "save",
): Result<z.output<T>, Problem[]> {
  const read = readExactly(schema, value, subject, purpose);
  return read.ok ? ok(read.value.given as z.output<T>) : read;
}
