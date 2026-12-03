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
  type PathSegment,
} from "@builder/site-model";
import { describe, expect, it, vi } from "vitest";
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
  numberSearchLimit,
  unfinishedNumbers,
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

  it("leaves such a number out with the group the sample leaves out, adding neither (M2-T24)", () => {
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
    expect(longestWordsSample(schema, "wide", { optionalFields: false })).toEqual({});
    expect(longestWordsSample(schema, "wide")).toEqual({ box: { count: 8 } });
  });

  const item = field(z.strictObject({ n: count("n") }), {
    label: "Item",
    help: "An item.",
    start: { n: 1 },
  });

  it("leaves such a number out with the list the sample leaves out, and one in an item past the list's end alone (M2-T24)", () => {
    const optionalList = z
      .strictObject({
        items: field(z.array(item).max(2), {
          label: "Items",
          help: "Some items.",
          start: [],
        }).exactOptional(),
      })
      .refine((value) => value.items?.[0]?.n !== undefined, {
        message: "Give an item.",
        path: ["items", 0, "n"],
      });
    expect(longestWordsSample(optionalList, "wide", { optionalFields: false })).toEqual({});
    expect(longestWordsSample(optionalList, "wide")).toEqual({ items: [{ n: 8 }, { n: 8 }] });
    const pastTheEnd = z
      .strictObject({ items: field(z.array(item).max(2), { label: "Items", help: "Some items." }) })
      .refine((value) => value.items.length < 2, { message: "One item.", path: ["items", 3, "n"] });
    for (const optionalFields of [true, false]) {
      expect(longestWordsSample(pastTheEnd, "wide", { optionalFields })).toEqual({
        items: [{ n: 8 }, { n: 8 }],
      });
    }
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

  it("nothing to try for a whole number with no `.max()`, which the site model describes with the largest safe integer as its maximum (M2-T24)", () => {
    const max = Number.MAX_SAFE_INTEGER;
    expect(rangeOf(z.int())).toBeUndefined();
    expect(rangeOf(z.int().min(-3))).toBeUndefined();
    expect(rangeOf(z.number().int())).toBeUndefined();
    // Described the same as no `.max()`, and allowing no more.
    expect(rangeOf(z.int().max(max))).toBeUndefined();
    expect(rangeOf(z.int().max(2 ** 60))).toBeUndefined();
    // A maximum below it, the one a 32-bit whole number has, or one a `z.number()` states.
    expect(rangeOf(z.int().max(max - 1))).toEqual({ high: max - 1, low: max - 1001 });
    expect(rangeOf(z.int32())).toEqual({ high: 2147483647, low: 2147482647 });
    expect(rangeOf(z.number().max(max))).toEqual({ high: max, low: max - 1000 });
  });

  it("nothing to try where taking 1 away may leave the same number, and nothing under the smallest safe integer (M2-T24)", () => {
    expect(rangeOf(z.number().max(1e20))).toBeUndefined();
    expect(rangeOf(z.number().max(2 ** 53 + 2))).toBeUndefined();
    expect(rangeOf(z.number().max(-(2 ** 53) + 5))).toEqual({
      high: -Number.MAX_SAFE_INTEGER + 4,
      low: -Number.MAX_SAFE_INTEGER,
    });
  });
});

describe("the numbers the generator searches, and how much (M2-T24)", () => {
  const never = (schema: z.ZodNumber) => schema.refine(() => false, { message: "Never." });
  const one = (schema: z.ZodType) =>
    z.strictObject({ n: field(schema, { label: "N", help: "N." }) });

  it("keeps a whole number with no `.max()` at its largest value and tries no other, as for a number with no maximum", () => {
    for (const [number, value] of [
      [z.int(), Number.MAX_SAFE_INTEGER],
      [z.number().min(1), 1],
      [z.number().max(1e20), 1e20],
    ] as const) {
      const schema = one(never(number));
      const parse = vi.spyOn(schema, "safeParse");
      expect(longestWordsSample(schema, "wide")).toEqual({ n: value });
      expect(parse).toHaveBeenCalledTimes(1);
      expect(unfinishedNumbers(schema, "wide")).toEqual([]);
    }
    // A range with no whole value in it: nothing to try, so nothing left unfinished.
    const none = one(never(z.number().min(0.2).max(0.8)));
    expect(longestWordsSample(none, "wide")).toEqual({ n: 0.8 });
    expect(unfinishedNumbers(none, "wide")).toEqual([]);
  });

  const int = (label: string) => field(z.int().max(8), { label, help: `The ${label}.` });
  /** A list of `max` items, each holding a number "hi" that no value passes: "lo" is at 8, the most. */
  const failingList = (max: number, optionalHi = false) =>
    z.strictObject({
      items: field(
        z
          .array(
            field(
              z
                .strictObject({
                  lo: int("lo"),
                  hi: optionalHi
                    ? field(z.int().max(8), {
                        label: "hi",
                        help: "The hi.",
                        start: 2,
                      }).exactOptional()
                    : int("hi"),
                })
                .refine((value) => value.hi !== undefined && value.lo < value.hi, {
                  message: "Lo below hi.",
                  path: ["hi"],
                }),
              { label: "Item", help: "An item.", start: { lo: 1, hi: 2 } },
            ),
          )
          .max(max),
        { label: "Items", help: "Some items." },
      ),
    });
  const his = (sample: unknown): unknown[] =>
    (sample as { items: Record<string, unknown>[] }).items.map((entry) =>
      Object.hasOwn(entry, "hi") ? entry.hi : "out",
    );

  it("searches the whole range under its limit: a list of three such items, 3,003 values", () => {
    const schema = failingList(3);
    const parse = vi.spyOn(schema, "safeParse");
    expect(his(longestWordsSample(schema, "wide"))).toEqual([-992, -992, -992]);
    expect(parse).toHaveBeenCalledTimes(1 + 3 * 1001);
    expect(unfinishedNumbers(schema, "wide")).toEqual([]);
  });

  it("tries at most 5,000 values in one sample, and leaves the numbers it did not finish as generated: a list of twelve", () => {
    expect(numberSearchLimit).toBe(5000);
    const schema = failingList(12);
    const parse = vi.spyOn(schema, "safeParse");
    // Four items' 4,004 values, then 996 of the fifth's, which goes back to 8.
    expect(his(longestWordsSample(schema, "wide"))).toEqual([
      ...Array.from({ length: 4 }, () => -992),
      ...Array.from({ length: 8 }, () => 8),
    ]);
    expect(parse).toHaveBeenCalledTimes(1 + numberSearchLimit);
    expect(unfinishedNumbers(schema, "wide")).toEqual(
      Array.from({ length: 8 }, (_, index) => ["items", index + 4, "hi"]),
    );
  });

  it("takes out again a number it was adding when it stops", () => {
    const schema = failingList(5, true);
    expect(his(longestWordsSample(schema, "wide", { optionalFields: false }))).toEqual([
      -992,
      -992,
      -992,
      -992,
      "out",
    ]);
    expect(unfinishedNumbers(schema, "wide", { optionalFields: false })).toEqual([
      ["items", 4, "hi"],
    ]);
  });

  it("puts back the generated value of a number a rule names twice, when it stops during the second search", () => {
    // "n" passes from -990 down: 999 values at its first problem, then three
    // numbers no value passes take 3,003, and its second problem has 998 left.
    const schema = z
      .strictObject({ n: int("n"), x: int("x"), y: int("y"), z: int("z") })
      .superRefine((value, context) => {
        const n = () => {
          if (value.n > -990) context.addIssue({ code: "custom", message: "Low n.", path: ["n"] });
        };
        n();
        for (const key of ["x", "y", "z"] as const) {
          context.addIssue({ code: "custom", message: "Never.", path: [key] });
        }
        n();
      });
    expect(longestWordsSample(schema, "wide")).toEqual({ n: 8, x: -992, y: -992, z: -992 });
    expect(unfinishedNumbers(schema, "wide")).toEqual([["n"]]);
    // Both of its problems come after the limit: named once.
    const late = z
      .strictObject({
        a: int("a"),
        b: int("b"),
        c: int("c"),
        d: int("d"),
        e: int("e"),
        n: int("n"),
      })
      .superRefine((value, context) => {
        for (const key of ["a", "b", "c", "d", "e", "n", "n"] as const) {
          context.addIssue({ code: "custom", message: "Never.", path: [key] });
        }
      });
    expect(unfinishedNumbers(late, "wide")).toEqual([["e"], ["n"]]);
  });

  it("makes each sample once, and gives a copy at each call", () => {
    const schema = failingList(2);
    const parse = vi.spyOn(schema, "safeParse");
    const first = longestWordsSample(schema, "wide") as { items: unknown[] };
    const made = parse.mock.calls.length;
    first.items.length = 0;
    expect(his(longestWordsSample(schema, "wide"))).toEqual([-992, -992]);
    expect(parse).toHaveBeenCalledTimes(made);
    longestWordsSample(schema, "wide", { optionalFields: false });
    longestWordsSample(schema, "japanese");
    expect(parse.mock.calls.length).toBe(3 * made);
  });

  it("puts back a number's generated value, not the top of its range: a fractional maximum (M2-T24 round 2)", () => {
    // "lo" and "hi" at most 8.5: the generated "hi" is 8.5, its search runs from
    // 8 to -991 (1,000 values), so five items take all 5,000 and the sixth stays 8.5.
    const upTo = (label: string) => field(z.number().max(8.5), { label, help: `The ${label}.` });
    const schema = z.strictObject({
      items: field(
        z
          .array(
            field(
              z
                .strictObject({ lo: upTo("lo"), hi: upTo("hi") })
                .refine((value) => value.lo < value.hi, { message: "Lo below hi.", path: ["hi"] }),
              { label: "Item", help: "An item.", start: { lo: 1, hi: 2 } },
            ),
          )
          .max(6),
        { label: "Items", help: "Some items." },
      ),
    });
    expect(his(longestWordsSample(schema, "wide"))).toEqual([-991, -991, -991, -991, -991, 8.5]);
    expect(unfinishedNumbers(schema, "wide")).toEqual([["items", 5, "hi"]]);
  });

  it("gives the unfinished numbers of the kind asked for, as a copy at each call (M2-T24 round 2)", () => {
    // Five optional numbers and "n", each passing only at -2000, below the search:
    // with the optional ones present, four take 4,004 values and "e" the other
    // 996, so "e" and "n" are not finished; left
    // out, the rules on them pass and "n" is searched to its end.
    const optional = (label: string) =>
      field(z.int().max(8), { label, help: `The ${label}.`, start: 1 }).exactOptional();
    const atOrOut = (key: "a" | "b" | "c" | "d" | "e") => (value: Record<string, unknown>) =>
      value[key] === undefined || value[key] === -2000;
    const schema = z
      .strictObject({
        a: optional("a"),
        b: optional("b"),
        c: optional("c"),
        d: optional("d"),
        e: optional("e"),
        n: int("n"),
      })
      .refine(atOrOut("a"), { message: "A at -2000.", path: ["a"] })
      .refine(atOrOut("b"), { message: "B at -2000.", path: ["b"] })
      .refine(atOrOut("c"), { message: "C at -2000.", path: ["c"] })
      .refine(atOrOut("d"), { message: "D at -2000.", path: ["d"] })
      .refine(atOrOut("e"), { message: "E at -2000.", path: ["e"] })
      .refine((value) => value.n === -2000, { message: "N at -2000.", path: ["n"] });
    expect(unfinishedNumbers(schema, "wide")).toEqual([["e"], ["n"]]);
    expect(unfinishedNumbers(schema, "wide", { optionalFields: false })).toEqual([]);
    expect(longestWordsSample(schema, "wide", { optionalFields: false })).toEqual({ n: -992 });
    const first = unfinishedNumbers(schema, "wide") as PathSegment[][];
    first.length = 0;
    expect(unfinishedNumbers(schema, "wide")).toEqual([["e"], ["n"]]);
    (unfinishedNumbers(schema, "wide")[0] as PathSegment[]).push("x");
    expect(unfinishedNumbers(schema, "wide")).toEqual([["e"], ["n"]]);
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
