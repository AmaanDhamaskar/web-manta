// The shared value types blocks build their properties from, so links, pictures
// and text behave the same everywhere (docs/site-model.md, "Shared value types").

import * as z from "zod";

import { assetIdSchema, pageIdSchema, sectionIdSchema } from "../ids";
import { field, fieldMeta } from "./labels";
import { limits } from "./limits";

/**
 * A phone number as people write it: an optional leading "+", then digits,
 * spaces, brackets and hyphens, starting with a digit or "(" and ending with a
 * digit, with 7 to 15 digits in all ("(0113) 496 0000", "+44 113 496 0000").
 */
const phonePattern = /^(?=(?:[^0-9]*[0-9]){7,15}[^0-9]*$)\+?[0-9(][0-9 ()-]*[0-9]$/u;

const linkTargetSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("page"), pageId: pageIdSchema }),
  z.strictObject({ kind: z.literal("section"), sectionId: sectionIdSchema }),
  z.strictObject({
    kind: z.literal("url"),
    // Zod's URL check trims the text and deletes tabs and line breaks from it as it
    // reads. Text with any space or control character is refused first, so an
    // accepted address is always returned exactly as written.
    href: field(
      z
        .string()
        .max(limits.url)
        .regex(/^[^\s\p{Cc}]+$/u)
        .check(z.httpUrl()),
      {
        label: "Web address",
        help: "The full address of the other website, starting with https://.",
      },
    ),
  }),
  z.strictObject({
    kind: z.literal("phone"),
    number: field(z.string().max(limits.phone).regex(phonePattern), {
      label: "Phone number",
      help: "The number people should call, with the area code, such as (0113) 496 0000.",
    }),
  }),
  z.strictObject({
    kind: z.literal("email"),
    address: field(z.email().max(limits.email), {
      label: "Email address",
      help: "The address messages should go to, such as hello@example.com.",
    }),
  }),
]);

/**
 * A link: the words people click, and where it goes. A page or a section of
 * this site (by id), another website, a phone number to call or an address to email.
 */
export const linkSchema = z
  .strictObject({
    label: field(z.string().min(1).max(limits.linkLabel).regex(/\S/u), {
      label: "Link text",
      help: "The words people click, such as “Order a cake”.",
    }),
    to: field(linkTargetSchema, {
      label: "Where it goes",
      help: "A page or section of your site, another website, a phone number or an email address.",
    }),
  })
  .register(fieldMeta, {
    kind: "link",
    label: "Link",
    help: "Words people can click, and where they lead.",
  });

/**
 * A picture. Without an `assetId` the site shows a neutral placeholder, and
 * `wanted` says what the picture should show. `alt` is read aloud to people who
 * can't see the picture; it is "" only for a decorative picture, which the
 * block must declare.
 */
export const imageSchema = z
  .strictObject({
    assetId: assetIdSchema.exactOptional(),
    alt: field(z.string().max(limits.imageAlt), {
      label: "Picture description",
      help: "Describe the picture in a sentence. It is read aloud to people who can't see it.",
    }),
    wanted: field(z.string().max(limits.imageWanted), {
      label: "What the picture should show",
      help: "A note for you about the photo to put here, such as “the shop front in the morning”.",
    }).exactOptional(),
  })
  .register(fieldMeta, {
    kind: "image",
    label: "Picture",
    help: "A photo or image, with a description for people who can't see it.",
  });

/**
 * Formatted text in a small Markdown subset: bold, italic, links and lists.
 * A block may give a lower limit with `.max()`.
 */
export const richTextSchema = z.string().max(limits.richText).register(fieldMeta, {
  kind: "richText",
  label: "Text",
  help: "A few sentences. You can make words bold or italic, add links and make lists.",
});

export type Link = z.infer<typeof linkSchema>;
export type LinkTarget = Link["to"];
export type Image = z.infer<typeof imageSchema>;
export type RichText = z.infer<typeof richTextSchema>;
