// The operations: every change to a site is one of these (docs/site-model.md,
// "Operations"). Each is a strict object with a `type`, read through the
// package's guarded readers before anything is applied, so an operation from a
// model or a request is checked exactly like a site read from disk.
//
// Conventions every operation follows:
// - An operation that creates a node carries the node's new id (and, for a copy,
//   the new ids of the details to check that come with it): applying one never
//   makes an id, so the browser's working copy and the server get the same result.
// - A patch names only the keys it changes. `null` means "leave this key out"
//   (it removes an optional key), so an inverse can say a key was absent without
//   ever holding `undefined`, which the schemas refuse and JSON drops. A key that
//   is required cannot be removed: its schema does not accept `null`.
// - Every optional key is exact-optional: a key holding `undefined` is a problem.
//
// - Content written into a section (`setProp`'s and `insertItem`'s `value`,
//   `setLayout`'s `props`) is any JSON value here; it is checked against the
//   section's block, with the field's label, once it is in place
//   (`validateSection`). An operation is added by adding its schema to
//   `opVariants` and to `opSchema`'s list, its handler to `apply.ts`, and a case
//   to `touches.ts` (docs/site-model.md, "Adding an operation").

import * as z from "zod";

import { assetIdSchema, factIdSchema, pageIdSchema, sectionIdSchema } from "../ids";
import { assetSchema } from "../schema/asset";
import { brandColorsSchema, brandSchema } from "../schema/brand";
import { briefSchema } from "../schema/brief";
import { field } from "../schema/labels";
import { limits } from "../schema/limits";
import { pathSchema } from "../schema/path";
import {
  languageSchema,
  layoutIdSchema,
  pageSchema,
  sectionSchema,
  siteSchema,
  unconfirmedFactSchema,
} from "../schema/site";

/** Who made a change: the owner, directly, or the AI. Some changes are the owner's alone. */
export const actorSchema = z.enum(["owner", "ai"]);
export type Actor = z.infer<typeof actorSchema>;

/** Where the shared sections live: the top and the bottom of every page. */
export const sharedSlotSchema = z.enum(["header", "footer"]);
export type SharedSlot = z.infer<typeof sharedSlotSchema>;

// ---------------------------------------------------------------------------
// Labelled pieces, so a problem in an operation is named the way the interface
// names it ("“Page name” is too long…").
// ---------------------------------------------------------------------------

const pageRef = field(pageIdSchema, { label: "Page", help: "The page this change is for." });
const sectionRef = field(sectionIdSchema, {
  label: "Section",
  help: "The section this change is for.",
});
const assetRef = field(assetIdSchema, {
  label: "Picture",
  help: "The picture this change is for.",
});
const factRef = field(factIdSchema, {
  label: "Detail to check",
  help: "The detail to check this change is for.",
});

const position = (max: number, help: string) =>
  field(z.int().min(0).max(max), { label: "Position", help });

/** An optional key of the brief, which a patch may remove with `null`. */
const removable = <T extends z.ZodType>(optional: z.ZodExactOptional<T>) =>
  optional.unwrap().nullable().exactOptional();

/** Every key of a group made optional, exactly: a key holding `undefined` is a problem. */
function exactPartial<Shape extends Record<string, z.ZodType>>(
  shape: Shape,
): z.ZodObject<{ [Key in keyof Shape]: z.ZodExactOptional<Shape[Key]> }, z.core.$strict> {
  const partial: Record<string, z.ZodType> = {};
  for (const [key, schema] of Object.entries(shape)) partial[key] = schema.exactOptional();
  return z.strictObject(partial) as z.ZodObject<
    { [Key in keyof Shape]: z.ZodExactOptional<Shape[Key]> },
    z.core.$strict
  >;
}

// ---------------------------------------------------------------------------
// Patches
// ---------------------------------------------------------------------------

const brief = briefSchema.shape;

/**
 * A change to the brief: the keys it names, each replaced whole (a list too).
 * `null` removes an optional key; the description and the goals cannot be removed.
 */
export const briefPatchSchema = field(
  z.strictObject({
    description: brief.description.exactOptional(),
    businessType: removable(brief.businessType),
    location: removable(brief.location),
    goals: brief.goals.exactOptional(),
    audience: removable(brief.audience),
    tone: removable(brief.tone),
    pack: removable(brief.pack),
  }),
  { label: "About your business", help: "What you told us about your business." },
);
export type BriefPatch = z.infer<typeof briefPatchSchema>;

const brand = brandSchema.shape;

/**
 * A change to the look: the keys it names, at any depth; the colours, the fonts
 * and the voice are groups whose keys are patched one by one, and the words to
 * avoid are a list replaced whole. Every key of the look is required, so nothing
 * can be removed.
 */
export const brandPatchSchema = field(
  z.strictObject({
    locked: brand.locked.exactOptional(),
    color: field(exactPartial(brandColorsSchema.shape), {
      label: "Brand colours",
      help: "The colours your site is made from.",
    }).exactOptional(),
    type: field(exactPartial(brand.type.shape), {
      label: "Fonts",
      help: "The fonts your site uses, and how large they are.",
    }).exactOptional(),
    space: brand.space.exactOptional(),
    radius: brand.radius.exactOptional(),
    voice: field(exactPartial(brand.voice.shape), {
      label: "Voice",
      help: "How your site should sound when the AI writes for it.",
    }).exactOptional(),
  }),
  { label: "Look", help: "Your brand colours, fonts and style." },
);
export type BrandPatch = z.infer<typeof brandPatchSchema>;

const page = pageSchema.shape;

/** A change to a page's address, name or search description. None can be removed. */
export const pagePatchSchema = field(
  z.strictObject({
    slug: page.slug.exactOptional(),
    title: page.title.exactOptional(),
    description: page.description.exactOptional(),
  }),
  { label: "Page", help: "The page's address, name and search description." },
);
export type PagePatch = z.infer<typeof pagePatchSchema>;

// ---------------------------------------------------------------------------
// The operations
// ---------------------------------------------------------------------------

const newSection = field(sectionSchema, { label: "Section", help: "The section to add." });

/** Renames the site. */
export const setSiteNameOpSchema = z.strictObject({
  type: z.literal("setSiteName"),
  name: siteSchema.shape.name,
});

/**
 * Changes the language the site is written in (what browsers and screen readers
 * are told). It translates nothing.
 */
export const setSiteLanguageOpSchema = z.strictObject({
  type: z.literal("setSiteLanguage"),
  language: languageSchema,
});

/** Changes what the owner told us about the business. */
export const setBriefOpSchema = z.strictObject({
  type: z.literal("setBrief"),
  patch: briefPatchSchema,
});

/** Changes the look. Refused from the AI while the look is locked, and always for the lock itself. */
export const setBrandOpSchema = z.strictObject({
  type: z.literal("setBrand"),
  patch: brandPatchSchema,
});

/** Adds a page, with any sections it holds, at a place in the menu. */
export const addPageOpSchema = z.strictObject({
  type: z.literal("addPage"),
  page: field(pageSchema, { label: "Page", help: "The page to add." }),
  index: position(limits.pages, "Where the page goes in the menu, counting from 0."),
});

/** Removes a page, its sections and the details to check in them. */
export const removePageOpSchema = z.strictObject({
  type: z.literal("removePage"),
  pageId: pageRef,
});

/** Moves a page to another place in the menu. */
export const movePageOpSchema = z.strictObject({
  type: z.literal("movePage"),
  pageId: pageRef,
  index: position(limits.pages - 1, "Where the page goes in the menu, counting from 0."),
});

/** Changes a page's address, name or search description. */
export const updatePageOpSchema = z.strictObject({
  type: z.literal("updatePage"),
  pageId: pageRef,
  patch: pagePatchSchema,
});

/** Adds a section to a page. The shared sections are replaced, never added. */
export const addSectionOpSchema = z.strictObject({
  type: z.literal("addSection"),
  pageId: pageRef,
  section: newSection,
  index: position(limits.sectionsPerPage, "Where the section goes on the page, counting from 0."),
});

/** Removes a section of a page and the details to check in it. */
export const removeSectionOpSchema = z.strictObject({
  type: z.literal("removeSection"),
  sectionId: sectionRef,
});

/**
 * Moves a section of a page to a place on the same page or another. `index` is
 * its place on that page once it has moved.
 */
export const moveSectionOpSchema = z.strictObject({
  type: z.literal("moveSection"),
  sectionId: sectionRef,
  toPageId: field(pageIdSchema, { label: "Page", help: "The page the section moves to." }),
  index: position(
    limits.sectionsPerPage - 1,
    "Where the section goes on that page, counting from 0.",
  ),
});

/**
 * Copies a section of a page to just below it. The copy's id, and one new id for
 * each detail to check in the section (in the order those details are listed), are
 * carried by the operation; the copied details go to the end of the list.
 */
export const duplicateSectionOpSchema = z.strictObject({
  type: z.literal("duplicateSection"),
  sectionId: sectionRef,
  newSectionId: field(sectionIdSchema, { label: "Section", help: "The new id of the copy." }),
  newFactIds: field(z.array(factIdSchema).max(limits.unconfirmed), {
    label: "Details to check",
    help: "A new id for each detail to check in the section, in the order they are listed.",
  }),
});

/**
 * Hides a section or shows it again. `true` and `false` are written as given;
 * `null` leaves the key out (a section with no `hidden` is shown).
 */
export const setHiddenOpSchema = z.strictObject({
  type: z.literal("setHidden"),
  sectionId: sectionRef,
  hidden: field(z.boolean().nullable(), {
    label: "Hidden",
    help: "A hidden section stays in your site but isn't shown to visitors.",
  }),
});

/**
 * Replaces the section at the top or the bottom of every page with another
 * section, made from a block for that place. The details to check in the old one
 * are removed with it.
 */
export const replaceSharedOpSchema = z.strictObject({
  type: z.literal("replaceShared"),
  slot: field(sharedSlotSchema, {
    label: "Place",
    help: "The top or the bottom of every page.",
  }),
  section: newSection,
});

/** Adds a picture to the site's pictures. */
export const addAssetOpSchema = z.strictObject({
  type: z.literal("addAsset"),
  asset: field(assetSchema, { label: "Picture", help: "The picture to add." }),
});

/** Removes a picture from the site's pictures. */
export const removeAssetOpSchema = z.strictObject({
  type: z.literal("removeAsset"),
  assetId: assetRef,
});

/**
 * Marks something in a section as a detail to check, at `index` in the list (at
 * the end when left out).
 */
export const flagUnconfirmedOpSchema = z.strictObject({
  type: z.literal("flagUnconfirmed"),
  fact: unconfirmedFactSchema,
  index: position(
    limits.unconfirmed,
    "Where the detail goes in the list, counting from 0. Leave it out for the end.",
  ).exactOptional(),
});

/** Clears a detail to check. Only the owner can. */
export const confirmFactOpSchema = z.strictObject({
  type: z.literal("confirmFact"),
  factId: factRef,
});

// ---------------------------------------------------------------------------
// Inside a section
// ---------------------------------------------------------------------------

/**
 * Content for a section: any JSON value, checked against the section's block
 * once it is in place. A key holding `undefined` is refused: leave the key out.
 */
const content = (help: string) =>
  field(
    // Declared to return a boolean, so TypeScript does not narrow the type to
    // "anything but undefined": content is `unknown` until its block reads it.
    z.unknown().refine((value): boolean => value !== undefined, {
      message: "Something in this change is empty. Fill it in, or leave it out, and try again.",
    }),
    { label: "Content", help },
  ).exactOptional();

/** A part of a section's content: a field, or something inside one. */
const contentPath = field(pathSchema, {
  label: "Part of the section",
  help: "Which part of the section this change is for, from the outside in.",
});

/**
 * A list in a section's content. One step shorter than a path may be, so the
 * path of each entry in it (the list's path and a position) is a path too.
 */
const listPath = field(pathSchema.max(limits.pathDepth - 1), {
  label: "List",
  help: "The list in the section this change is for, from the outside in.",
});

/**
 * Writes a value into a section's content at `path`: replacing what is there,
 * switching an optional field on, or, with `null`, switching it off (an optional
 * field only: a required one is then missing and refused). With no `value`, the
 * field's starting value is written (an optional field, or an entry of a list).
 * The empty path is the whole content.
 */
export const setPropOpSchema = z.strictObject({
  type: z.literal("setProp"),
  sectionId: sectionRef,
  path: contentPath,
  value: content(
    "What to put there. Leave it out to start from the usual starting content; null switches an optional part off.",
  ),
});

/**
 * Adds an entry to a list at `index` (0 to the number of entries). With no
 * `value`, the list's starting entry is added.
 */
export const insertItemOpSchema = z.strictObject({
  type: z.literal("insertItem"),
  sectionId: sectionRef,
  path: listPath,
  index: position(limits.listItems, "Where the entry goes in the list, counting from 0."),
  value: content("The entry to add. Leave it out to add the list's usual starting entry."),
});

/** Removes the entry at `index` from a list, and the details to check in it. */
export const removeItemOpSchema = z.strictObject({
  type: z.literal("removeItem"),
  sectionId: sectionRef,
  path: listPath,
  index: position(limits.listItems - 1, "Which entry to remove, counting from 0."),
});

/** Moves the entry at `from` in a list to `to` (its place once moved). */
export const moveItemOpSchema = z.strictObject({
  type: z.literal("moveItem"),
  sectionId: sectionRef,
  path: listPath,
  from: position(limits.listItems - 1, "Which entry to move, counting from 0."),
  to: position(limits.listItems - 1, "Where the entry goes in the list, counting from 0."),
});

/**
 * Changes a section's layout. Without `props`, what the two layouts share is
 * kept and everything else starts from the new layout's starting content; with
 * `props`, that is the section's content in the new layout (undo uses it to
 * bring back the earlier content exactly).
 */
export const setLayoutOpSchema = z.strictObject({
  type: z.literal("setLayout"),
  sectionId: sectionRef,
  layout: field(layoutIdSchema, {
    label: "Layout",
    help: "The layout the section changes to.",
  }),
  props: content(
    "The section's content in the new layout. Leave it out to keep what the layouts share.",
  ),
});

/**
 * Each operation's schema, by its type. Reading an operation picks its schema by
 * `type` first, so a problem is named by that operation's own labels.
 */
export const opVariants = {
  setSiteName: setSiteNameOpSchema,
  setSiteLanguage: setSiteLanguageOpSchema,
  setBrief: setBriefOpSchema,
  setBrand: setBrandOpSchema,
  addPage: addPageOpSchema,
  removePage: removePageOpSchema,
  movePage: movePageOpSchema,
  updatePage: updatePageOpSchema,
  addSection: addSectionOpSchema,
  removeSection: removeSectionOpSchema,
  moveSection: moveSectionOpSchema,
  duplicateSection: duplicateSectionOpSchema,
  setHidden: setHiddenOpSchema,
  replaceShared: replaceSharedOpSchema,
  addAsset: addAssetOpSchema,
  removeAsset: removeAssetOpSchema,
  flagUnconfirmed: flagUnconfirmedOpSchema,
  confirmFact: confirmFactOpSchema,
  setProp: setPropOpSchema,
  insertItem: insertItemOpSchema,
  removeItem: removeItemOpSchema,
  moveItem: moveItemOpSchema,
  setLayout: setLayoutOpSchema,
} as const;

/**
 * Every operation, as one schema: for the AI's tools (`z.toJSONSchema(opSchema)`),
 * and for the `Op` type. Applying reads an operation with its own variant.
 */
export const opSchema = z.discriminatedUnion("type", [
  setSiteNameOpSchema,
  setSiteLanguageOpSchema,
  setBriefOpSchema,
  setBrandOpSchema,
  addPageOpSchema,
  removePageOpSchema,
  movePageOpSchema,
  updatePageOpSchema,
  addSectionOpSchema,
  removeSectionOpSchema,
  moveSectionOpSchema,
  duplicateSectionOpSchema,
  setHiddenOpSchema,
  replaceSharedOpSchema,
  addAssetOpSchema,
  removeAssetOpSchema,
  flagUnconfirmedOpSchema,
  confirmFactOpSchema,
  setPropOpSchema,
  insertItemOpSchema,
  removeItemOpSchema,
  moveItemOpSchema,
  setLayoutOpSchema,
]);

export type Op = z.infer<typeof opSchema>;
export type OpType = Op["type"];
/** The operation of one type: `OpOf<"addPage">`. */
export type OpOf<T extends OpType> = Extract<Op, { type: T }>;

/** The operation types, in the order they are listed. */
export const opTypes = Object.keys(opVariants) as OpType[];
