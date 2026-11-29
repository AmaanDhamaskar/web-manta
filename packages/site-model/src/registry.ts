// The interface blocks implement (docs/site-model.md, "Blocks and the registry").
// site-model does not know the blocks: `packages/blocks` builds a registry with
// `createRegistry`, and everything that validates a section takes it as an argument.

import * as z from "zod";

import { fontIdSchema } from "./schema/brand";
import { describeFieldAt } from "./schema/fields";
import { pathSchema, type Path } from "./schema/path";
import { readExactly, type Problem } from "./schema/problems";
import { fail, ok, type Result } from "./schema/result";
import { blockTypeSchema, layoutIdSchema, sectionSchema, type Section } from "./schema/site";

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
 * The schema of a layout's properties: a strict object whose every field has a
 * label and help text (`findFieldProblems` reports any that do not), and whose
 * parsed value equals its input (no defaults or transforms), so a stored site
 * round-trips exactly.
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

/**
 * A registry over `blocks` and `fonts`. It checks what can be checked once, at
 * start-up, and throws (a mistake in a block definition, not something a person
 * can fix): a block type or layout id that is malformed or repeated, a block with
 * no layouts, a tweak that is malformed or points at no choice field, defaults
 * that fail their layout's schema, and a font listed twice.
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
      const defaults = layout.schema.safeParse(definition.defaults(layout.id));
      if (!defaults.success) {
        throw new Error(
          `${name}: the defaults for layout "${layout.id}" fail its schema: ${defaults.error.issues
            .map((issue) => `${issue.path.map(String).join(".")} ${issue.message}`)
            .join("; ")}`,
        );
      }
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
  const fonts = options.fonts.map((font) => fontChoiceSchema.parse(font));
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
 * break undo and stored changes.
 *
 * Checking every section of a site, and anything that spans nodes (links, pictures,
 * unique ids), is the site invariants' job.
 */
export function validateSection(
  section: unknown,
  registry: BlockRegistry,
  options: { placement?: Placement } = {},
): Result<Section, SectionError> {
  const shaped = readExactly(sectionSchema, section, "section", "save");
  if (!shaped.ok) return fail(readError(shaped.error, "invalid-section"));
  // The caller's own value, which `readExactly` found to be exactly a section.
  const value = section as Section;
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
  if (options.placement !== undefined && definition.placement !== options.placement) {
    return fail(
      single(
        "wrong-placement",
        `“${definition.label}” can't go ${placementWords[options.placement]}. Choose a section made for that place.`,
      ),
    );
  }
  const props = readExactly(layout.schema, value.props, "section", "save");
  if (!props.ok) return fail(readError(props.error, "invalid-props"));
  return ok(value);
}
