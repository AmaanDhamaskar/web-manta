// Turning a failed parse into problems a person can act on. Each problem says, in
// plain words, what is wrong and what to do, naming the field by its label; the
// path and a stable code travel beside the message as data, never inside it.

import * as z from "zod";

import { labelAlong } from "./fields";
import { getAtPath, type Path } from "./path";
import { fail, ok, type Result } from "./result";
import { copyPlain, firstDifference, type CopyFailure } from "./same-value";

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

const toPath = (path: readonly PropertyKey[]): Path =>
  path.map((segment) => (typeof segment === "number" ? segment : String(segment)));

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
  const bound = (value: number | bigint) => String(value);
  switch (code) {
    case "missing":
      return `${field} is missing. Fill it in.`;
    case "too-long":
      return issue.code === "too_big"
        ? `${field} is too long. Shorten it to ${bound(issue.maximum)} characters or fewer.`
        : `${field} is too long. Shorten it.`;
    case "too-short":
      if (issue.code !== "too_small") return `${field} is too short. Add a little more.`;
      return Number(issue.minimum) <= 1
        ? `${field} is empty. Write something in it.`
        : `${field} is too short. Use at least ${bound(issue.minimum)} characters.`;
    case "too-many":
      return issue.code === "too_big"
        ? `${field} has too many entries. Remove some so there are ${bound(issue.maximum)} or fewer.`
        : `${field} has too many entries. Remove some.`;
    case "too-few":
      if (issue.code !== "too_small") return `${field} needs more entries. Add some.`;
      return Number(issue.minimum) <= 1
        ? `${field} is empty. Add at least one.`
        : `${field} needs at least ${bound(issue.minimum)} entries. Add more.`;
    case "too-high":
      if (issue.code !== "too_big") return `${field} is too high. Use a smaller number.`;
      return issue.inclusive === false
        ? `${field} is too high. Use a number below ${bound(issue.maximum)}.`
        : `${field} is too high. Use ${bound(issue.maximum)} or less.`;
    case "too-low":
      if (issue.code !== "too_small") return `${field} is too low. Use a larger number.`;
      return issue.inclusive === false
        ? `${field} is too low. Use a number above ${bound(issue.minimum)}.`
        : `${field} is too low. Use ${bound(issue.minimum)} or more.`;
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

/**
 * Plain-language problems for the issues of a failed parse of `value` against
 * `schema`. A field is named by its own label; where it has none, the message
 * names the closest enclosing field that has one, or else the `subject`.
 */
export function explainIssues(
  schema: z.ZodType,
  value: unknown,
  issues: readonly z.core.$ZodIssue[],
  subject: Subject,
): Problem[] {
  return issues.flatMap((issue) => {
    const code = codeOf(issue, value);
    const base = toPath(issue.path);
    const paths =
      issue.code === "unrecognized_keys" ? issue.keys.map((key) => [...base, key]) : [base];
    return paths.map((path) => {
      // An extra key has no schema of its own: name the object that holds it.
      const name = labelAlong(schema, code === "extra" ? base : path);
      const problem: Problem = { code, path, message: messageFor(code, issue, name, subject) };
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

/** The problem for input that is not plain data: an own "__proto__" key, a non-plain object, or too much nesting. */
function badInputProblem(schema: z.ZodType, failure: CopyFailure, subject: Subject): Problem {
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

/**
 * Reads `value` with `schema` without ever handing the caller's value to the
 * schema: a private deep copy is parsed, and the result is compared with the
 * untouched original. Never throws. Returns the original (certainly what was
 * written), or:
 * - an ordinary problem for input that is not plain data (`copyPlain`);
 * - the schema's own problems, in plain language;
 * - `reading-failed` if anything run on behalf of the input or the schema threw
 *   (a getter or proxy in the input, a rule, a rule's message function, a getter
 *   or proxy in the result);
 * - `changed-by-reading` at the first difference if the result is not exactly
 *   the original, whatever the schema did to its copy.
 */
export function readExactly(
  schema: z.ZodType,
  value: unknown,
  subject: Subject,
  purpose: Purpose,
): Result<unknown, Problem[]> {
  // Everything that runs on behalf of the input or the schema is inside the try:
  // copying the input (a getter or a proxy can throw), parsing, reading the
  // error (Zod builds it, running every rule's message function, on the first
  // read of `.error`), turning issues into problems, and comparing the result.
  try {
    const copy = copyPlain(value);
    if (!copy.ok) return fail([badInputProblem(schema, copy.error, subject)]);
    const parsed = schema.safeParse(copy.value);
    if (!parsed.success) return fail(explainIssues(schema, value, parsed.error.issues, subject));
    const path = firstDifference(value, parsed.data);
    if (path !== undefined) {
      return fail([{ code: "changed-by-reading", path, message: faultMessage(subject, purpose) }]);
    }
    return ok(value);
  } catch {
    return fail([{ code: "reading-failed", path: [], message: faultMessage(subject, purpose) }]);
  }
}

/**
 * Parses `value` with `schema`, or returns its problems in plain language, by
 * `readExactly`: the caller's value is never changed, and what is returned is the
 * caller's own value, which is exactly what was given.
 */
export function parseWith<T extends z.ZodType>(
  schema: T,
  value: unknown,
  subject: Subject,
  purpose: Purpose = "save",
): Result<z.output<T>, Problem[]> {
  return readExactly(schema, value, subject, purpose) as Result<z.output<T>, Problem[]>;
}
