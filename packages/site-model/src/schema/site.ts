// The site: a typed tree of pages and sections (docs/site-model.md, "Shape").
// Every object is strict: a key the schema does not name is an error, because
// anything an AI or a damaged file adds must be noticed, not kept or dropped.

import * as z from "zod";

import { assetIdSchema, factIdSchema, pageIdSchema, sectionIdSchema, siteIdSchema } from "../ids";
import { assetSchema } from "./asset";
import { brandSchema } from "./brand";
import { briefSchema } from "./brief";
import { field } from "./labels";
import { limits } from "./limits";
import { pathSchema } from "./path";

/** A block type or layout id: a lowercase letter, then lowercase letters, digits and hyphens. */
const nameLike = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^[a-z][a-z0-9-]*$/u);

export const blockTypeSchema = nameLike(limits.blockType);
export const layoutIdSchema = nameLike(limits.layoutId);

/**
 * A section: one block, in one of its layouts, with that block's properties.
 * `props` is checked against the block's schema through a registry
 * (`validateSection`), since the site schema does not know the blocks.
 */
export const sectionSchema = field(
  z.strictObject({
    id: sectionIdSchema,
    block: blockTypeSchema,
    layout: layoutIdSchema,
    props: z.unknown(),
    hidden: field(z.boolean(), {
      label: "Hidden",
      help: "A hidden section stays in your site but isn't shown to visitors.",
    }).exactOptional(),
  }),
  { label: "Section", help: "One part of a page." },
);

/**
 * The last part of a page's address: "" for the home page, otherwise lowercase
 * letters and digits in words joined by single hyphens ("cake-orders").
 */
export const slugSchema = field(
  z
    .string()
    .max(limits.slug)
    .regex(/^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/u),
  {
    label: "Page address",
    help: "Lowercase words joined by hyphens, such as cake-orders. The home page has none.",
  },
);

export const pageSchema = field(
  z.strictObject({
    id: pageIdSchema,
    slug: slugSchema,
    title: field(z.string().min(1).max(limits.pageTitle), {
      label: "Page name",
      help: "The page's name, shown in the menu and at the top of the browser.",
    }),
    description: field(z.string().max(limits.pageDescription), {
      label: "Search description",
      help: "A sentence or two shown under the page's name in search results.",
    }),
    sections: field(z.array(sectionSchema).max(limits.sectionsPerPage), {
      label: "Sections",
      help: "The parts of the page, from top to bottom.",
    }),
  }),
  { label: "Page", help: "One page of your site." },
);

/**
 * A fact the AI wrote but the brief did not give (a price, an opening time):
 * the section and the path of the value inside its properties, and why.
 */
export const unconfirmedFactSchema = field(
  z.strictObject({
    id: factIdSchema,
    sectionId: sectionIdSchema,
    path: pathSchema,
    reason: field(z.string().min(1).max(limits.factReason), {
      label: "Why to check this",
      help: "What the AI guessed and why you should check it.",
    }),
  }),
  { label: "Detail to check", help: "Something the AI wrote that you haven't confirmed yet." },
);

/** BCP 47 in its common form: a language, then optional subtags ("en", "en-GB", "zh-Hant-TW"). */
export const languageSchema = field(
  z
    .string()
    .max(limits.language)
    .regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u),
  {
    label: "Site language",
    help: "The language your site is written in, such as English (UK).",
  },
);

const assetsSchema = z.record(assetIdSchema, assetSchema).superRefine((assets, context) => {
  const entries = Object.entries(assets);
  if (entries.length > limits.assets) {
    context.addIssue({
      code: "too_big",
      origin: "array",
      maximum: limits.assets,
      inclusive: true,
      input: assets,
      message: `A site can hold at most ${limits.assets} pictures.`,
    });
  }
  for (const [key, asset] of entries) {
    if (asset.id !== key) {
      context.addIssue({
        code: "custom",
        path: [key, "id"],
        input: asset.id,
        message: "A picture is filed under a different name from its own. Add the picture again.",
      });
    }
  }
});

export const siteSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: siteIdSchema,
  name: field(z.string().min(1).max(limits.siteName), {
    label: "Site name",
    help: "Usually your business name. It appears in the browser tab and in search results.",
  }),
  language: languageSchema,
  brief: field(briefSchema, {
    label: "About your business",
    help: "What you told us about your business.",
  }),
  brand: field(brandSchema, {
    label: "Look",
    help: "Your brand colours, fonts and style.",
  }),
  shared: z.strictObject({
    header: field(sectionSchema, {
      label: "Top of every page",
      help: "The section shown at the top of every page, usually your name and menu.",
    }),
    footer: field(sectionSchema, {
      label: "Bottom of every page",
      help: "The section shown at the bottom of every page, usually contact details.",
    }),
  }),
  pages: field(z.array(pageSchema).min(1).max(limits.pages), {
    label: "Pages",
    help: "The pages of your site, in the order they appear in the menu.",
  }),
  assets: field(assetsSchema, {
    label: "Pictures",
    help: "The pictures you have added to your site.",
  }),
  unconfirmed: field(z.array(unconfirmedFactSchema).max(limits.unconfirmed), {
    label: "Details to check",
    help: "Things the AI wrote that you haven't confirmed yet.",
  }),
});

export type Section = z.infer<typeof sectionSchema>;
export type Page = z.infer<typeof pageSchema>;
export type UnconfirmedFact = z.infer<typeof unconfirmedFactSchema>;
export type Site = z.infer<typeof siteSchema>;
