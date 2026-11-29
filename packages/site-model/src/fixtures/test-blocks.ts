// Three toy blocks for tests: a header, a footer and one content block with two
// layouts. They are test doubles, not product blocks (those live in
// packages/blocks): every type starts with "test-" and every label with "Test".
// Between them they use every kind of field the model knows.

import * as z from "zod";

import { createRegistry, type BlockDefinition, type FontChoice } from "../registry";
import { choice, field } from "../schema/labels";
import { imageSchema, linkSchema, richTextSchema } from "../schema/values";

/** Header block: a business name and a menu of links (a list of `Link`). */
export const testMastheadSchema = z.strictObject({
  siteTitle: field(z.string().min(1).max(60), {
    label: "Business name",
    help: "Your business name, shown at the top of every page.",
  }),
  menu: field(
    z
      .array(
        field(linkSchema, {
          label: "Menu link",
          help: "A page people can go to from the menu.",
        }),
      )
      .max(8),
    { label: "Menu", help: "The links at the top of every page, in order." },
  ),
});

export const testMastheadBlock: BlockDefinition = {
  type: "test-masthead",
  label: "Test masthead",
  description: "Test double for a header: a business name and a menu.",
  placement: "header",
  layouts: [{ id: "bar", label: "Test bar", schema: testMastheadSchema }],
  defaults: () => ({ siteTitle: "Your business", menu: [] }),
  tweaks: [],
};

/** Footer block: formatted text and an optional link. */
export const testBaseboardSchema = z.strictObject({
  note: field(richTextSchema.max(500), {
    label: "Footer note",
    help: "A line or two at the bottom of every page, such as your address.",
  }),
  contact: field(linkSchema, {
    label: "Contact link",
    help: "How people get in touch, such as your phone number.",
  }).exactOptional(),
});

export const testBaseboardBlock: BlockDefinition = {
  type: "test-baseboard",
  label: "Test baseboard",
  description: "Test double for a footer: a note and a contact link.",
  placement: "footer",
  layouts: [{ id: "plain", label: "Test plain", schema: testBaseboardSchema }],
  defaults: () => ({ note: "" }),
  tweaks: [],
};

/** What both layouts of the content block share. */
const showcaseShared = {
  heading: field(z.string().min(1).max(80), {
    label: "Heading",
    help: "The main line of this section. Keep it short.",
  }),
  body: field(richTextSchema.max(1500), {
    label: "Text",
    help: "A few sentences under the heading.",
  }),
  picture: field(imageSchema, {
    label: "Picture",
    help: "A photo that goes with this section.",
  }),
  action: field(linkSchema, {
    label: "Button",
    help: "Where people go when they press the button. Leave it out for no button.",
  }).exactOptional(),
  style: field(
    z.strictObject({
      spacing: choice(
        { tight: "Snug", normal: "Standard", airy: "Roomy" },
        { label: "Space around", help: "How much room there is above and below this section." },
      ),
      highlight: field(z.boolean(), {
        label: "Make it stand out",
        help: "When on, this section gets a coloured background.",
      }),
    }),
    { label: "Style", help: "How this section looks." },
  ),
};

/** Stacked: the shared fields and a list of items. */
export const testShowcaseStackedSchema = z.strictObject({
  ...showcaseShared,
  items: field(
    z
      .array(
        field(
          z.strictObject({
            title: field(z.string().min(1).max(60), {
              label: "Item name",
              help: "What this item is called.",
            }),
            detail: field(z.string().max(400), {
              label: "Item details",
              help: "A sentence or two about this item.",
              multiline: true,
            }),
            price: field(z.number().min(0).max(10000), {
              label: "Price",
              help: "The price in pounds, such as 3.5 for £3.50. Leave it out if there is none.",
            }).exactOptional(),
          }),
          { label: "Item", help: "One thing in the list." },
        ),
      )
      .max(12),
    { label: "Items", help: "A list of things, such as what you sell." },
  ),
});

/** Split: the shared fields and which side the picture goes on. */
export const testShowcaseSplitSchema = z.strictObject({
  ...showcaseShared,
  side: choice(
    { left: "Picture on the left", right: "Picture on the right" },
    { label: "Picture side", help: "Which side of the text the picture goes on." },
  ),
});

export const testShowcaseBlock: BlockDefinition = {
  type: "test-showcase",
  label: "Test showcase",
  description: "Test double for a content section: a heading, text, a picture, a button and items.",
  placement: "page",
  layouts: [
    { id: "stacked", label: "Test stacked", schema: testShowcaseStackedSchema },
    { id: "split", label: "Test split", schema: testShowcaseSplitSchema },
  ],
  defaults: (layout) => {
    const shared = {
      heading: "A new section",
      body: "",
      picture: { alt: "" },
      style: { spacing: "normal", highlight: false },
    };
    return layout === "split" ? { ...shared, side: "left" } : { ...shared, items: [] };
  },
  tweaks: [{ id: "spacing", label: "Space around", path: ["style", "spacing"] }],
};

export const testBlocks: readonly BlockDefinition[] = [
  testMastheadBlock,
  testBaseboardBlock,
  testShowcaseBlock,
];

export const testFonts: readonly FontChoice[] = [
  { id: "test-serif", label: "Test Serif" },
  { id: "test-sans", label: "Test Sans" },
];

/** The registry every fixture site is valid against. */
export const testRegistry = createRegistry({ blocks: testBlocks, fonts: testFonts });
