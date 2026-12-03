// The interface blocks implement (docs/site-model.md, "Blocks and the registry").
// site-model does not know the blocks: `packages/blocks` builds a registry with
// `createRegistry`, and everything that validates a section takes it as an argument.

import * as z from "zod";

import { fontIdSchema } from "./schema/brand";
import {
  describeFieldAt,
  findFieldProblems,
  startingValuesIn,
  type FieldProblem,
  type StartingValue,
} from "./schema/fields";
import { pathSchema, type Path } from "./schema/path";
import {
  faultMessage,
  readExactly,
  readExactlyDetailed,
  type InputFailure,
  type Problem,
  type ReadRefusal,
} from "./schema/problems";
import { fail, ok, type Result } from "./schema/result";
import { blockTypeSchema, layoutIdSchema, sectionSchema, type Section } from "./schema/site";
import { walkValidated, type Found } from "./walk";

/**
 * Where a block may be used: as the header shown on every page, as the footer
 * shown on every page, or as a section of a page. Each block names exactly one.
 */
export const placementSchema = z.enum(["header", "footer", "page"]);
export type Placement = z.infer<typeof placementSchema>;

/**
 * An instant control that needs no AI: spacing, alignment, emphasis. It points at
 * a choice field in the block's properties; the inspector shows the field's
 * labelled choices and applies the one picked as an ordinary `setProp`.
 */
export const tweakSchema = z.strictObject({
  /** Unique within the block: "spacing". */
  id: z
    .string()
    .max(40)
    .regex(/^[a-z][a-z0-9-]*$/u),
  /** The control's name: "Space around". */
  label: z.string().min(1).max(40),
  /** The choice field it sets, inside the section's properties. */
  path: pathSchema.min(1),
});
export type Tweak = z.infer<typeof tweakSchema>;

/** A font a site may use, as `packages/blocks` offers it. */
export const fontChoiceSchema = z.strictObject({
  id: fontIdSchema,
  label: z.string().min(1).max(60),
});
export type FontChoice = z.infer<typeof fontChoiceSchema>;

/**
 * The schema of a layout's properties: a strict object built only from what
 * `findFieldProblems` accepts, so every field has a label and help text and its
 * parsed value equals its input (no defaults or transforms), and a stored site
 * round-trips exactly. `createRegistry` refuses a layout that is not.
 */
export type PropsSchema = z.ZodObject<z.core.$ZodShape, z.core.$strict>;

export interface BlockLayout {
  /** "split" */
  id: string;
  /** "Picture beside the text": what the owner sees. */
  label: string;
  /** The properties a section in this layout holds. Layouts of one block may differ. */
  schema: PropsSchema;
}

export interface BlockDefinition {
  /** "hero" */
  type: string;
  /** "Welcome banner": what the owner sees. */
  label: string;
  /** What it is for: shown to the AI and to the owner. */
  description: string;
  /** Where the block may be used. */
  placement: Placement;
  /** At least one. The first is the one a new section starts with. */
  layouts: readonly BlockLayout[];
  /** Starting properties for a new section in `layout`; they pass that layout's schema. */
  defaults: (layout: string) => unknown;
  /** Instant controls; each points at a choice field of at least one layout. */
  tweaks: readonly Tweak[];
  /** A service the block needs to work once exported (a form's destination). */
  needs?: { service: string; note: string };
}

export interface BlockRegistry {
  get(type: string): BlockDefinition | undefined;
  /** Every block, in the order given to `createRegistry`. */
  list(): readonly BlockDefinition[];
  /** The fonts a brand may name. */
  fonts(): readonly FontChoice[];
}

/** The layout of a block with the given id, if the block has one. */
export const layoutOf = (definition: BlockDefinition, layout: string): BlockLayout | undefined =>
  definition.layouts.find((candidate) => candidate.id === layout);

/** A tweak as the inspector shows it in one layout: its label and the labelled choices. */
export interface TweakControl {
  id: string;
  label: string;
  path: Path;
  options: { value: string; label: string }[];
}

/**
 * The control for `tweak` in `layout`, or undefined when that layout has no choice
 * field at the tweak's path (the inspector then leaves the control out).
 */
export function describeTweak(
  definition: BlockDefinition,
  layout: string,
  tweak: Tweak,
): TweakControl | undefined {
  const schema = layoutOf(definition, layout)?.schema;
  const target = schema && describeFieldAt(schema, tweak.path);
  if (target?.kind !== "choice" || !target.options) return undefined;
  return { id: tweak.id, label: tweak.label, path: tweak.path, options: target.options };
}

/** How many steps of a path a developer's message shows. */
const shownSteps = 8;

/**
 * A path as text for a developer: "items.0.title", or "(the whole value)". A long
 * path (a value that contains itself gives one of 256 steps) shows its first steps.
 */
const pathText = (path: Path): string => {
  if (path.length === 0) return "(the whole value)";
  const shown = path.slice(0, shownSteps).map(String).join(".");
  return path.length > shownSteps ? `${shown}… (${path.length} steps)` : shown;
};

/**
 * What an error thrown while reading a definition said, for a developer. Only a
 * message that is text, with something in it, is shown: an `Error` whose message
 * was set to something else (`undefined`, a number) has "no message". Reading the
 * thrown value cannot throw out of here either (a getter on `message`, a proxy),
 * so `createRegistry` still throws its own sentence.
 */
function thrownText(error: unknown): string {
  try {
    if (!(error instanceof Error)) return "something that is not an Error";
    const message: unknown = error.message;
    return typeof message === "string" && message.trim() !== ""
      ? message
      : "an error with no message";
  } catch {
    return "an error that could not be read";
  }
}

/**
 * Ends a developer's message as a sentence: as it is if it already ends with a
 * full stop, a question mark or an exclamation mark (a rule's message, or what a
 * thrown error said, may), otherwise with one full stop.
 */
const sentence = (text: string): string => (/[.!?]$/u.test(text) ? text : `${text}.`);

/** Why a value cannot be stored as written, for a developer, with what to do instead. */
function inputReason(failure: InputFailure): string {
  const at = pathText(failure.path);
  switch (failure.kind) {
    case "negative-zero":
      return `${at} is -0, which saving and reloading turns into 0; use 0`;
    case "proto-key":
      return `${at} is an own "__proto__" key, which Zod would drop; use another name`;
    case "too-deep":
      return `it nests more than 256 levels deep or contains itself, at ${at}; return a value that does not contain itself`;
    case "not-plain":
      return `${at} is not plain data (a Map, a Set, a Date, a boxed value, a class instance, a function…); return only what JSON can hold`;
  }
}

/** What a developer's message calls the value read: a layout's defaults, or a field's starting value. */
interface ValueWords {
  /** "its defaults" */
  noun: string;
  /** "are" */
  are: string;
  /** "them" */
  them: string;
  /** "defaults()" or "field()": where the value comes from. */
  source: string;
  /** "hold" */
  hold: string;
}

const defaultsWords: ValueWords = {
  noun: "its defaults",
  are: "are",
  them: "them",
  source: "defaults() returns",
  hold: "hold",
};
const startWords: ValueWords = {
  noun: "its starting value",
  are: "is",
  them: "it",
  source: "field() was given as start",
  hold: "holds",
};

/**
 * Why a value is refused, for a developer: what `readExactly` found when it read
 * it exactly as `validateSection` will read a section's properties. Every reason
 * is named, each problem with its place: the schema's own problems, then input
 * that cannot be stored as written, or the fault.
 */
function refusalText(words: ValueWords, refusal: ReadRefusal): string {
  if (refusal.fault?.code === "changed-by-reading") {
    return `reading ${words.noun} changes ${words.them}, at ${pathText(refusal.fault.path)}; a schema or a value that answers differently each time it is read cannot be stored as written`;
  }
  if (refusal.fault) {
    return `reading ${words.noun} threw an error (in a rule, a rule's message or a getter in the value); fix the rule or the value ${words.source}`;
  }
  const parts: string[] = [];
  if (refusal.schema.length > 0) {
    parts.push(
      `${words.noun} ${words.are} refused by its own schema: ${refusal.schema
        .map((problem) => `${pathText(problem.path)} (${problem.code}): ${problem.message}`)
        .join("; ")}`,
    );
  }
  for (const { failure } of refusal.input) {
    parts.push(`${words.noun} cannot be stored as written: ${inputReason(failure)}`);
  }
  return parts.join("; ");
}

/** Checks one layout of a block, and throws with the block, the layout and the field named. */
function checkLayout(name: string, definition: BlockDefinition, layout: BlockLayout): void {
  const where = `${name}, layout "${layout.id}"`;
  let fieldProblems: FieldProblem[];
  let starts: StartingValue[];
  try {
    fieldProblems = findFieldProblems(layout.schema);
    starts = startingValuesIn(layout.schema);
  } catch (error) {
    throw new Error(sentence(`${where}: its schema could not be read: ${thrownText(error)}`));
  }
  if (fieldProblems.length > 0) {
    throw new Error(
      sentence(
        `${where}: ${fieldProblems
          .map(({ where: field, problem }) =>
            field === "(the whole schema)"
              ? `the schema ${problem}`
              : `field "${field}" ${problem}`,
          )
          .join("; ")}`,
      ),
    );
  }
  let starting: unknown;
  try {
    starting = definition.defaults(layout.id);
  } catch (error) {
    throw new Error(sentence(`${where}: defaults() threw: ${thrownText(error)}`));
  }
  // The same read validateSection gives a section's properties: a private copy,
  // parsed, compared with what defaults() returned.
  const read = readExactlyDetailed(layout.schema, starting, "section", "save");
  if (!read.ok) throw new Error(sentence(`${where}: ${refusalText(defaultsWords, read.error)}`));
  const named = namesInSite(where, layout.schema, read.value.read).map(
    (found) => `field "${pathText(found.path)}": ${nameText(defaultsWords, found)}`,
  );
  if (named.length > 0) throw new Error(sentence(`${where}: ${named.join("; ")}`));
  // Each list's starting item and each optional field's starting value, read the
  // same way against the field's own schema, so a rule on a list item or an
  // optional field is met here and not when a person first adds one.
  const refused = starts.flatMap((entry) => {
    const start = readExactlyDetailed(entry.schema, entry.start, "section", "save");
    if (!start.ok) return [`field "${entry.where}": ${refusalText(startWords, start.error)}`];
    return namesInSite(where, entry.schema, start.value.read).map(
      (found) =>
        `field "${[entry.where, ...found.path.map(String)].filter((step) => step !== "").join(".")}": ${nameText(startWords, found)}`,
    );
  });
  if (refused.length > 0) throw new Error(sentence(`${where}: ${refused.join("; ")}`));
}

/**
 * The links to a page or a section, and the pictures with a file, in a starting
 * value or starting content (already read exactly against `schema`), found by the
 * walker. No site has those pages, sections or pictures yet, so the invariants
 * would refuse the section the moment it was added. A schema that throws when
 * the walker reads it makes this throw, naming the block and the layout.
 */
function namesInSite(where: string, schema: z.ZodType, value: unknown): Found[] {
  let found: Found[];
  try {
    found = walkValidated(schema, value);
  } catch (error) {
    throw new Error(sentence(`${where}: its schema could not be read: ${thrownText(error)}`));
  }
  return found.filter(
    (found) =>
      (found.kind === "link" &&
        (found.link.to.kind === "page" || found.link.to.kind === "section")) ||
      (found.kind === "picture" && found.picture.assetId !== undefined),
  );
}

/** Why a link or picture found by `namesInSite` cannot start a value, for a developer, with what to do instead. */
function nameText(words: ValueWords, found: Found): string {
  const said = `${words.noun} ${words.hold}`;
  if (found.kind === "picture") {
    return `${said} a picture with a file (an asset id), which no site has yet; leave the file out, so the picture starts as a placeholder`;
  }
  const target = found.kind === "link" ? found.link.to.kind : "page";
  return `${said} a link to a ${target}, which no site has yet; start the link at a web address, a phone number or an email address instead`;
}

/**
 * A registry over `blocks` and `fonts`. It checks what can be checked once, at
 * start-up, and throws (a mistake in a block definition, not something a person
 * can fix), naming the block, and the layout and field where there is one:
 * - a block type or layout id that is malformed or repeated, a placement that is
 *   not one of the three, a block with no layouts;
 * - a layout whose schema `findFieldProblems` reports anything for (a field with
 *   no label or help, no upper bound, or a construct that can change a value);
 * - a layout whose starting content (`defaults(layout)`) is not accepted when
 *   read exactly as `validateSection` reads a section's properties: refused by
 *   its own schema, not plain data or holding a `-0`, changed by being read, or a
 *   rule that throws;
 * - a list's item or an optional field with no starting value (`field(…, { start })`),
 *   or whose starting value is not accepted when read the same way against that
 *   field's own schema;
 * - starting content or a starting value holding a link to a page or a section,
 *   or a picture with a file, at any depth (found by the walker): no site has
 *   them yet, so the section would be refused the moment it was added;
 * - a tweak that is malformed or points at no choice field, and a font listed twice.
 */
export function createRegistry(options: {
  blocks: readonly BlockDefinition[];
  fonts: readonly FontChoice[];
}): BlockRegistry {
  const byType = new Map<string, BlockDefinition>();
  for (const definition of options.blocks) {
    const name = `Block "${definition.type}"`;
    if (!blockTypeSchema.safeParse(definition.type).success) {
      throw new Error(`${name}: the type must be lowercase letters, digits and hyphens.`);
    }
    if (byType.has(definition.type)) throw new Error(`${name} is defined twice.`);
    if (!placementSchema.safeParse(definition.placement).success) {
      throw new Error(`${name}: the placement must be "header", "footer" or "page".`);
    }
    if (definition.layouts.length === 0) throw new Error(`${name} has no layouts.`);
    const layoutIds = new Set<string>();
    for (const layout of definition.layouts) {
      if (!layoutIdSchema.safeParse(layout.id).success) {
        throw new Error(
          `${name}: layout "${layout.id}" must be lowercase letters, digits and hyphens.`,
        );
      }
      if (layoutIds.has(layout.id))
        throw new Error(`${name}: layout "${layout.id}" is defined twice.`);
      layoutIds.add(layout.id);
      checkLayout(name, definition, layout);
    }
    const tweakIds = new Set<string>();
    for (const tweak of definition.tweaks) {
      if (!tweakSchema.safeParse(tweak).success)
        throw new Error(`${name}: tweak "${tweak.id}" is malformed.`);
      if (tweakIds.has(tweak.id)) throw new Error(`${name}: tweak "${tweak.id}" is defined twice.`);
      tweakIds.add(tweak.id);
      if (!definition.layouts.some((layout) => describeTweak(definition, layout.id, tweak))) {
        throw new Error(`${name}: tweak "${tweak.id}" points at no choice field in any layout.`);
      }
    }
    byType.set(definition.type, definition);
  }
  const fonts = options.fonts.map((font, index) => {
    const parsed = fontChoiceSchema.safeParse(font);
    if (!parsed.success) {
      throw new Error(
        `Font ${index + 1} is malformed: it needs an id of lowercase words joined by hyphens and a label of 1 to 60 characters, and nothing else.`,
      );
    }
    return parsed.data;
  });
  if (new Set(fonts.map((font) => font.id)).size !== fonts.length) {
    throw new Error("A font is listed twice.");
  }
  const blocks = [...byType.values()];
  return {
    get: (type) => byType.get(type),
    list: () => blocks,
    fonts: () => fonts,
  };
}

// ---------------------------------------------------------------------------
// Validating one section
// ---------------------------------------------------------------------------

export type SectionErrorCode =
  /** The value is not a section at all (no id, a block name that is not text…). */
  | "invalid-section"
  | "unknown-block"
  | "unknown-layout"
  /** The block may not be used where the section is (a footer block on a page). */
  | "wrong-placement"
  | "invalid-props"
  /**
   * The properties passed their schema but reading them changed them: a fault in
   * the block's definition. Refused, so a section is never stored differently
   * from how it was written.
   */
  | "changed-by-reading"
  /** Reading the section threw an error inside a schema: also a fault in a block's definition. */
  | "reading-failed";

export interface SectionError {
  code: SectionErrorCode;
  /** The first problem, in plain language. */
  message: string;
  /**
   * For `invalid-props`, and `changed-by-reading` in the properties, the path of
   * the first problem inside the section's properties; for `invalid-section`, and
   * `changed-by-reading` in the section's own fields, inside the section;
   * otherwise empty.
   */
  path: Path;
  /** Every problem found, with its path, in the same terms. */
  problems: Problem[];
}

const placementWords: Record<Placement, string> = {
  header: "at the top of every page",
  footer: "at the bottom of every page",
  page: "on a page",
};

function sectionError(code: SectionErrorCode, problems: Problem[]): SectionError {
  const first = problems[0];
  return {
    code,
    message: first?.message ?? "This section can't be used. Try again.",
    path: first?.path ?? [],
    problems,
  };
}

const single = (code: SectionErrorCode, message: string): SectionError =>
  sectionError(code, [{ code: "not-allowed", path: [], message }]);

/** The section error for problems from `readExactly`: a fault keeps its own code. */
function readError(problems: Problem[], otherwise: SectionErrorCode): SectionError {
  const first = problems[0]?.code;
  const code = first === "changed-by-reading" || first === "reading-failed" ? first : otherwise;
  return sectionError(code, problems);
}

/**
 * Checks one section against a registry: it is shaped like a section, its block
 * exists, its layout exists on that block, its properties pass that layout's
 * schema, and, when `placement` is given, the block may be used there. Returns the
 * caller's own section on success (exactly what was given), or an error whose
 * problems name each field by its label and carry its path.
 *
 * The schemas only ever read a private copy (`readExactly`), so validating never
 * changes the caller's value, whatever a schema does. A result that differs from
 * what was given in any way is refused with `changed-by-reading`, and a schema
 * that throws with `reading-failed`: both are faults in a block's definition,
 * which `findFieldProblems` should have caught, and storing a changed form would
 * break undo and stored changes. An accepted section has been read twice (copied,
 * then compared); the block, layout and properties checked are taken from the result.
 * A `-0` in the properties is refused as a problem in the properties. Never
 * throws: a registry or options that throw give `reading-failed` too.
 *
 * Checking every section of a site, and anything that spans nodes (links, pictures,
 * unique ids), is the site invariants' job.
 */
export function validateSection(
  section: unknown,
  registry: BlockRegistry,
  options: { placement?: Placement } = {},
): Result<Section, SectionError> {
  // Nothing may throw out of here: not the input, a schema or a rule's message
  // (readExactly already turns those into problems), and not the registry or the
  // options either. Whatever throws is a fault, not the person's doing.
  try {
    return checkSection(section, registry, options);
  } catch {
    const message = faultMessage("section", "save");
    return fail(sectionError("reading-failed", [{ code: "reading-failed", path: [], message }]));
  }
}

function checkSection(
  section: unknown,
  registry: BlockRegistry,
  options: { placement?: Placement },
): Result<Section, SectionError> {
  // A section holds no number of its own, so a -0 can only be in the properties,
  // which are read next with the layout's schema and named by its labels.
  const shaped = readExactly(sectionSchema, section, "section", "save", { negativeZero: "later" });
  if (!shaped.ok) return fail(readError(shaped.error, "invalid-section"));
  // Everything below reads the validated result, never the caller's value again:
  // it was read exactly twice (copied, then compared), so a getter that answers
  // differently later cannot change what is checked.
  const value = shaped.value.read as Section;
  const placement = options.placement;
  const definition = registry.get(value.block);
  if (!definition) {
    return fail(
      single(
        "unknown-block",
        "This kind of section isn't available. Choose another kind of section.",
      ),
    );
  }
  const layout = layoutOf(definition, value.layout);
  if (!layout) {
    return fail(
      single(
        "unknown-layout",
        `“${definition.label}” doesn't have that layout. Choose one of its layouts.`,
      ),
    );
  }
  if (placement !== undefined && definition.placement !== placement) {
    return fail(
      single(
        "wrong-placement",
        `“${definition.label}” can't go ${placementWords[placement]}. Choose a section made for that place.`,
      ),
    );
  }
  // `value.props` is private (the copy the section was read from), so this read
  // copies only data no one else holds, and compares the result with it.
  const props = readExactly(layout.schema, value.props, "section", "save");
  if (!props.ok) return fail(readError(props.error, "invalid-props"));
  // The caller's own value, which was found to be exactly this section.
  return ok(section as Section);
}
