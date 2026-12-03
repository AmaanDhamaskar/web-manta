// A text an owner must fill: a heading, a business name, the word on a button.
// One rule for every block, so that a section is never drawn with an empty
// heading or a link with no name because the text held only spaces.

import { field, isMissingDescription, type FieldText } from "@builder/site-model";
import * as z from "zod";

/**
 * Whether `text` has a character a person can see: one that is not whitespace, a
 * control character or an invisible one (a zero-width space, a direction mark).
 * It is the site model's own test for a picture's description, read through
 * `isMissingDescription`, so the blocks and the site model count the same
 * characters as seen; the site model exports no such test for plain text.
 */
export function hasVisibleCharacter(text: string): boolean {
  return !isMissingDescription({ alt: text });
}

/**
 * A text field an owner must fill, of at most `max` characters, labelled as
 * `field` labels it. Empty text gets the site model's own message ("“Heading” is
 * empty. Write something in it."); text with no character a person can see gets
 * the message below, which names the field by its label. The rule is a
 * `.refine()`, so it is not in the JSON schema `toLabelledJsonSchema` makes of
 * the field, from which the catalogue for the AI is to be built: that shows its
 * lengths, label and help. `validateSection` refuses text that breaks the rule
 * with the message below.
 */
export function textToFill(max: number, text: FieldText): z.ZodString {
  return field(
    // `abort`: empty text is one problem ("is empty"), not that and this rule too.
    z
      .string()
      .min(1, { abort: true })
      .max(max)
      .refine(hasVisibleCharacter, {
        message: `“${text.label}” looks empty: it has only spaces or other characters that can't be seen. Write something in it.`,
      }),
    { label: text.label, help: text.help },
  );
}
