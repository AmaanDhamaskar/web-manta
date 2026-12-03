// The hero: the top of a page, the first thing a visitor sees. A heading that
// says who this is, a sentence or two of why, one or two buttons, and a picture
// beside the words, below them, or behind them. No React here.

import { field, imageSchema, linkSchema } from "@builder/site-model";
import * as z from "zod";

import { defineBlock } from "../../contract/define-block";
import { textToFill } from "../../contract/text-to-fill";

const heading = textToFill(90, {
  label: "Heading",
  help: "The first words visitors read: who you are or what you offer, in a few words.",
});

const text = field(z.string().max(300), {
  label: "Words under the heading",
  help: "A sentence or two on why people should choose you. Leave it out for the heading alone.",
  start: "Say in a sentence or two why people choose you.",
}).exactOptional();

const action = field(linkSchema, {
  label: "Main button",
  help: "The one thing you most want visitors to do, such as call you or book.",
});

const secondAction = field(linkSchema, {
  label: "Second button",
  help: "Another thing visitors may want to do, such as see your prices. It stands out less than the main button. Leave it out for one button.",
  start: { label: "Find out more", to: { kind: "url", href: "https://example.com" } },
}).exactOptional();

/** What a picture starts as: none chosen yet, and a note of what to choose. */
const startingPicture = { alt: "", wanted: "A photo that shows what you do" };

const picture = (help: string) =>
  field(imageSchema, { label: "Picture", help, start: startingPicture });

/** Words beside a picture: on phones, the picture comes after the words. */
export const heroSplitSchema = z.strictObject({
  heading,
  text,
  action,
  secondAction,
  picture: picture(
    "A photo beside the words, such as your shop, your work or your team. On phones it comes after the words.",
  ),
});

/** Words in the middle, with a picture below them if there is one. */
export const heroCentredSchema = z.strictObject({
  heading,
  text,
  action,
  secondAction,
  picture: picture(
    "A wide photo under the words. Leave it out to show the words alone.",
  ).exactOptional(),
});

/** Words over a picture, which is darkened so the words stay easy to read whatever it shows. */
export const heroImageBehindSchema = z.strictObject({
  heading,
  text,
  action,
  secondAction,
  picture: picture(
    "A photo behind the words. It is darkened so the words are easy to read, whatever it shows.",
  ),
});

export type HeroSplitContent = z.infer<typeof heroSplitSchema>;
export type HeroCentredContent = z.infer<typeof heroCentredSchema>;
export type HeroImageBehindContent = z.infer<typeof heroImageBehindSchema>;

/**
 * Starting content: words an owner would not publish by accident (the checks can
 * tell them untouched), a button to the drama number the header also starts with,
 * and a picture still to choose. No page, section or picture is named.
 */
const starting: HeroSplitContent = {
  heading: "Your heading goes here",
  text: "Say in a sentence or two why people choose you.",
  action: { label: "Call us", to: { kind: "phone", number: "0113 496 0000" } },
  picture: startingPicture,
};

export const heroDefinition = defineBlock({
  type: "hero",
  label: "Introduction",
  description:
    "The top of a page: a heading that says who you are, a sentence or two on why, one or two buttons, and a picture beside, below or behind the words.",
  placement: "page",
  layouts: [
    { id: "split", label: "Words beside a picture", schema: heroSplitSchema },
    { id: "centred", label: "Words in the middle, picture below", schema: heroCentredSchema },
    { id: "image-behind", label: "Words over a picture", schema: heroImageBehindSchema },
  ],
  defaults: { split: starting, centred: starting, "image-behind": starting },
});
