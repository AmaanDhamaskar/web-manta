// The guard on a block's `longest` hook: it may make a generated sample valid,
// never easier to lay out.

import { createRegistry, field } from "@builder/site-model";
import { describe, expect, it } from "vitest";
import * as z from "zod";

import { fontChoices } from "../brand/fonts";
import { headerDefinition } from "../blocks/header/definition";
import { headerFixtures } from "../blocks/header/fixtures";
import { defineBlock } from "../contract/define-block";
import { blockRegistry } from "../definitions";
import { longestSampleProblems } from "./longest-check";
import { longestText, longestWordsKinds, longestWordsSample } from "./longest-words";
import { blockSamples, longestSampleDetail, longestSampleOf } from "./samples";

type Hook = (generated: never, kind: { optionalFields: boolean }) => unknown;
type Content = Record<string, unknown>;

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
        `Layout "simple", longest-words sample "${kind}": the block's \`longest.simple\` changed "name", which the generated sample already filled validly. The hook may only make the generated sample valid: replace a value that fails its own schema or a rule (with a valid one no shorter than generated), or, where a rule on a group or list fails, change the fields under it without shortening a text or dropping a list item, and return everything else as generated (return \`generated\` unchanged for a kind that already passes). Its output is not used.`,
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
    expect(longestSampleProblems(toy.block, "only", bare, toy.registry).join("\n")).toContain(
      "add `longest: { only:",
    );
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
    expect(problemsFor(toy).join("\n")).toContain('made "box.phone" shorter than generated');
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
          `Layout "only", longest-words sample "${kind.id}": the block's \`longest.only\` made "price" shorter than generated.`,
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
      expect(longestSampleProblems(root.block, "only", bare, root.registry).join("\n")).toContain(
        `Layout "only", longest-words sample "wide-bare": the block's \`longest.only\` made "email" shorter than generated.`,
      );
      const group = toyBlock(groupSchema, { box: { email: "a" } }, groupHook(email));
      expect(longestSampleProblems(group.block, "only", bare, group.registry).join("\n")).toContain(
        `Layout "only", longest-words sample "wide-bare": the block's \`longest.only\` made "box.email" shorter than generated.`,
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
  const nestedSchema = z
    .strictObject({
      title: field(z.string().min(1).max(10), { label: "Title", help: "The title." }),
      extra: field(
        z.strictObject({
          note: field(z.string().min(1).max(10), { label: "Note", help: "A note." }),
        }),
        { label: "Extra", help: "More.", start: { note: "A note" } },
      ).exactOptional(),
    })
    .refine((value) => value.extra !== undefined, {
      message: "Add a note.",
      path: ["extra", "note"],
    });
  const nestedHook = (note: string) => (generated: never) => {
    const value = generated as Content;
    return value.extra === undefined ? { ...value, extra: { note } } : value;
  };

  it("takes adding the optional group the named field is in, as long as generated, and refuses a shorter one", () => {
    const start = { title: "T", extra: { note: "N" } };
    expect(problemsFor(toyBlock(nestedSchema, start, nestedHook(longestText(10, "wide"))))).toEqual(
      [],
    );
    const short = toyBlock(nestedSchema, start, nestedHook("N"));
    expect(longestSampleProblems(short.block, "only", bare, short.registry).join("\n")).toContain(
      'made "extra.note" shorter than generated',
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
