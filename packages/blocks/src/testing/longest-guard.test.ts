// The guard on a block's `longest` hook: it may make a generated sample valid,
// never easier to lay out.

import { choice, createRegistry, field, imageSchema, linkSchema } from "@builder/site-model";
import { describe, expect, it } from "vitest";
import * as z from "zod";

import { fontChoices } from "../brand/fonts";
import { headerDefinition } from "../blocks/header/definition";
import { headerFixtures } from "../blocks/header/fixtures";
import { defineBlock } from "../contract/define-block";
import { blockRegistry } from "../definitions";
import { hookRule, longestSampleProblems, lowerMaxTip } from "./longest-check";
import { longestText, longestWordsKinds, longestWordsSample } from "./longest-words";
import { blockSamples, longestSampleDetail, longestSampleOf } from "./samples";

type Hook = (generated: never, kind: { optionalFields: boolean }) => unknown;
type Content = Record<string, unknown>;

/** The message `checkBlock` gives for a refused hook: what it did, then the rule once. */
const refusal = (block: string, layout: string, kind: string, ...did: string[]): string =>
  `Block "${block}", layout "${layout}", longest-words sample "${kind}": the block's \`longest.${layout}\` ${did.join("; ")}. ${hookRule}`;

/** How a refusal names a text added shorter than the sample with every optional field present. */
const shorterThanReference = (path: string, length: number, there: number, max = true): string =>
  `made "${path}" shorter than the generator makes it with every optional field present (this kind's generated sample leaves it out, so that is the length an added field is held to): ${length} long, there ${there}${max ? ", the field's `.max()`" : ""}`;

/** The header with a `longest` hook on its simple layout. */
const headerWith = (hook: Hook) => ({
  definition: headerDefinition,
  fixtures: { ...headerFixtures, longest: { simple: hook } },
});

const problemsOf = (hook: Hook) =>
  longestWordsKinds.map((kind) => ({
    kind: kind.id,
    problems: longestSampleProblems(headerWith(hook), "simple", kind, blockRegistry),
  }));

const logoHook: Hook = (generated) => ({
  ...(generated as Content),
  logo: { assetId: "ast_shopfront", alt: "The bakery's logo" },
});

describe("the guard on a block's longest hook, on the header (review round 2)", () => {
  it("refuses a hook that shortens the name", () => {
    for (const { kind, problems } of problemsOf((generated) => ({
      ...(generated as Content),
      name: "A",
    }))) {
      expect(problems, kind).toEqual([
        refusal(
          "header",
          "simple",
          kind,
          'changed "name", which the generated sample already filled validly',
        ),
      ]);
    }
  });

  it("refuses a hook that replaces the eight 80-letter links with one", () => {
    for (const { kind, problems } of problemsOf((generated) => ({
      ...(generated as Content),
      menu: [{ label: "Home", to: { kind: "url", href: "https://example.com" } }],
    }))) {
      expect(problems.join("\n"), kind).toContain('changed the number of items in "menu"');
    }
  });

  it("refuses a hook that returns the full fixture", () => {
    for (const { kind, problems } of problemsOf(() => headerFixtures.full.simple)) {
      const text = problems.join("\n");
      expect(text, kind).toContain(
        'changed "name", which the generated sample already filled validly',
      );
      expect(text, kind).toContain('changed the number of items in "menu"');
    }
  });

  it("refuses a hook that adds the logo back, or puts a shorter one in", () => {
    for (const { kind, problems } of problemsOf(logoHook)) {
      expect(problems.join("\n"), kind).toContain(
        kind === "wide-bare"
          ? 'added the optional field "logo"'
          : 'changed "logo.alt", which the generated sample already filled validly',
      );
    }
  });

  it("does not use a refused hook's output: the gallery and the scan lay out the generated sample", () => {
    const header = headerWith(logoHook);
    for (const kind of longestWordsKinds) {
      const detail = longestSampleDetail(header, "simple", kind);
      expect(detail.refused.length, kind.id).toBeGreaterThan(0);
      const generated = longestWordsSample(headerDefinition.layouts[0].schema, kind.characters, {
        optionalFields: kind.optionalFields,
      });
      expect(longestSampleOf(header, "simple", kind)).toEqual(generated);
    }
    const bare = blockSamples(header).find(
      (sample) => sample.layout === "simple" && sample.id === "longest-wide-bare",
    );
    expect(bare?.props).not.toHaveProperty("logo");
  });

  it("gives the hook a copy, so changing the generated sample in place is caught too", () => {
    const header = headerWith((generated) => {
      (generated as Content).name = "A";
      return generated;
    });
    const kind = longestWordsKinds[0];
    if (!kind) throw new Error("No kind");
    expect(longestSampleDetail(header, "simple", kind).refused).toEqual([
      'changed "name", which the generated sample already filled validly',
    ]);
  });
});

/** A one-layout block over `schema`, with a `longest` hook if given. */
function toyBlock(schema: z.ZodType, start: unknown, hook?: Hook) {
  const definition = defineBlock({
    type: "toy",
    label: "Toy",
    description: "A block for this test.",
    placement: "page",
    layouts: [{ id: "only", label: "Only", schema: schema as never }],
    defaults: { only: start as never },
  });
  return {
    block: {
      definition,
      fixtures: {
        full: { only: start },
        examples: [],
        ...(hook ? { longest: { only: hook } } : {}),
      },
    },
    registry: createRegistry({ blocks: [definition], fonts: fontChoices }),
  };
}

const problemsFor = (toy: ReturnType<typeof toyBlock>) =>
  longestWordsKinds.flatMap((kind) => longestSampleProblems(toy.block, "only", kind, toy.registry));

describe("the guard on a patterned field", () => {
  const schema = z.strictObject({
    phone: field(
      z
        .string()
        .min(1)
        .max(20)
        .regex(/^[0-9 +]+$/u),
      {
        label: "Phone",
        help: "The number to book on.",
      },
    ),
    heading: field(z.string().min(1).max(30), { label: "Heading", help: "The heading." }),
  });
  const start = { phone: "0113 496 0000", heading: "Book" };

  it("takes an honest hook: a valid phone as long as the field allows", () => {
    const toy = toyBlock(schema, start, (generated) => ({
      ...(generated as Content),
      phone: "+44 113 496 0000 000",
    }));
    expect(problemsFor(toy)).toEqual([]);
    for (const kind of longestWordsKinds) {
      expect(longestSampleOf(toy.block, "only", kind)).toMatchObject({
        phone: "+44 113 496 0000 000",
        heading: longestText(30, kind.characters, 1),
      });
    }
  });

  it("refuses a hook that also shortens a field the generator filled validly", () => {
    const toy = toyBlock(schema, start, (generated) => ({
      ...(generated as Content),
      phone: "+44 113 496 0000 000",
      heading: "Book",
    }));
    expect(problemsFor(toy).join("\n")).toContain(
      'changed "heading", which the generated sample already filled validly',
    );
  });
});

describe("the guard on a rule across fields", () => {
  // "From" must come before "To": the generated wide letters ("WMWWM", "MWWMW") break it.
  const schema = z
    .strictObject({
      from: field(z.string().min(1).max(5), { label: "From", help: "The first." }),
      to: field(z.string().min(1).max(5), { label: "To", help: "The second." }),
    })
    .refine((value) => value.from < value.to, { message: "From must come before To." });
  const start = { from: "A", to: "B" };

  it("takes an honest hook that swaps the two, and leaves a kind that passes alone", () => {
    const toy = toyBlock(schema, start, (generated) => {
      const value = generated as { from: string; to: string };
      return value.from < value.to ? value : { from: value.to, to: value.from };
    });
    expect(problemsFor(toy)).toEqual([]);
  });

  it("refuses a hook that satisfies the rule by shortening a text", () => {
    const toy = toyBlock(schema, start, () => ({ from: "A", to: "B" }));
    const kind = longestWordsKinds[0];
    if (!kind) throw new Error("No kind");
    expect(longestSampleProblems(toy.block, "only", kind, toy.registry).join("\n")).toContain(
      'made "from" shorter than generated',
    );
    expect(problemsFor(toy).length).toBeGreaterThan(0);
  });
});

describe("the guard on a group whose rule needs one of its optional fields", () => {
  const box = z
    .strictObject({
      phone: field(z.string().max(10), {
        label: "Phone",
        help: "A phone.",
        start: "",
      }).exactOptional(),
      email: field(z.string().max(20), {
        label: "Email",
        help: "An email.",
        start: "",
      }).exactOptional(),
    })
    .refine((value) => value.phone !== undefined || value.email !== undefined, {
      message: "Give a phone or an email.",
    });
  const schema = z.strictObject({
    box: field(box, { label: "Contact", help: "How to reach you." }),
  });
  const start = { box: { phone: "0113" } };

  it("is invalid in the kind with optional fields left out, and says to add a hook", () => {
    const toy = toyBlock(schema, start);
    const bare = longestWordsKinds.find((kind) => !kind.optionalFields);
    if (!bare) throw new Error("No bare kind");
    expect(longestSampleProblems(toy.block, "only", bare, toy.registry)).toEqual([
      'Block "toy", layout "only", longest-words sample "wide-bare": field "box" does not pass its schema: Give a phone or an email. The sample is made from each field\'s kind and limits only, so a pattern or a rule needs the block\'s help: in its fixtures.ts, add a `longest.only` hook that changes the fields under "box" until it passes in "wide-bare": no text shorter and no list with fewer items than generated, an on/off, a number or a choice there keeps its generated value unless the rule names it with `path`, and a field it adds is held to the sample with every optional field present; leave "box" as generated in "wide", "japanese" and "mixed", where it passes. The hook\'s second argument says which kind it is given: `kind.id` (`LongestWordsKind`).',
    ]);
  });

  it("takes an honest hook that adds the phone as long as the field allows", () => {
    const toy = toyBlock(schema, start, (generated) => {
      const value = generated as { box: Content };
      return Object.keys(value.box).length > 0 ? value : { box: { phone: "WMWWMWMWWM" } };
    });
    expect(problemsFor(toy)).toEqual([]);
  });

  it("refuses a hook that satisfies the rule with a shorter phone", () => {
    const toy = toyBlock(schema, start, (generated) => {
      const value = generated as { box: Content };
      return Object.keys(value.box).length > 0 ? value : { box: { phone: "1" } };
    });
    expect(problemsFor(toy)).toEqual([
      `${refusal("toy", "only", "wide-bare", shorterThanReference("box.phone", 1, 10))} ${lowerMaxTip}`,
    ]);
  });
});

describe("the guard on a value that fails, which may not get shorter (review round 3)", () => {
  // A price written as text with a pattern: the generator's letters fail it.
  const priceSchema = z.strictObject({
    price: field(
      z
        .string()
        .min(1)
        .max(12)
        .regex(/^£[0-9]+(?:\.[0-9]{2})?$/u),
      {
        label: "Price",
        help: "The price, such as £4.50.",
      },
    ),
  });
  const priceStart = { price: "£4.50" };

  it("refuses a realistic price or a single digit in place of the generated one", () => {
    for (const price of ["£4.50", "1"]) {
      const toy = toyBlock(priceSchema, priceStart, (generated) => ({
        ...(generated as Content),
        price,
      }));
      for (const kind of longestWordsKinds) {
        expect(
          longestSampleProblems(toy.block, "only", kind, toy.registry).join("\n"),
          `${price}, ${kind.id}`,
        ).toContain(
          `${refusal("toy", "only", kind.id, `made "price" shorter than generated: ${price.length} long, generated 12, the field's \`.max()\``)} ${lowerMaxTip}`,
        );
      }
    }
  });

  it("takes a price at its limit", () => {
    const toy = toyBlock(priceSchema, priceStart, (generated) => ({
      ...(generated as Content),
      price: "£12345678.90",
    }));
    expect(problemsFor(toy)).toEqual([]);
  });

  // A rule across fields that names the field it is about, as the site model's picture rule does.
  const rangeSchema = z
    .strictObject({
      from: field(z.string().min(1).max(20), { label: "From", help: "The first." }),
      to: field(z.string().min(1).max(20), { label: "To", help: "The second." }),
    })
    .refine((value) => value.from < value.to, {
      message: "To must come after From.",
      path: ["to"],
    });
  const rangeStart = { from: "A", to: "B" };
  const late = "\u{d7a3}".repeat(20);

  it("refuses meeting a rule that names a field by shortening that field", () => {
    const toy = toyBlock(rangeSchema, rangeStart, (generated) => {
      const value = generated as { from: string; to: string };
      return value.from < value.to ? value : { ...value, to: "Z" };
    });
    expect(problemsFor(toy).join("\n")).toContain('made "to" shorter than generated');
  });

  it("takes meeting it by changing the named field to an equally long valid value", () => {
    const toy = toyBlock(rangeSchema, rangeStart, (generated) => {
      const value = generated as { from: string; to: string };
      return value.from < value.to ? value : { ...value, to: late };
    });
    expect(problemsFor(toy)).toEqual([]);
  });

  // The same rule inside each item of a list.
  const hoursSchema = z.strictObject({
    hours: field(
      z
        .array(
          field(
            z
              .strictObject({
                opens: field(z.string().min(1).max(5), { label: "Opens", help: "When it opens." }),
                closes: field(z.string().min(1).max(5), {
                  label: "Closes",
                  help: "When it closes.",
                }),
              })
              .refine((value) => value.opens < value.closes, {
                message: "It must close after it opens.",
                path: ["closes"],
              }),
            { label: "Day", help: "One day's hours.", start: { opens: "09:00", closes: "17:00" } },
          ),
        )
        .max(3),
      { label: "Opening hours", help: "When you are open." },
    ),
  });
  const hoursStart = { hours: [] };
  const fixHours = (closes: string) => (generated: never) => {
    const value = generated as { hours: { opens: string; closes: string }[] };
    return {
      hours: value.hours.map((day) => (day.opens < day.closes ? day : { ...day, closes })),
    };
  };

  it("refuses a shorter value inside a list item", () => {
    const toy = toyBlock(hoursSchema, hoursStart, fixHours("Z"));
    const wide = longestWordsKinds[0];
    if (!wide) throw new Error("No kind");
    expect(longestSampleProblems(toy.block, "only", wide, toy.registry).join("\n")).toContain(
      'made "hours.0.closes" shorter than generated',
    );
  });

  it("takes an equally long valid value inside a list item", () => {
    expect(problemsFor(toyBlock(hoursSchema, hoursStart, fixHours("\u{d7a3}".repeat(5))))).toEqual(
      [],
    );
  });

  // A rule on a list: no "M" in any tag. The wide letters break it.
  const tagsSchema = z.strictObject({
    tags: field(
      z
        .array(field(z.string().min(1).max(10), { label: "Tag", help: "A tag.", start: "Tag" }))
        .max(4)
        .refine((tags) => tags.every((tag) => !tag.includes("M")), { message: "No M in a tag." }),
      { label: "Tags", help: "Some tags." },
    ),
  });
  const fixTags = (count: number) => (generated: never) => {
    const value = generated as { tags: string[] };
    return value.tags.every((tag) => !tag.includes("M"))
      ? value
      : { tags: Array.from({ length: count }, () => "W".repeat(10)) };
  };

  it("refuses a list that ends with fewer items under its failing rule", () => {
    const toy = toyBlock(tagsSchema, { tags: [] }, fixTags(1));
    expect(problemsFor(toy).join("\n")).toContain('left fewer items in "tags" than generated');
  });

  it("takes the list with as many items, each as long", () => {
    expect(problemsFor(toyBlock(tagsSchema, { tags: [] }, fixTags(4)))).toEqual([]);
  });
});

describe("the guard on an optional field a rule names with path (review round 4)", () => {
  const contact = {
    phone: field(z.string().max(20), {
      label: "Phone",
      help: "A phone.",
      start: "",
    }).exactOptional(),
    email: field(z.string().max(40), {
      label: "Email",
      help: "An email.",
      start: "",
    }).exactOptional(),
  };
  const needsOne = (value: { phone?: string; email?: string }) =>
    value.phone !== undefined || value.email !== undefined;
  const rootSchema = z
    .strictObject(contact)
    .refine(needsOne, { message: "Give a phone or an email.", path: ["email"] });
  const groupSchema = z.strictObject({
    box: field(
      z
        .strictObject(contact)
        .refine(needsOne, { message: "Give a phone or an email.", path: ["email"] }),
      { label: "Contact", help: "How to reach you." },
    ),
  });
  const bare = longestWordsKinds.find((kind) => !kind.optionalFields);
  if (!bare) throw new Error("No bare kind");
  const forty = longestText(40, "wide");

  const rootHook = (email: string) => (generated: never) => {
    const value = generated as Content;
    return needsOne(value) ? value : { ...value, email };
  };
  const groupHook = (email: string) => (generated: never) => {
    const value = generated as { box: Content };
    return needsOne(value.box) ? value : { box: { ...value.box, email } };
  };

  for (const email of ["hello@example.com", "1"]) {
    it(`refuses adding a short email ("${email}") under the rule, at the root and in a group`, () => {
      const root = toyBlock(rootSchema, { email: "a" }, rootHook(email));
      expect(longestSampleProblems(root.block, "only", bare, root.registry)).toContain(
        `${refusal("toy", "only", "wide-bare", shorterThanReference("email", email.length, 40))} ${lowerMaxTip}`,
      );
      const group = toyBlock(groupSchema, { box: { email: "a" } }, groupHook(email));
      expect(longestSampleProblems(group.block, "only", bare, group.registry)).toContain(
        `${refusal("toy", "only", "wide-bare", shorterThanReference("box.email", email.length, 40))} ${lowerMaxTip}`,
      );
    });
  }

  it("takes adding the email as long as the field allows, at the root and in a group", () => {
    expect(problemsFor(toyBlock(rootSchema, { email: "a" }, rootHook(forty)))).toEqual([]);
    expect(problemsFor(toyBlock(groupSchema, { box: { email: "a" } }, groupHook(forty)))).toEqual(
      [],
    );
  });

  // A rule that names a field inside an optional group the bare kind leaves out.
  // The group has a required sibling of the named field, and the layout another
  // optional field the rule has nothing to do with (M2-T07's fifth review).
  const nestedSchema = z
    .strictObject({
      title: field(z.string().min(1).max(10), { label: "Title", help: "The title." }),
      extra: field(
        z.strictObject({
          note: field(z.string().min(1).max(10), { label: "Note", help: "A note." }),
          label: field(z.string().min(1).max(12), { label: "Label", help: "A label." }),
        }),
        { label: "Extra", help: "More.", start: { note: "A note", label: "A label" } },
      ).exactOptional(),
      other: field(z.string().max(8), {
        label: "Other",
        help: "Other.",
        start: "",
      }).exactOptional(),
    })
    .refine((value) => value.extra !== undefined, {
      message: "Add a note.",
      path: ["extra", "note"],
    });
  const nestedStart = { title: "T", extra: { note: "N", label: "L" }, other: "O" };
  const nestedHook =
    (extra: Content, more: Content = {}) =>
    (generated: never) => {
      const value = generated as Content;
      return value.extra === undefined ? { ...value, extra, ...more } : value;
    };
  // The sample with every optional field present gives the group a 12-letter label
  // starting at another letter: the same length in other letters must pass.
  const reference = longestWordsSample(nestedSchema, "wide", { optionalFields: true }) as {
    extra: { note: string; label: string };
    other: string;
  };
  const sameLength = "M".repeat(12);

  it("takes adding the optional group the named field is in, its required sibling as long in other letters", () => {
    expect(reference.extra.label).not.toBe(sameLength);
    expect(
      problemsFor(
        toyBlock(
          nestedSchema,
          nestedStart,
          nestedHook({ note: longestText(10, "wide"), label: sameLength }),
        ),
      ),
    ).toEqual([]);
  });

  it("refuses the group with its named field or its required sibling shorter, saying what it is held to", () => {
    const shortNote = toyBlock(
      nestedSchema,
      nestedStart,
      nestedHook({ note: "N", label: sameLength }),
    );
    expect(longestSampleProblems(shortNote.block, "only", bare, shortNote.registry)).toContain(
      `${refusal("toy", "only", "wide-bare", shorterThanReference("extra.note", 1, 10))} ${lowerMaxTip}`,
    );
    const shortLabel = toyBlock(
      nestedSchema,
      nestedStart,
      nestedHook({ note: longestText(10, "wide"), label: "L" }),
    );
    expect(longestSampleProblems(shortLabel.block, "only", bare, shortLabel.registry)).toContain(
      `${refusal("toy", "only", "wide-bare", shorterThanReference("extra.label", 1, 12))} ${lowerMaxTip}`,
    );
  });

  it("says a group added without one of its required fields was added without it", () => {
    const toy = toyBlock(nestedSchema, nestedStart, nestedHook({ note: longestText(10, "wide") }));
    expect(longestSampleDetail(toy.block, "only", bare).refused).toEqual([
      'added "extra" without its required field "extra.label"',
    ]);
  });

  it("refuses adding an optional field the rule does not name alongside, even at full length", () => {
    const toy = toyBlock(
      nestedSchema,
      nestedStart,
      nestedHook({ note: longestText(10, "wide"), label: sameLength }, { other: reference.other }),
    );
    expect(longestSampleProblems(toy.block, "only", bare, toy.registry)).toContain(
      refusal("toy", "only", "wide-bare", 'added the optional field "other"'),
    );
  });
});

describe("the guard on the items of a list whose rule fails (review round 4)", () => {
  // No two tags alike: the wide letters repeat every five, so items 0 and 5 match.
  const schema = z.strictObject({
    tags: field(
      z
        .array(field(z.string().min(1).max(8), { label: "Tag", help: "A tag.", start: "Tag" }))
        .max(8)
        .refine((tags) => new Set(tags).size === tags.length, { message: "No two tags alike." }),
      { label: "Tags", help: "Some tags." },
    ),
  });
  const unique = (tags: string[]) => new Set(tags).size === tags.length;

  it("refuses items shorter than generated, though there are as many", () => {
    const toy = toyBlock(schema, { tags: [] }, (generated) => {
      const value = generated as { tags: string[] };
      return unique(value.tags) ? value : { tags: value.tags.map((_, index) => `Tag ${index}`) };
    });
    expect(problemsFor(toy).join("\n")).toContain('made "tags.0" shorter than generated');
  });

  it("takes items made unique at the same length", () => {
    const toy = toyBlock(schema, { tags: [] }, (generated) => {
      const value = generated as { tags: string[] };
      return unique(value.tags)
        ? value
        : {
            tags: value.tags.map((tag, index) =>
              index < 5 ? tag : "M".repeat(tag.length - 1) + index,
            ),
          };
    });
    expect(problemsFor(toy)).toEqual([]);
  });
});

describe("the guard on a setting under a failing rule (M2-T07's third review)", () => {
  // A note with an M shows only when it is switched off, small or in at most two
  // places: the generated wide letters (on, large, eight) break it. An honest
  // hook rewrites the note; a careless one switches the note off, makes it small
  // or shows it less, each of which hides the note it should lay out.
  const settings = {
    note: field(z.string().min(1).max(10), { label: "Note", help: "A note." }),
    shown: field(z.boolean(), { label: "Show the note", help: "Whether the note shows." }),
    size: choice(
      [
        ["small", "Small"],
        ["large", "Large"],
      ],
      { label: "Size", help: "How big the note is." },
    ),
    places: field(z.int().min(1).max(8), { label: "Places", help: "Where it shows." }),
  };
  type Settings = { note: string; shown: boolean; size: string; places: number };
  const allowed = (value: Settings) =>
    !value.note.includes("M") || !value.shown || value.size === "small" || value.places <= 2;
  const schema = z
    .strictObject(settings)
    .refine(allowed, { message: "No M in a note that shows." });
  const start = { note: "Hello", shown: true, size: "large", places: 1 };
  const fixing = (change: (value: Settings) => Settings) => (generated: never) => {
    const value = generated as Settings;
    return allowed(value) ? value : change(value);
  };

  it("takes an honest hook that rewrites the note in the generated letters", () => {
    const toy = toyBlock(
      schema,
      start,
      fixing((value) => ({ ...value, note: value.note.replaceAll("M", "W") })),
    );
    expect(problemsFor(toy)).toEqual([]);
  });

  it("refuses a hook that switches the note off, makes it small or shows it in fewer places", () => {
    const changes: [string, string, (value: Settings) => Settings][] = [
      ["shown", "true", (value) => ({ ...value, shown: false })],
      ["size", '"large"', (value) => ({ ...value, size: "small" })],
      ["places", "8", (value) => ({ ...value, places: 1 })],
    ];
    for (const [path, generatedValue, change] of changes) {
      const toy = toyBlock(schema, start, fixing(change));
      const wide = longestWordsKinds[0];
      if (!wide) throw new Error("No kind");
      expect(longestSampleProblems(toy.block, "only", wide, toy.registry), path).toEqual([
        refusal(
          "toy",
          "only",
          "wide",
          `changed "${path}" under a failing rule: an on/off, a number or a choice keeps the value it was generated with (${generatedValue}) unless the rule names it with \`path\``,
        ),
      ]);
      expect(longestSampleOf(toy.block, "only", wide), path).toEqual(
        longestWordsSample(schema, "wide"),
      );
    }
  });

  it("lets a setting change when the rule names it with path", () => {
    const named = z.strictObject(settings).refine(allowed, {
      message: "No M in a note that shows.",
      path: ["shown"],
    });
    const toy = toyBlock(
      named,
      start,
      fixing((value) => ({ ...value, shown: false })),
    );
    expect(problemsFor(toy)).toEqual([]);
  });
});

describe("the guard on a key the layout does not have (M2-T07's third review)", () => {
  it("says a misspelt key is not a field, rather than an optional field added", () => {
    for (const { kind, problems } of problemsOf((generated) => ({
      ...(generated as Content),
      nmae: "Kirkstall Crumb",
    }))) {
      expect(problems, kind).toContain(
        refusal("header", "simple", kind, 'added "nmae", which is not a field of this layout'),
      );
    }
  });

  it("refuses a misspelt key added under a failing rule, which the guard used to let through", () => {
    const box = z
      .strictObject({
        phone: field(z.string().max(10), {
          label: "Phone",
          help: "A phone.",
          start: "",
        }).exactOptional(),
        email: field(z.string().max(20), {
          label: "Email",
          help: "An email.",
          start: "",
        }).exactOptional(),
      })
      .refine((value) => value.phone !== undefined || value.email !== undefined, {
        message: "Give a phone or an email.",
      });
    const schema = z.strictObject({
      box: field(box, { label: "Contact", help: "How to reach you." }),
    });
    const toy = toyBlock(schema, { box: { phone: "0113" } }, (generated) => {
      const value = generated as { box: Content };
      return Object.keys(value.box).length > 0
        ? value
        : { box: { emial: longestText(20, "wide") } };
    });
    const bare = longestWordsKinds.find((kind) => !kind.optionalFields);
    if (!bare) throw new Error("No bare kind");
    const detail = longestSampleDetail(toy.block, "only", bare);
    expect(detail.refused).toEqual(['added "box.emial", which is not a field of this layout']);
    expect(detail.sample).toEqual(detail.generated);
  });
});

describe("the kind a hook is given (M2-T07's third review)", () => {
  it("is frozen, so a hook that writes to it throws instead of changing the kind for every later sample", () => {
    for (const kind of longestWordsKinds) expect(Object.isFrozen(kind), kind.id).toBe(true);
    // `Hook` here types the kind as writable; `BlockFixtures.longest` types it readonly.
    const header = headerWith((generated, kind) => {
      kind.optionalFields = false;
      return generated;
    });
    const wide = longestWordsKinds[0];
    if (!wide) throw new Error("No kind");
    const detail = longestSampleDetail(header, "simple", wide);
    expect(detail.thrown).toMatch(/^TypeError: /u);
    expect(wide.optionalFields).toBe(true);
    expect(detail.sample).toEqual(detail.generated);
  });
});

describe("a refused hook's message (M2-T07's third review)", () => {
  it("lists every path the hook changed and states the rule once", () => {
    // A hook that ignores the kind: the bakery's own header, in every kind.
    const fixed = headerFixtures.examples[0]?.props;
    if (!fixed) throw new Error("No example");
    for (const { kind, problems } of problemsOf(() => fixed)) {
      const refused = problems.filter((problem) => problem.includes("`longest.simple`"));
      expect(refused, kind).toHaveLength(1);
      const [message = ""] = refused;
      expect(message.split(hookRule)).toHaveLength(2);
      expect(message.endsWith(hookRule), kind).toBe(true);
      expect(message.split("; ").length, kind).toBeGreaterThan(1);
    }
  });
});

describe("a link the hook adds where a rule names it (M2-T07's fifth review)", () => {
  const schema = z
    .strictObject({
      title: field(z.string().min(1).max(10), { label: "Title", help: "The title." }),
      action: field(linkSchema, {
        label: "Button",
        help: "A button.",
        start: { label: "Visit", to: { kind: "url", href: "https://example.com" } },
      }).exactOptional(),
    })
    .refine((value) => value.action !== undefined, { message: "Add a button.", path: ["action"] });
  const start = {
    title: "T",
    action: { label: "Visit", to: { kind: "url", href: "https://example.com" } },
  };
  const adding = (to: unknown) => (generated: never) => {
    const value = generated as Content;
    return value.action === undefined
      ? { ...value, action: { label: longestText(80, "wide"), to } }
      : value;
  };
  const bare = longestWordsKinds.find((kind) => !kind.optionalFields);
  if (!bare) throw new Error("No bare kind");

  it("takes a button to a web address", () => {
    expect(
      problemsFor(toyBlock(schema, start, adding({ kind: "url", href: "https://example.com" }))),
    ).toEqual([]);
  });

  it("refuses a shorter web address, giving the lengths without naming a .max() it does not reach", () => {
    const toy = toyBlock(schema, start, adding({ kind: "url", href: "https://e.co" }));
    expect(longestSampleDetail(toy.block, "only", bare).refused).toEqual([
      shorterThanReference("action.to.href", 12, 19, false),
    ]);
  });

  it("does not tell an author to lower a .max() for a web address made shorter", () => {
    const toy = toyBlock(schema, start, adding({ kind: "url", href: "https://e.co" }));
    const [problem = ""] = longestSampleProblems(toy.block, "only", bare, toy.registry);
    expect(problem).toContain(shorterThanReference("action.to.href", 12, 19, false));
    expect(problem).not.toContain(lowerMaxTip);
  });

  it("refuses a button to a page or an email address, and says so", () => {
    for (const to of [
      { kind: "page", pageId: "pg_menu" },
      { kind: "email", address: "hello@example.com" },
    ]) {
      const toy = toyBlock(schema, start, adding(to));
      expect(longestSampleDetail(toy.block, "only", bare).refused, to.kind).toEqual([
        'made the link "action" lead somewhere other than a web address: the generated link leads to one, and so must a link the hook changes or adds',
      ]);
    }
  });
});

describe("an optional field removed under a failing rule (left open by M2-T13)", () => {
  // A note beside a logo has no M: the wide letters break it, and a careless hook
  // drops the logo. The guard lets that through; the fullness check does not.
  const schema = z
    .strictObject({
      note: field(z.string().min(1).max(10), { label: "Note", help: "A note." }),
      logo: field(z.string().max(10), {
        label: "Logo",
        help: "A logo.",
        start: "",
      }).exactOptional(),
    })
    .refine((value) => value.logo === undefined || !value.note.includes("M"), {
      message: "No M in a note beside a logo.",
    });

  it("passes the guard, and fails checkBlock as not full", () => {
    const toy = toyBlock(schema, { note: "Hello" }, (generated) => {
      const { logo: _dropped, ...rest } = generated as Content;
      return rest;
    });
    const wide = longestWordsKinds[0];
    if (!wide) throw new Error("No kind");
    expect(longestSampleDetail(toy.block, "only", wide).refused).toEqual([]);
    expect(longestSampleProblems(toy.block, "only", wide, toy.registry)).toEqual([
      expect.stringMatching(
        /^Block "toy", layout "only", longest-words sample "wide": .*logo.* is left out\.$/u,
      ),
    ]);
  });
});

describe("a setting in a group the hook adds (M2-T13 review)", () => {
  const schema = z
    .strictObject({
      extra: field(
        z.strictObject({
          note: field(z.string().min(1).max(10), { label: "Note", help: "A note." }),
          size: choice(
            [
              ["small", "Small"],
              ["large", "Large"],
            ],
            { label: "Size", help: "How big." },
          ),
        }),
        { label: "Extra", help: "More.", start: { note: "n", size: "small" } },
      ).exactOptional(),
    })
    .refine((value) => value.extra !== undefined, {
      message: "Add a note.",
      path: ["extra", "note"],
    });

  it("says the value the sample with every optional field present gives it", () => {
    const toy = toyBlock(schema, { extra: { note: "n", size: "small" } }, (generated) => {
      const value = generated as Content;
      return value.extra === undefined
        ? { extra: { note: longestText(10, "wide"), size: "small" } }
        : value;
    });
    const bare = longestWordsKinds.find((kind) => !kind.optionalFields);
    if (!bare) throw new Error("No bare kind");
    expect(longestSampleDetail(toy.block, "only", bare).refused).toEqual([
      'changed "extra.size" under a failing rule: an on/off, a number or a choice keeps the value the generator gives it with every optional field present ("large") unless the rule names it with `path`',
    ]);
  });
});

describe("a picture's optional part removed under a failing rule (M2-T18)", () => {
  // A card's title may have no M: the wide letters break it. A careless hook also
  // drops the picture's file or its note. The fullness check takes a picture as
  // one value, so the guard keeps every part of it.
  const card = z
    .strictObject({
      title: field(z.string().min(1).max(10), { label: "Title", help: "The title." }),
      picture: field(imageSchema, { label: "Picture", help: "The picture." }),
    })
    .refine((value) => !value.title.includes("M"), { message: "No M in a card's title." });
  const schema = z.strictObject({ card: field(card, { label: "Card", help: "A card." }) });
  const start = { card: { title: "T", picture: { alt: "", wanted: "x" } } };
  /** Rewrites the title's M as W where the rule fails, and drops `part` of the picture if given. */
  const dropping =
    (part?: string): Hook =>
    (generated) => {
      const value = generated as { card: { title: string; picture: Content } };
      if (!value.card.title.includes("M")) return value;
      const picture = { ...value.card.picture };
      if (part !== undefined) delete picture[part];
      return { card: { title: value.card.title.replaceAll("M", "W"), picture } };
    };

  for (const part of ["assetId", "wanted"]) {
    it(`refuses the picture's ${part} removed, where the rule fails, and lays out the generated sample`, () => {
      const toy = toyBlock(schema, start, dropping(part));
      const did = `removed "card.picture.${part}" from the picture "card.picture": a picture under a failing rule keeps every part it was generated with`;
      for (const kind of longestWordsKinds) {
        // The rule fails in the wide letters only: there are no M in Japanese or the mixed letters.
        const wide = kind.characters === "wide";
        expect(longestSampleDetail(toy.block, "only", kind).refused, kind.id).toEqual(
          wide ? [did] : [],
        );
        expect(longestSampleProblems(toy.block, "only", kind, toy.registry), kind.id).toEqual(
          wide ? [refusal("toy", "only", kind.id, did)] : [],
        );
        expect(longestSampleOf(toy.block, "only", kind), kind.id).toHaveProperty(
          `card.picture.${part}`,
        );
      }
    });
  }

  it("takes the same hook when it keeps the picture whole", () => {
    expect(problemsFor(toyBlock(schema, start, dropping()))).toEqual([]);
  });

  // A group a path rule needs, holding a picture: "wide-bare" leaves the group out.
  const framed = z
    .strictObject({
      extra: field(
        z.strictObject({
          note: field(z.string().min(1).max(10), { label: "Note", help: "A note." }),
          picture: field(imageSchema, { label: "Picture", help: "The picture." }),
        }),
        { label: "Extra", help: "More.", start: { note: "n", picture: { alt: "" } } },
      ).exactOptional(),
    })
    .refine((value) => value.extra !== undefined, {
      message: "Add a note.",
      path: ["extra", "note"],
    });
  const framedStart = { extra: { note: "n", picture: { alt: "" } } };
  const bare = longestWordsKinds.find((kind) => !kind.optionalFields);
  if (!bare) throw new Error("No bare kind");
  const reference = longestWordsSample(framed, "wide") as { extra: { picture: Content } };
  const adding =
    (picture: Content): Hook =>
    (generated) => {
      const value = generated as Content;
      return value.extra === undefined
        ? { extra: { note: longestText(10, "wide"), picture } }
        : value;
    };

  it("refuses a picture the hook adds without its note, and takes it with every part", () => {
    const { wanted: _left, ...withoutNote } = reference.extra.picture;
    const toy = toyBlock(framed, framedStart, adding(withoutNote));
    const did =
      'added the picture "extra.picture" without "extra.picture.wanted": a picture the hook adds keeps every part the sample with every optional field present gives it';
    expect(longestSampleDetail(toy.block, "only", bare).refused).toEqual([did]);
    expect(longestSampleProblems(toy.block, "only", bare, toy.registry)).toEqual([
      refusal("toy", "only", "wide-bare", did),
    ]);
    expect(problemsFor(toyBlock(framed, framedStart, adding(reference.extra.picture)))).toEqual([]);
  });
});

describe("a link changed to another kind of link outside a failing rule (M2-T18)", () => {
  // The code fails its pattern in every kind; the button is filled validly.
  const schema = z.strictObject({
    code: field(
      z
        .string()
        .min(1)
        .max(6)
        .regex(/^[0-9]+$/u),
      { label: "Code", help: "The code." },
    ),
    action: field(linkSchema, { label: "Button", help: "A button." }),
  });
  const start = {
    code: "1",
    action: { label: "Go", to: { kind: "url", href: "https://example.com" } },
  };
  const leading =
    (to: unknown): Hook =>
    (generated) => {
      const value = generated as { action: Content };
      return { ...value, code: "1".repeat(6), action: { ...value.action, to } };
    };
  const wide = longestWordsKinds[0];
  if (!wide) throw new Error("No kind");

  it("says it once for a page, a section, a phone number and an email address", () => {
    const did =
      'made the link "action" lead somewhere other than a web address, where the generated sample already filled it validly';
    for (const to of [
      { kind: "page", pageId: "pg_menu" },
      { kind: "section", sectionId: "sec_cakesorder" },
      { kind: "phone", number: "0113 496 0000" },
      { kind: "email", address: "hello@example.com" },
    ]) {
      const toy = toyBlock(schema, start, leading(to));
      expect(longestSampleDetail(toy.block, "only", wide).refused, to.kind).toEqual([did]);
      expect(longestSampleProblems(toy.block, "only", wide, toy.registry), to.kind).toEqual([
        refusal("toy", "only", "wide", did),
      ]);
    }
  });

  it("names the web address when the link still leads to one", () => {
    const toy = toyBlock(schema, start, leading({ kind: "url", href: "https://example.org" }));
    expect(longestSampleDetail(toy.block, "only", wide).refused).toEqual([
      'changed "action.to.href", which the generated sample already filled validly',
    ]);
  });
});
