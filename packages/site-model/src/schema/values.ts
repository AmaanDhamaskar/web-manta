// The shared value types blocks build their properties from, so links, pictures
// and text behave the same everywhere (docs/site-model.md, "Shared value types").

import * as z from "zod";

import { assetIdSchema, pageIdSchema, sectionIdSchema } from "../ids";
import { emailAddressSchema, phoneNumberSchema, webAddressSchema } from "./addresses";
import { field, fieldMeta } from "./labels";
import { limits } from "./limits";

// Each target that leads outside the site uses the same rule `isSafeLinkAddress`
// applies to its kind (schema/addresses.ts), so a `Link` and formatted text agree.
const linkTargetSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("page"), pageId: pageIdSchema }),
  z.strictObject({ kind: z.literal("section"), sectionId: sectionIdSchema }),
  z.strictObject({
    kind: z.literal("url"),
    href: field(webAddressSchema, {
      label: "Web address",
      help: "The full address of the other website, starting with https://.",
    }),
  }),
  z.strictObject({
    kind: z.literal("phone"),
    number: field(phoneNumberSchema, {
      label: "Phone number",
      help: "The number people should call, with the area code, such as (0113) 496 0000.",
    }),
  }),
  z.strictObject({
    kind: z.literal("email"),
    address: field(emailAddressSchema, {
      label: "Email address",
      help: "The address messages should go to, such as hello@example.com.",
    }),
  }),
]);

/**
 * A character a person can see: not whitespace, a control character or an
 * invisible (format or default-ignorable) one, and not the blank Braille cell
 * (U+2800); but the Arabic number sign (U+0600) and end of ayah (U+06DD), two
 * format characters, are seen. Decided, with what was measured, in
 * docs/decisions.md (M2-T22); held by values.test.ts ("hasVisibleText").
 */
const visibleCharacter = /[\u0600\u06dd]|[^\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u;

/**
 * Whether `text` has a character a person can see (`visibleCharacter`). One
 * letter among spaces and invisible characters is enough. A link's words and a
 * picture's description (`isMissingDescription`) are held to it, and the blocks
 * read it through `hasVisibleCharacter`. Anything that is not text has none: it
 * answers false, and never throws.
 */
export function hasVisibleText(text: unknown): boolean {
  return typeof text === "string" && visibleCharacter.test(text);
}

/** The label of a link's words, written once so the rule's message names the field as its label does. */
const linkTextLabel = "Link text";

/**
 * A link: the words people click, and where it goes. A page or a section of
 * this site (by id), another website, a phone number to call or an address to email.
 */
export const linkSchema = z
  .strictObject({
    // `abort`: empty text is one problem ("is empty"), not that and the rule too.
    // A rule, not a pattern: the site model words a failed pattern "isn't filled
    // in correctly", which does not say what is wrong.
    label: field(
      z
        .string()
        .min(1, { abort: true })
        .max(limits.linkLabel)
        .refine(hasVisibleText, {
          message: `“${linkTextLabel}” looks empty: it has only spaces or other characters that can't be seen. Write something in it.`,
        }),
      {
        label: linkTextLabel,
        help: "The words people click, such as “Order a cake”.",
      },
    ),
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
 * can't see the picture. `decorative: true` says the picture is only decoration,
 * which is not read aloud at all: its `alt` must then be "". Any other picture
 * should have a description; one whose `alt` is empty is still accepted (a
 * picture is often added before it is described), and `isMissingDescription`
 * tells the checks it was forgotten.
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
    decorative: field(z.literal(true), {
      label: "Only decoration",
      help: "On for a picture that is only there to look good, so it isn't read aloud.",
    }).exactOptional(),
  })
  .refine((picture) => picture.decorative !== true || picture.alt === "", {
    message:
      "A picture that is only decoration isn't read aloud, so it has no description. Remove the description, or say the picture isn't only decoration.",
    path: ["alt"],
  })
  .register(fieldMeta, {
    kind: "image",
    label: "Picture",
    help: "A photo or image, with a description for people who can't see it.",
  });

/**
 * Whether a picture is missing its description: it is not marked as decoration,
 * and its `alt` has no character that can be seen (`hasVisibleText`: it is
 * empty, or only whitespace, control characters, invisible characters such as
 * zero-width spaces and direction marks, and blank Braille cells). For the
 * checks (the missing-description check of scenario S5), which tell a
 * forgotten description from a decorative picture by it. A picture marked as
 * decoration never is. It answers, and never throws,
 * whatever it is given: anything that is not a picture it can read (an object
 * whose `alt` is text) is not reported, and gives false.
 */
export function isMissingDescription(picture: Image): boolean {
  try {
    // Reading a property of null or undefined throws, and is caught below.
    const { alt, decorative } = picture as { alt?: unknown; decorative?: unknown };
    return typeof alt === "string" && decorative !== true && !hasVisibleText(alt);
  } catch {
    return false;
  }
}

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
