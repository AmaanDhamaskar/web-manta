import {
  createRegistry,
  describeFieldAt,
  emailAddressSchema,
  field,
  imageSchema,
  linkSchema,
  richTextSchema,
  validateSection,
  webAddressSchema,
} from "@builder/site-model";
import { describe, expect, it } from "vitest";
import * as z from "zod";

import { headerSchema } from "../blocks/header/definition";
import { defineBlock } from "../contract/define-block";
import { fontChoices } from "../brand/fonts";
import { longestSampleProblems } from "./longest-check";
import {
  longestText,
  longestWithFilesThatFail,
  longestWithPicturesToAdd,
  longestWordsKinds,
  longestWordsSample,
  longestWordsVariants,
  numberSearch,
} from "./longest-words";
import { blockSamples, longestSampleOf } from "./samples";
import { missingFromSample } from "./schema-checks";

/** The characters of a text as a reader sees them (grapheme clusters). */
const graphemes = (text: string): string[] =>
  [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text)].map(
    (part) => part.segment,
  );

describe("longestText", () => {
  it("is exactly as long as asked, as the schema counts (UTF-16 code units)", () => {
    for (const variant of longestWordsVariants) {
      for (const length of [1, 2, 7, 20, 60, 80, 301]) {
        expect(longestText(length, variant).length, `${variant} ${length}`).toBe(length);
      }
    }
  });

  it("uses wide letters, Japanese, and Korean, Thai and emoji, with no spaces", () => {
    expect(longestText(20, "wide")).toMatch(/^[WM]{20}$/u);
    expect(longestText(20, "wide")).toContain("M");
    expect(longestText(20, "japanese")).toMatch(
      /^[\p{Script=Katakana}\p{Script=Han}\p{Script=Hiragana}ー]{20}$/u,
    );
    const mixed = longestText(80, "mixed");
    expect(mixed).toMatch(/\p{Script=Hangul}/u);
    expect(mixed).toMatch(/\p{Script=Thai}/u);
    expect(mixed).toMatch(/\p{Extended_Pictographic}/u);
    expect(mixed).toContain("\u{1f468}\u200d\u{1f469}\u200d\u{1f467}");
    expect(mixed).toContain("🇬🇧");
    for (const variant of longestWordsVariants) expect(longestText(80, variant)).not.toMatch(/\s/u);
  });

  it("never cuts an emoji or a flag in two", () => {
    for (let length = 1; length <= 40; length += 1) {
      const text = longestText(length, "mixed");
      // No lone surrogate, and every family and flag whole.
      const lone = [...text].filter((part) => part.length === 1 && /[\uD800-\uDFFF]/.test(part));
      expect(lone, `length ${length}`).toEqual([]);
      for (const part of graphemes(text)) {
        if (part.includes("\u200d")) expect(part).toBe("\u{1f468}\u200d\u{1f469}\u200d\u{1f467}");
        if (/[\u{1f1e6}-\u{1f1ff}]/u.test(part)) expect(part).toBe("🇬🇧");
      }
    }
  });
});

describe("longestWordsSample", () => {
  it("fills the header to its limits: a 60-letter name, eight 80-letter links, a 20-letter menu word", () => {
    for (const variant of longestWordsVariants) {
      const sample = headerSchema.parse(longestWordsSample(headerSchema, variant));
      expect(sample.name).toHaveLength(60);
      expect(sample.menu).toHaveLength(8);
      expect(sample.menu.every((link) => link.label.length === 80)).toBe(true);
      expect(sample.menuButton).toHaveLength(20);
      expect(sample.action?.label).toHaveLength(80);
      expect(sample.logo?.alt).toHaveLength(300);
      expect(missingFromSample(headerSchema, sample)).toEqual([]);
    }
    const word = headerSchema.parse(longestWordsSample(headerSchema, "wide")).menuButton;
    expect(word).toMatch(/^[WM]{20}$/u);
    expect(word).toContain("M");
  });

  it("fills every kind of field a schema may hold, and passes validateSection", () => {
    const schema = z.strictObject({
      title: field(z.string().min(1).max(12), { label: "Title", help: "The title." }),
      body: field(richTextSchema.max(200), { label: "Text", help: "The text." }),
      size: field(z.int().min(1).max(4), { label: "Size", help: "How big." }),
      shown: field(z.boolean(), { label: "Shown", help: "Whether it shows." }),
      site: field(webAddressSchema, { label: "Website", help: "The website." }),
      email: field(emailAddressSchema, { label: "Email", help: "The email address." }),
      picture: field(imageSchema, {
        label: "Picture",
        help: "The picture.",
        start: { alt: "", wanted: "A picture" },
      }).exactOptional(),
      group: field(
        z.strictObject({
          caption: field(z.string().max(30), { label: "Caption", help: "The caption." }),
        }),
        { label: "Group", help: "A group." },
      ),
      links: field(
        z
          .array(
            field(linkSchema, {
              label: "Link",
              help: "A link.",
              start: { label: "Link", to: { kind: "url", href: "https://example.com" } },
            }),
          )
          .max(3),
        { label: "Links", help: "Some links." },
      ),
    });
    const toy = defineBlock({
      type: "toy",
      label: "Toy",
      description: "A block for this test.",
      placement: "page",
      layouts: [{ id: "only", label: "Only", schema }],
      defaults: {
        only: {
          title: "Hello",
          body: "",
          size: 1,
          shown: false,
          site: "https://example.com",
          email: "hello@example.com",
          group: { caption: "" },
          links: [],
        },
      },
    });
    const registry = createRegistry({ blocks: [toy], fonts: fontChoices });
    for (const variant of longestWordsVariants) {
      const sample = longestWordsSample(schema, variant);
      expect(missingFromSample(schema, sample)).toEqual([]);
      const result = validateSection(
        { id: "sec_toy", block: "toy", layout: "only", props: sample },
        registry,
        { placement: "page" },
      );
      expect(result.ok ? [] : result.error.problems.map((problem) => problem.message)).toEqual([]);
      const parsed = schema.parse(sample);
      expect(parsed.title).toHaveLength(12);
      expect(parsed.body).toHaveLength(200);
      expect(parsed.size).toBe(4);
      expect(parsed.shown).toBe(true);
      expect(parsed.links).toHaveLength(3);
      expect(parsed.group.caption).toHaveLength(30);
      expect(parsed.email.split("@")[0]).toHaveLength(64);
    }
  });
});

describe("the longest-words sample with its optional fields left out", () => {
  it("lays out the header's 60-letter name in words, which a logo would replace", () => {
    const sample = headerSchema.parse(
      longestWordsSample(headerSchema, "wide", { optionalFields: false }),
    );
    expect(sample.logo).toBeUndefined();
    expect(sample.action).toBeUndefined();
    expect(sample.name).toMatch(/^[WM]{60}$/u);
    expect(sample.menu).toHaveLength(8);
    expect(longestWordsKinds.map((kind) => kind.id)).toEqual([
      "wide",
      "japanese",
      "mixed",
      "wide-bare",
    ]);
  });

  it("leaves optional fields out at every depth, inside groups and list items", () => {
    const schema = z.strictObject({
      items: field(
        z
          .array(
            field(
              z.strictObject({
                title: field(z.string().max(10), { label: "Title", help: "The title." }),
                note: field(z.string().max(10), {
                  label: "Note",
                  help: "A note.",
                  start: "",
                }).exactOptional(),
              }),
              { label: "Item", help: "An item.", start: { title: "" } },
            ),
          )
          .max(2),
        { label: "Items", help: "Some items." },
      ),
    });
    expect(longestWordsSample(schema, "wide", { optionalFields: false })).toEqual({
      items: [{ title: "WMWWMWMWWM" }, { title: "MWWMWMWWMW" }],
    });
  });
});

describe("a field the generated sample cannot fill from its kind and limits", () => {
  const schema = z.strictObject({
    phone: field(
      z
        .string()
        .min(1)
        .max(20)
        .regex(/^[0-9 +]+$/u),
      {
        label: "Phone",
        help: "The phone number.",
      },
    ),
    guests: field(z.int().min(0).max(10).multipleOf(3), {
      label: "Guests",
      help: "How many guests.",
    }),
  });
  const makeBlock = (longest?: (generated: { phone: string; guests: number }) => unknown) => {
    const definition = defineBlock({
      type: "booking",
      label: "Booking",
      description: "A block for this test.",
      placement: "page",
      layouts: [{ id: "only", label: "Only", schema }],
      defaults: { only: { phone: "0113 496 0000", guests: 3 } },
    });
    return {
      definition,
      fixtures: {
        full: { only: { phone: "0113 496 0000", guests: 3 } },
        examples: [],
        ...(longest ? { longest: { only: longest } } : {}),
      },
      registry: createRegistry({ blocks: [definition], fonts: fontChoices }),
    };
  };

  it("brings a number down to the largest whole number its step allows", () => {
    expect(longestWordsSample(schema, "wide")).toMatchObject({ guests: 9 });
  });

  it("names the field and what to add to the fixtures, when the block supplies nothing", () => {
    const { registry, ...block } = makeBlock();
    for (const kind of longestWordsKinds) {
      const problems = longestSampleProblems(block, "only", kind, registry);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(
        new RegExp(
          `^Block "booking", layout "only", longest-words sample "${kind.id}": field "phone" does not pass its schema: `,
          "u",
        ),
      );
      expect(problems[0]).toContain(
        "in its fixtures.ts, add `longest: { only: (generated) => ({ ...generated, phone: <a valid value 20 long> }) }`, the same in all four kinds. The value must be 20 long, as long as generated. That length is the field's `.max()`:",
      );
    }
  });

  it("takes the block's own adjustment from its fixtures, keeping the generated sample for the rest", () => {
    const { registry, ...block } = makeBlock((generated) => ({
      ...generated,
      phone: "+44 113 496 0000 000",
    }));
    for (const kind of longestWordsKinds) {
      expect(longestSampleProblems(block, "only", kind, registry)).toEqual([]);
      expect(longestSampleOf(block, "only", kind)).toEqual({
        phone: "+44 113 496 0000 000",
        guests: 9,
      });
    }
    const listed = blockSamples(block).filter((sample) => sample.kind === "longest");
    expect(listed.map((sample) => sample.props)).toEqual(
      longestWordsKinds.map(() => ({ phone: "+44 113 496 0000 000", guests: 9 })),
    );
  });
});

describe("a number a rule names, as `fitNumbers` finds it (M2-T18)", () => {
  const count = (label: string, start?: number) =>
    field(z.int().min(1).max(8), { label, help: `The ${label}.`, ...(start ? { start } : {}) });

  it("adds an optional number a failing rule names to the sample that leaves optional fields out", () => {
    const schema = z
      .strictObject({
        title: field(z.string().min(1).max(5), { label: "Title", help: "The title." }),
        count: count("count", 1).exactOptional(),
        note: field(z.string().max(6), {
          label: "Note",
          help: "A note.",
          start: "",
        }).exactOptional(),
      })
      .refine((value) => value.count !== undefined || value.note !== undefined, {
        message: "Give a count or a note.",
        path: ["count"],
      });
    expect(longestWordsSample(schema, "wide", { optionalFields: false })).toEqual({
      title: "WMWWM",
      count: 8,
    });
  });

  it("throws for such a number inside a group the sample leaves out", () => {
    const schema = z
      .strictObject({
        box: field(z.strictObject({ count: count("count", 1).exactOptional() }), {
          label: "Box",
          help: "A box.",
          start: {},
        }).exactOptional(),
      })
      .refine((value) => value.box?.count !== undefined, {
        message: "Give a count.",
        path: ["box", "count"],
      });
    expect(() => longestWordsSample(schema, "wide", { optionalFields: false })).toThrow(TypeError);
    expect(longestWordsSample(schema, "wide")).toEqual({ box: { count: 8 } });
  });

  it("leaves the last value it tried where none passes", () => {
    const schema = z
      .strictObject({ fewest: count("fewest"), most: count("most") })
      .refine((value) => value.fewest < value.most, {
        message: "Fewest must be below most.",
        path: ["most"],
      });
    expect(longestWordsSample(schema, "wide")).toEqual({ fewest: 8, most: 1 });
  });
});

describe("numberSearch: the whole values the generator tries for a number (M2-T18 round 4)", () => {
  const rangeOf = (schema: z.ZodType) => {
    const described = describeFieldAt(
      z.strictObject({ n: field(schema, { label: "N", help: "N." }) }),
      ["n"],
    );
    if (!described) throw new Error("No field");
    return numberSearch(described);
  };

  it("from the whole value under a fractional maximum", () => {
    expect(rangeOf(z.number().min(1).max(8.5))).toEqual({ high: 8, low: 1 });
  });

  it("to the whole value over a fractional minimum", () => {
    expect(rangeOf(z.number().min(0.5).max(8))).toEqual({ high: 8, low: 1 });
  });

  it("to a thousand below the maximum for a number with no minimum, or one further down", () => {
    expect(rangeOf(z.number().max(8))).toEqual({ high: 8, low: -992 });
    expect(rangeOf(z.number().min(-5000).max(8))).toEqual({ high: 8, low: -992 });
  });

  it("nothing to try for a range with no whole value in it, or a number with no maximum", () => {
    expect(rangeOf(z.number().min(0.2).max(0.8))).toEqual({ high: 0, low: 1 });
    expect(rangeOf(z.number().min(1))).toBeUndefined();
  });
});

describe("the longest-words samples with every picture still to add, or every file failing", () => {
  const picture = (label: string) =>
    field(imageSchema, { label, help: "A picture.", start: { alt: "", wanted: "A picture" } });
  const schema = z.strictObject({
    title: field(z.string().max(10), { label: "Title", help: "The title." }),
    logo: picture("Logo").exactOptional(),
    band: field(z.strictObject({ backdrop: picture("Backdrop") }), {
      label: "Band",
      help: "A band.",
    }),
    cards: field(
      z
        .array(
          field(z.strictObject({ photo: picture("Photo") }), {
            label: "Card",
            help: "A card.",
            start: { photo: { alt: "", wanted: "A photo" } },
          }),
        )
        .max(2),
      { label: "Cards", help: "Some cards." },
    ),
    gallery: field(z.array(picture("Picture")).max(2), { label: "Gallery", help: "Pictures." }),
  });

  it("takes every picture's file away, at any depth, and gives each a 300-letter note in wide letters", () => {
    const generated = longestWordsSample(schema, "wide");
    const before = structuredClone(generated);
    const toAdd = longestWithPicturesToAdd(schema, generated) as Record<string, unknown>;
    expect(generated).toEqual(before);
    const parsed = schema.parse(toAdd);
    const pictures = [
      parsed.logo,
      parsed.band.backdrop,
      ...parsed.cards.map((card) => card.photo),
      ...parsed.gallery,
    ];
    expect(pictures).toHaveLength(6);
    for (const found of pictures) {
      expect(found).toBeDefined();
      expect(found && "assetId" in found).toBe(false);
      expect(found?.wanted).toMatch(/^[WM]{300}$/u);
      expect(found?.alt).toHaveLength(300);
    }
    expect(new Set(pictures.map((found) => found?.wanted)).size).toBeGreaterThan(1);
    expect(parsed.title).toBe((generated as { title: string }).title);
  });

  it("is nothing for content that holds no picture, and adds none that was left out", () => {
    const words = z.strictObject({
      title: field(z.string().max(10), { label: "Title", help: "The title." }),
    });
    expect(longestWithPicturesToAdd(words, longestWordsSample(words, "wide"))).toBeUndefined();
    const bare = longestWordsSample(schema, "wide", { optionalFields: false });
    const toAdd = longestWithPicturesToAdd(schema, bare) as Record<string, unknown>;
    expect(Object.hasOwn(toAdd, "logo")).toBe(false);
  });

  it("swaps every picture's file for the one given, at any depth, keeping its words", () => {
    const generated = longestWordsSample(schema, "wide");
    const before = structuredClone(generated);
    const failing = longestWithFilesThatFail(schema, generated, "ast_fails") as Record<
      string,
      unknown
    >;
    expect(generated).toEqual(before);
    const parsed = schema.parse(failing);
    const original = schema.parse(generated);
    const pictures = [
      [parsed.logo, original.logo],
      [parsed.band.backdrop, original.band.backdrop],
      ...parsed.cards.map((card, index) => [card.photo, original.cards[index]?.photo]),
      ...parsed.gallery.map((picture, index) => [picture, original.gallery[index]]),
    ];
    expect(pictures).toHaveLength(6);
    for (const [found, from] of pictures) {
      expect(found).toEqual({ ...from, assetId: "ast_fails" });
    }
    const words = z.strictObject({
      title: field(z.string().max(10), { label: "Title", help: "The title." }),
    });
    expect(
      longestWithFilesThatFail(words, longestWordsSample(words, "wide"), "ast_fails"),
    ).toBeUndefined();
  });
});
