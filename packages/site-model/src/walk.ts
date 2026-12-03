// The one schema-directed walker (docs/site-model.md, "Finding links, pictures and
// text"): every link, picture, bare address and piece of formatted text in a
// section's content, each with its path, found by following the block's schema
// for the section's layout and never by guessing at the shape of a value. The
// invariants, `createRegistry`'s check on starting values, the checks (M6) and the
// harness (M3) all read a section's content through it.
//
// It follows the field readers' own descriptions (`describeFieldAt`), so a value
// is a link, a picture, an address or formatted text exactly when the readers say
// its field is one: shared values are recognised from the definition Zod parses
// with, never from what a value looks like.
//
// `registry.ts` imports this file (for `createRegistry`), and this file imports
// `validateSection` from it. Neither uses the other while it is being loaded, so
// the cycle is harmless.

import type * as z from "zod";

import type { SectionId } from "./ids";
import type { SectionPlace } from "./ops/locate";
import {
  layoutOf,
  validateSection,
  type BlockRegistry,
  type Placement,
  type SectionError,
} from "./registry";
import type { EmailAddress, WebAddress } from "./schema/addresses";
import { describeFieldAt, type FieldDescription } from "./schema/fields";
import { parseSite } from "./schema/parse-site";
import type { Path } from "./schema/path";
import { faultMessage, type Problem } from "./schema/problems";
import { fail, ok, type Result } from "./schema/result";
import { copyPlain } from "./schema/same-value";
import type { Section, Site } from "./schema/site";
import type { Image, Link, RichText } from "./schema/values";

/** What every value found has: where it is in the content, and the label of its field. */
interface FoundBase {
  /** From the root of the content walked (a section's properties): `["items", 2, "action"]`. */
  path: Path;
  /**
   * The label of the field it is in, as a person sees it ("Button", "Menu link");
   * a list's entries carry the label of the list's item.
   */
  label: string;
}

/** A link, with where it goes: a page or a section of the site, a web address, a phone number or an email address (`link.to.kind`). */
export interface FoundLink extends FoundBase {
  kind: "link";
  link: Link;
}

/** A picture: its file (`picture.assetId`, absent for a placeholder), its description and whether it is only decoration. */
export interface FoundPicture extends FoundBase {
  kind: "picture";
  picture: Image;
}

/** A bare web address (a booking page, a form's destination). */
export interface FoundWebAddress extends FoundBase {
  kind: "webAddress";
  address: WebAddress;
}

/** A bare email address (where a form's messages go). */
export interface FoundEmailAddress extends FoundBase {
  kind: "emailAddress";
  address: EmailAddress;
}

/**
 * A piece of formatted text, whole. The links written inside it are not taken
 * apart here: that is the renderer's to read (M2), and every address in them is
 * checked with `isSafeLinkAddress`.
 */
export interface FoundText extends FoundBase {
  kind: "richText";
  text: RichText;
}

export type Found = FoundLink | FoundPicture | FoundWebAddress | FoundEmailAddress | FoundText;

/** The kinds of value the walker reports, and the word for one whose field has no label. */
const fallbackLabels = {
  link: "Link",
  image: "Picture",
  webAddress: "Web address",
  emailAddress: "Email address",
  richText: "Text",
} as const;

/**
 * The description of a whole schema, made once per schema object: a block's
 * schemas are made when its file is loaded and never change, and the walker runs
 * on every section of a site. `null` records a schema that could not be
 * described. Never handed out, so no caller can change it.
 */
const descriptions = new WeakMap<object, FieldDescription | null>();

/** The description of `schema` as a whole, or undefined if the readers find none. May throw for a schema whose getters throw. */
function describeWhole(schema: z.ZodType): FieldDescription | undefined {
  const cached = descriptions.get(schema);
  if (cached !== undefined) return cached ?? undefined;
  const described = describeFieldAt(schema, []) ?? null;
  descriptions.set(schema, described);
  return described ?? undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function collect(field: FieldDescription, value: unknown, path: Path, out: Found[]): void {
  switch (field.kind) {
    case "link":
      out.push({
        kind: "link",
        path,
        label: field.label ?? fallbackLabels.link,
        link: value as Link,
      });
      return;
    case "image":
      out.push({
        kind: "picture",
        path,
        label: field.label ?? fallbackLabels.image,
        picture: value as Image,
      });
      return;
    case "webAddress":
    case "emailAddress":
      out.push({
        kind: field.kind,
        path,
        label: field.label ?? fallbackLabels[field.kind],
        address: value as string,
      });
      return;
    case "richText":
      out.push({
        kind: "richText",
        path,
        label: field.label ?? fallbackLabels.richText,
        text: value as string,
      });
      return;
    case "group":
      if (!isRecord(value)) return;
      for (const inner of field.fields ?? []) {
        // An optional field that is left out is not there to report.
        if (inner.key === null || !Object.hasOwn(value, inner.key)) continue;
        collect(inner, value[inner.key], [...path, inner.key], out);
      }
      return;
    case "list":
      if (!Array.isArray(value) || field.item === undefined) return;
      for (let index = 0; index < value.length; index += 1) {
        collect(field.item, value[index], [...path, index], out);
      }
      return;
    default:
      // Text, numbers, choices and on/off hold nothing to report.
      return;
  }
}

/**
 * Every link, picture, bare address and piece of formatted text in `value`, by
 * `schema`, each with its path from the root of `value`, in the order the schema
 * lists its fields and the lists hold their entries. For a value that has already
 * passed `schema` (read through the guarded readers) and is plain data: it does
 * not check the value, and may throw for a schema whose getters throw, so every
 * caller guards it. Inside the package only.
 */
export function walkValidated(schema: z.ZodType, value: unknown): Found[] {
  const whole = describeWhole(schema);
  const out: Found[] = [];
  if (whole !== undefined) collect(whole, value, [], out);
  return out;
}

/** The section error for a fault while walking: something threw, so nothing was found. */
const walkFault = (): SectionError => {
  const message = faultMessage("section", "open");
  return {
    code: "reading-failed",
    message,
    path: [],
    problems: [{ code: "reading-failed", path: [], message }],
  };
};

/**
 * Checks `section` against its block (exactly as `validateSection` does, with the
 * placement when given) and returns every link, picture, bare address and piece of
 * formatted text in its content, with paths inside its properties. A section that
 * does not fit its block (its block or layout is not in the registry, its content
 * does not pass the layout's schema, its block is not made for `placement`) gives
 * `validateSection`'s error and nothing is reported from it: what is not known to
 * fit the schema cannot be read by it. An optional value that is left out is not
 * reported.
 *
 * The section is read once, into a private copy, which is what is checked and
 * walked; the values returned belong to the caller, who may change them. Never
 * throws: a section, registry or schema that throws gives `reading-failed`.
 */
export function walkSection(
  section: unknown,
  registry: BlockRegistry,
  options: { placement?: Placement } = {},
): Result<Found[], SectionError> {
  try {
    const copy = copyPlain(section);
    // validateSection refuses anything the copier refuses, with its own words.
    const valid = validateSection(copy.ok ? copy.value : section, registry, options);
    if (!valid.ok) return valid;
    if (!copy.ok) return fail(walkFault());
    return ok(walkContentOf(copy.value as Section, registry));
  } catch {
    return fail(walkFault());
  }
}

/**
 * The values in a section known to fit its block (checked, or unchanged since it
 * was): its layout's schema is looked up and walked. May throw for a registry or
 * schema that throws; callers guard it. Inside the package only.
 */
export function walkContentOf(section: Section, registry: BlockRegistry): Found[] {
  const definition = registry.get(section.block);
  const layout = definition === undefined ? undefined : layoutOf(definition, section.layout);
  return layout === undefined ? [] : walkValidated(layout.schema, section.props);
}

/** One section of a site and what the walker found in it. */
export interface SectionContents {
  sectionId: SectionId;
  /** Where it lives: a page's id, or `"header"` / `"footer"`. */
  place: SectionPlace;
  /** Where it is in the site: `["shared", "header"]`, `["pages", 1, "sections", 0]`. */
  path: Path;
  /** What is in it, or why it could not be read (it does not fit its block or place). */
  found: Result<Found[], SectionError>;
}

/** Where a section sits in a site, and the placement its block must have there. */
export interface SectionSlot {
  section: Section;
  place: SectionPlace;
  placement: Placement;
  path: Path;
  /** For a section of a page: the page's position, and the section's on the page. */
  pageIndex?: number;
  index?: number;
}

/** Every section of a site in order: the shared header, the shared footer, then each page's from top to bottom. */
export function sectionSlots(site: Site): SectionSlot[] {
  const slots: SectionSlot[] = [
    {
      section: site.shared.header,
      place: "header",
      placement: "header",
      path: ["shared", "header"],
    },
    {
      section: site.shared.footer,
      place: "footer",
      placement: "footer",
      path: ["shared", "footer"],
    },
  ];
  site.pages.forEach((page, pageIndex) => {
    page.sections.forEach((section, index) => {
      slots.push({
        section,
        place: page.id,
        placement: "page",
        path: ["pages", pageIndex, "sections", index],
        pageIndex,
        index,
      });
    });
  });
  return slots;
}

/**
 * The site read privately: one copy, checked with `parseSite`, which is what the
 * caller then reads (no getter of the caller's value runs again). Its problems if
 * it is not shaped like a site. Never throws. Inside the package only.
 */
export function readSitePrivately(site: unknown): Result<Site, Problem[]> {
  try {
    const copy = copyPlain(site);
    // parseSite refuses anything the copier refuses, with its own words.
    const parsed = parseSite(copy.ok ? copy.value : site);
    if (!parsed.ok) return parsed;
    if (!copy.ok) throw new Error("A value read differently the second time.");
    return ok(copy.value as Site);
  } catch {
    return fail([{ code: "reading-failed", path: [], message: faultMessage("site", "open") }]);
  }
}

/**
 * Every section of a site, in order (the shared header, the shared footer, then
 * each page's from top to bottom), each checked against its block and its place
 * and walked as `walkSection` walks one. The site is read once, into a private
 * copy, and must be shaped like a site (`parseSite`), or its problems are
 * returned. Never throws.
 */
export function walkSite(
  site: unknown,
  registry: BlockRegistry,
): Result<SectionContents[], Problem[]> {
  const read = readSitePrivately(site);
  if (!read.ok) return read;
  return ok(
    sectionSlots(read.value).map((slot): SectionContents => {
      let found: Result<Found[], SectionError>;
      try {
        const valid = validateSection(slot.section, registry, { placement: slot.placement });
        found = valid.ok ? ok(walkContentOf(slot.section, registry)) : valid;
      } catch {
        found = fail(walkFault());
      }
      return { sectionId: slot.section.id, place: slot.place, path: slot.path, found };
    }),
  );
}
