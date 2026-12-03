// The header: the top of every page. The business name or its logo (leading to
// the home page), a menu of links, and an optional button. No React here.

import { field, imageSchema, linkSchema } from "@builder/site-model";
import * as z from "zod";

import { defineBlock } from "../../contract/define-block";
import { textToFill } from "../../contract/text-to-fill";

/** The most links the menu holds: more would not fit on one line. */
export const headerMenuMax = 8;

/** Both layouts hold the same content: switching between them keeps everything. */
export const headerSchema = z.strictObject({
  name: textToFill(60, {
    label: "Business name",
    help: "Your business name, shown at the top of every page. It takes people back to your home page.",
  }),
  logo: field(imageSchema, {
    label: "Logo",
    help: "Your logo, shown instead of your business name. Leave it out to show the name in words.",
    start: { alt: "", wanted: "Your logo" },
  }).exactOptional(),
  menu: field(
    z
      .array(
        field(linkSchema, {
          label: "Menu link",
          help: "A page people can go to from the menu.",
          // A starting value cannot know the site's pages, so it names none; the
          // owner (or the AI) points it at a page.
          start: { label: "New link", to: { kind: "url", href: "https://example.com" } },
        }),
      )
      .max(headerMenuMax),
    {
      label: "Menu",
      help: "The links at the top of every page, in order. On phones they fold behind a button.",
    },
  ),
  menuButton: textToFill(20, {
    label: "Menu button",
    help: "The word on the button that opens the menu on phones, such as “Menu”.",
  }),
  action: field(linkSchema, {
    label: "Button",
    help: "One thing you most want visitors to do, such as call you. Leave it out for no button.",
    start: { label: "Call us", to: { kind: "phone", number: "0113 496 0000" } },
  }).exactOptional(),
});

export type HeaderContent = z.infer<typeof headerSchema>;

const starting: HeaderContent = { name: "Your business", menu: [], menuButton: "Menu" };

export const headerDefinition = defineBlock({
  type: "header",
  label: "Top of every page",
  description:
    "The bar at the top of every page: the business name or logo, a menu of the site's pages, and an optional button such as “Call us”.",
  placement: "header",
  layouts: [
    { id: "simple", label: "Name on the left, menu on the right", schema: headerSchema },
    { id: "centred", label: "Name in the middle, menu below", schema: headerSchema },
  ],
  // A new header's menu starts empty: a starting value may name no page. Whoever
  // makes the site fills it as pages are added (M3's build; the caller of
  // `createEmptySite`, which may pass a header whose menu leads to the home page).
  defaults: { simple: starting, centred: starting },
});
