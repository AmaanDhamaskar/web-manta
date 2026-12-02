// What `checkBlock` tells a block's author about the longest-words samples: the
// full path of a field the generator cannot fill, advice worked out over all four
// kinds (code only where one unconditional hook is right in all of them, words
// otherwise), why a refused value is refused, and a hook that throws.

import {
  choice,
  createRegistry,
  emailAddressSchema,
  field,
  webAddressSchema,
} from "@builder/site-model";
import { describe, expect, it } from "vitest";
import * as z from "zod";

import { fontChoices } from "../brand/fonts";
import { headerDefinition } from "../blocks/header/definition";
import { headerFixtures } from "../blocks/header/fixtures";
import { defineBlock } from "../contract/define-block";
import { hookRule, longestSampleProblems, lowerMaxTip } from "./longest-check";
import { longestWordsKinds, longestWordsSample } from "./longest-words";
import { blockSamples, longestSampleDetail } from "./samples";

type Hook = (generated: never, kind: { optionalFields: boolean; readonly id: string }) => unknown;
type Content = Record<string, unknown>;

/** A one-layout block over `schema`, with a `longest` hook if given. */
function toyBlock(schema: z.ZodType, start: unknown, hook?: Hook, layout = "only") {
  const definition = defineBlock({
    type: "toy",
    label: "Toy",
    description: "A block for this test.",
    placement: "page",
    layouts: [{ id: layout, label: "Only", schema: schema as never }],
    defaults: { [layout]: start as never },
  });
  return {
    block: {
      definition,
      fixtures: {
        full: { [layout]: start },
        examples: [],
        ...(hook ? { longest: { [layout]: hook } } : {}),
      },
    },
    registry: createRegistry({ blocks: [definition], fonts: fontChoices }),
    layout,
  };
}

function kindOf(id: string) {
  const kind = longestWordsKinds.find((candidate) => candidate.id === id);
  if (!kind) throw new Error(`No kind "${id}"`);
  return kind;
}

const problemsIn = (toy: ReturnType<typeof toyBlock>, kindId: string): string[] =>
  longestSampleProblems(toy.block, toy.layout, kindOf(kindId), toy.registry);

const everyKind = (toy: ReturnType<typeof toyBlock>): string[] =>
  longestWordsKinds.flatMap((kind) => problemsIn(toy, kind.id));

const digits = (pattern: RegExp, max: number, label: string) =>
  field(z.string().min(1).max(max).regex(pattern), { label, help: `The ${label.toLowerCase()}.` });

const needsHelp =
  "The sample is made from each field's kind and limits only, so a pattern or a rule needs the block's help: ";

/** The `.max()` sentence that ends advice for a text at its field's limit. */
const atMax =
  " That length is the field's `.max()`: if no valid value is that long, lower the `.max()` to the length of the longest valid value.";

/** What the advice adds when its kinds stand in different ways. */
const tellApart =
  " The hook's second argument says which kind it is given: `kind.id` (`LongestWordsKind`).";

/**
 * The advice (what follows "needs the block's help: ") in every kind's message
 * about `field`: one text, the same in each.
 */
function adviceFor(problems: readonly string[], fieldName: string): string {
  const texts = problems
    .filter((problem) => problem.includes(`: ${fieldName} does not pass its schema: `))
    .map((problem) => problem.slice(problem.indexOf(needsHelp) + needsHelp.length));
  expect(texts.length, fieldName).toBeGreaterThan(0);
  expect(new Set(texts).size, `${fieldName}: the same advice in every kind's message`).toBe(1);
  return texts[0] ?? "";
}

/**
 * The code an "add a hook" message gives, with each placeholder replaced by that
 * many digits, evaluated as a block's fixtures would hold it: the hook for
 * `layout`; `undefined` when no message gives code.
 */
function pastedOrNone(problems: readonly string[], layout: string): Hook | undefined {
  const message = problems.find((problem) => problem.includes("add `longest: {"));
  if (message === undefined) return undefined;
  const code = /add `(longest: \{.*? \})`/u.exec(message)?.[1];
  if (!code) throw new Error(`No code to paste in:\n${message}`);
  const filled = code.replace(/<a valid value (\d+) long>/gu, (_, length: string) =>
    JSON.stringify("1".repeat(Number(length))),
  );
  // The message's own code, run as written: the point of these tests.
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const make = new Function(`return ({ ${filled} });`) as () => {
    longest: Record<string, Hook>;
  };
  const hook = make().longest[layout];
  if (!hook) throw new Error(`The code has no hook for "${layout}": ${filled}`);
  return hook;
}

const pasted = (problems: readonly string[], layout: string): Hook => {
  const hook = pastedOrNone(problems, layout);
  if (!hook) throw new Error(`No code to paste in:\n${problems.join("\n")}`);
  return hook;
};

/** Any code a words case gives must pass when pasted: there must be none, or it must be right. */
function noWrongCode(schema: z.ZodType, start: unknown, problems: readonly string[]): void {
  const hook = pastedOrNone(problems, "only");
  if (hook) expect(everyKind(toyBlock(schema, start, hook))).toEqual([]);
}

const optionalText = (max: number, label: string) =>
  field(z.string().max(max), { label, help: `The ${label}.`, start: "" }).exactOptional();
const requiredText = (max: number, label: string) =>
  field(z.string().min(1).max(max), { label, help: `The ${label}.` });
const optionalGroup = <Shape extends z.ZodType>(shape: Shape, label: string, start: unknown) =>
  field(shape, { label, help: "A group.", start: start as z.input<Shape> }).exactOptional();

describe("advice given as code: one unconditional hook, right in all four kinds", () => {
  const code = (max: number) => digits(/^[0-9]+$/u, max, "Code");
  const shapes: { name: string; schema: z.ZodType; start: unknown; layout?: string }[] = [
    {
      name: "a required field at the top",
      schema: z.strictObject({ code: code(6) }),
      start: { code: "1" },
    },
    {
      name: "a required field in a required group",
      schema: z.strictObject({
        box: field(z.strictObject({ code: code(10) }), { label: "Box", help: "A box." }),
      }),
      start: { box: { code: "1" } },
    },
    {
      name: "keys that are not bare names: a layout and a group",
      schema: z.strictObject({
        "opening-hours": field(z.strictObject({ code: code(6) }), {
          label: "Hours",
          help: "When you are open.",
        }),
      }),
      start: { "opening-hours": { code: "1" } },
      layout: "image-behind",
    },
    {
      // Q: there and failing in three kinds, left out and missed in "wide-bare".
      name: "an optional field with a pattern that a path rule names",
      schema: z
        .strictObject({
          phone: field(
            z
              .string()
              .min(1)
              .max(6)
              .regex(/^[0-9]+$/u),
            {
              label: "Phone",
              help: "A phone.",
              start: "1",
            },
          ).exactOptional(),
          email: optionalText(20, "email"),
        })
        .refine((value) => value.phone !== undefined || value.email !== undefined, {
          message: "Give a phone or an email.",
          path: ["phone"],
        }),
      start: { phone: "1" },
    },
  ];
  for (const shape of shapes) {
    it(`${shape.name}: the pasted code passes in all four kinds`, () => {
      const layout = shape.layout ?? "only";
      const advised = everyKind(toyBlock(shape.schema, shape.start, undefined, layout));
      const hook = pasted(advised, layout);
      expect(everyKind(toyBlock(shape.schema, shape.start, hook, layout))).toEqual([]);
    });
  }

  it("names a nested field by its full path, and gives its code and length once for every kind", () => {
    const [, nested] = shapes;
    if (!nested) throw new Error("No shape");
    const problems = everyKind(toyBlock(nested.schema, nested.start));
    expect(problems).toHaveLength(4);
    expect(problems[0]).toMatch(
      /^Block "toy", layout "only", longest-words sample "wide": field "box\.code" does not pass its schema: /u,
    );
    expect(adviceFor(problems, 'field "box.code"')).toBe(
      `in its fixtures.ts, add \`longest: { only: (generated) => ({ ...generated, box: { ...generated.box, code: <a valid value 10 long> } }) }\`, the same in all four kinds. The value must be 10 long, as long as generated.${atMax}`,
    );
  });

  it("quotes a layout id and a key that are not bare names", () => {
    const quoted = shapes[2];
    if (!quoted) throw new Error("No shape");
    const problems = everyKind(toyBlock(quoted.schema, quoted.start, undefined, "image-behind"));
    expect(adviceFor(problems, 'field "opening-hours.code"')).toContain(
      'add `longest: { "image-behind": (generated) => ({ ...generated, "opening-hours": { ...generated["opening-hours"], code: <a valid value 6 long> } }) }`',
    );
  });

  it("Q: says where the value is generated and where it is added, in one text for all four kinds", () => {
    const q = shapes[3];
    if (!q) throw new Error("No shape");
    expect(adviceFor(everyKind(toyBlock(q.schema, q.start)), 'field "phone"')).toBe(
      `in its fixtures.ts, add \`longest: { only: (generated) => ({ ...generated, phone: <a valid value 6 long> }) }\`, the same in all four kinds. The value must be 6 long, as long as generated in "wide", "japanese" and "mixed", and as the sample with every optional field present has it in "wide-bare", which leaves it out.${atMax}`,
    );
  });
});

describe("advice given as words, worked out over all four kinds", () => {
  it("S: a field that fails in two kinds: set it there, return generated in the others", () => {
    const schema = z.strictObject({
      handle: field(
        z
          .string()
          .min(1)
          .max(12)
          .regex(/^[A-Za-z0-9_]+$/u),
        {
          label: "Handle",
          help: "Your handle.",
        },
      ),
    });
    const start = { handle: "a" };
    const problems = everyKind(toyBlock(schema, start));
    noWrongCode(schema, start, problems);
    expect(adviceFor(problems, 'field "handle"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: set "handle" to a valid value 12 long, as long as generated, in "japanese" and "mixed"; return \`generated\` unchanged in "wide" and "wide-bare", where the sample passes.${tellApart}${atMax}`,
    );
    const following: Hook = (generated, kind) =>
      kind.id === "japanese" || kind.id === "mixed"
        ? { ...(generated as Content), handle: "a".repeat(12) }
        : generated;
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("T: a field that fails in one kind", () => {
    const schema = z.strictObject({
      name: field(
        z
          .string()
          .min(1)
          .max(12)
          .regex(/^[\p{L}\p{M} '.-]+$/u),
        {
          label: "Name",
          help: "A name.",
        },
      ),
    });
    const start = { name: "a" };
    const problems = everyKind(toyBlock(schema, start));
    noWrongCode(schema, start, problems);
    expect(adviceFor(problems, 'field "name"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: set "name" to a valid value 12 long, as long as generated, in "mixed"; return \`generated\` unchanged in "wide", "japanese" and "wide-bare", where the sample passes.${tellApart}${atMax}`,
    );
    const following: Hook = (generated, kind) =>
      kind.id === "mixed" ? { ...(generated as Content), name: "a".repeat(12) } : generated;
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("a field in an optional group, there in three kinds: says the fourth leaves the group out", () => {
    const schema = z.strictObject({
      box: optionalGroup(z.strictObject({ code: digits(/^[0-9]+$/u, 6, "Code") }), "Box", {
        code: "1",
      }),
    });
    const start = { box: { code: "1" } };
    const problems = everyKind(toyBlock(schema, start));
    noWrongCode(schema, start, problems);
    expect(adviceFor(problems, 'field "box.code"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: set "box.code" to a valid value 6 long, as long as generated, in "wide", "japanese" and "mixed"; return \`generated\` unchanged in "wide-bare", where the sample passes ("wide-bare" leaves "box" out).${tellApart}${atMax}`,
    );
    const following: Hook = (generated, kind) => {
      const value = generated as { box: Content };
      return kind.id === "wide-bare"
        ? generated
        : { ...value, box: { ...value.box, code: "1".repeat(6) } };
    };
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("a field one kind leaves out, which a path rule names: add it there", () => {
    const schema = z
      .strictObject({ email: optionalText(40, "email"), phone: optionalText(20, "phone") })
      .refine((value) => value.email !== undefined || value.phone !== undefined, {
        message: "Give a phone or an email.",
        path: ["email"],
      });
    const start = { email: "a" };
    const problems = everyKind(toyBlock(schema, start));
    noWrongCode(schema, start, problems);
    expect(adviceFor(problems, 'field "email"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: add "email" as a valid value 40 long, as long as the sample with every optional field present has it, in "wide-bare", which leaves it out; return \`generated\` unchanged in "wide", "japanese" and "mixed", where the sample passes.${tellApart}${atMax}`,
    );
    const following: Hook = (generated, kind) =>
      kind.id === "wide-bare" ? { ...(generated as Content), email: "1".repeat(40) } : generated;
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("does not name a .max() the length does not reach", () => {
    // The generator's email address is the longest a mailbox can have, shorter than the schema allows.
    const schema = z
      .strictObject({
        email: field(emailAddressSchema, {
          label: "Email",
          help: "The email address.",
          start: "hello@example.com",
        }).exactOptional(),
      })
      .refine((value) => value.email !== undefined, { message: "Add an email.", path: ["email"] });
    const advice = adviceFor(
      everyKind(toyBlock(schema, { email: "hello@example.com" })),
      'field "email"',
    );
    expect(advice).toContain('add "email" as a valid value 196 long,');
    expect(advice).not.toContain("`.max()`");
  });

  it("U: a field two optional groups deep, which one kind leaves out: the refusals lead to a hook that passes", () => {
    const schema = z
      .strictObject({
        title: requiredText(10, "title"),
        a: optionalGroup(
          z.strictObject({
            name: requiredText(7, "name"),
            b: optionalGroup(
              z.strictObject({ note: requiredText(10, "note"), label: requiredText(12, "label") }),
              "B",
              { note: "n", label: "l" },
            ),
          }),
          "A",
          { name: "x", b: { note: "n", label: "l" } },
        ),
      })
      .refine((value) => value.a?.b !== undefined, {
        message: "Add a note.",
        path: ["a", "b", "note"],
      });
    const start = { title: "T", a: { name: "x", b: { note: "n", label: "l" } } };
    const problems = everyKind(toyBlock(schema, start));
    noWrongCode(schema, start, problems);
    expect(adviceFor(problems, 'field "a.b.note"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: in "wide-bare", which leaves "a" out, add "a" with "a.b.note" set to a valid value 10 long and every other required field in it, and in any group inside it that the hook adds, equal to what the sample with every optional field present has (a text as long, an on/off, a number or a choice the same value, a list with as many items); the guard's refusal names any field that is missing or differs; return \`generated\` unchanged in "wide", "japanese" and "mixed", where the sample passes.${tellApart}${atMax}`,
    );
    // A first try with only the named field: the refusal names each required field left out.
    const adding =
      (a: Content): Hook =>
      (generated, kind) =>
        kind.id === "wide-bare" ? { ...(generated as Content), a } : generated;
    const first = toyBlock(schema, start, adding({ b: { note: "1".repeat(10) } }));
    expect(longestSampleDetail(first.block, "only", kindOf("wide-bare")).refused).toEqual([
      'added "a" without its required field "a.name"',
      'added "a.b" without its required field "a.b.label"',
    ]);
    const second = toyBlock(
      schema,
      start,
      adding({ name: "1".repeat(7), b: { note: "1".repeat(10), label: "1".repeat(12) } }),
    );
    expect(everyKind(second)).toEqual([]);
  });

  it("V: an optional group one kind leaves out, with a required choice and number: the refusals give their values", () => {
    const schema = z
      .strictObject({
        title: requiredText(10, "title"),
        extra: optionalGroup(
          z.strictObject({
            note: requiredText(10, "note"),
            size: choice(
              [
                ["small", "Small"],
                ["large", "Large"],
              ],
              { label: "Size", help: "How big." },
            ),
            count: field(z.int().min(1).max(8), { label: "Count", help: "How many." }),
          }),
          "Extra",
          { note: "n", size: "small", count: 1 },
        ),
      })
      .refine((value) => value.extra !== undefined, {
        message: "Add a note.",
        path: ["extra", "note"],
      });
    const start = { title: "T", extra: { note: "n", size: "small", count: 1 } };
    const problems = everyKind(toyBlock(schema, start));
    noWrongCode(schema, start, problems);
    expect(adviceFor(problems, 'field "extra.note"')).toContain(
      'in "wide-bare", which leaves "extra" out, add "extra" with "extra.note" set to a valid value 10 long and every other required field in it',
    );
    const adding =
      (extra: Content): Hook =>
      (generated, kind) =>
        kind.id === "wide-bare" ? { ...(generated as Content), extra } : generated;
    const guess = toyBlock(
      schema,
      start,
      adding({ note: "1".repeat(10), size: "small", count: 1 }),
    );
    expect(longestSampleDetail(guess.block, "only", kindOf("wide-bare")).refused).toEqual([
      'changed "extra.size" under a failing rule: an on/off, a number or a choice keeps the value the generator gives it with every optional field present ("large") unless the rule names it with `path`',
      'changed "extra.count" under a failing rule: an on/off, a number or a choice keeps the value the generator gives it with every optional field present (8) unless the rule names it with `path`',
    ]);
    expect(
      everyKind(toyBlock(schema, start, adding({ note: "1".repeat(10), size: "large", count: 8 }))),
    ).toEqual([]);
  });

  it("a list item's field in an optional group: in words, saying which kind leaves the group out", () => {
    const schema = z.strictObject({
      title: requiredText(10, "title"),
      box: optionalGroup(
        z.strictObject({
          hours: field(
            z
              .array(
                field(z.strictObject({ closes: digits(/^[0-9:]+$/u, 5, "Closes") }), {
                  label: "Day",
                  help: "A day.",
                  start: { closes: "17:00" },
                }),
              )
              .max(2),
            { label: "Hours", help: "When you are open." },
          ),
        }),
        "Box",
        { hours: [] },
      ),
    });
    const start = { title: "T", box: { hours: [] } };
    const problems = everyKind(toyBlock(schema, start));
    noWrongCode(schema, start, problems);
    expect(adviceFor(problems, 'field "box.hours.1.closes"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: set "box.hours.1.closes" to a valid value 5 long, as long as generated, in "wide", "japanese" and "mixed"; return \`generated\` unchanged in "wide-bare", where the sample passes ("wide-bare" leaves "box" out).${tellApart}${atMax}`,
    );
    const following: Hook = (generated, kind) => {
      const value = generated as { box: { hours: Content[] } };
      return kind.id === "wide-bare"
        ? generated
        : {
            ...value,
            box: {
              ...value.box,
              hours: value.box.hours.map((day) => ({ ...day, closes: "12:00" })),
            },
          };
    };
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("a rule on the whole content: the fields under it, and the kinds where it passes", () => {
    const schema = z
      .strictObject({
        from: field(z.string().min(1).max(5), { label: "From", help: "The first." }),
        to: field(z.string().min(1).max(5), { label: "To", help: "The second." }),
      })
      .refine((value) => value.from < value.to, { message: "From must come before To." });
    const problems = everyKind(toyBlock(schema, { from: "A", to: "B" }));
    expect(problems[0]).toMatch(
      /: the content does not pass its schema: From must come before To\. /u,
    );
    expect(adviceFor(problems, "the content")).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that changes the fields under the rule until it passes in "wide", "mixed" and "wide-bare": no text shorter and no list with fewer items than generated, an on/off, a number or a choice there keeps its generated value unless the rule names it with \`path\`, and a field it adds is held to the sample with every optional field present; return \`generated\` unchanged in "japanese", where the sample passes.${tellApart}`,
    );
  });

  it("a rule across two numbers says a number under it keeps its value unless the rule names it", () => {
    const count = (label: string) => field(z.int().min(1).max(8), { label, help: `The ${label}.` });
    const schema = z
      .strictObject({ fewest: count("fewest"), most: count("most") })
      .refine((value) => value.fewest < value.most, { message: "Fewest must be below most." });
    expect(adviceFor(everyKind(toyBlock(schema, { fewest: 1, most: 2 })), "the content")).toContain(
      "an on/off, a number or a choice there keeps its generated value unless the rule names it with `path`,",
    );
  });

  it("a number a path rule names: one value, which the hook may change, and no other", () => {
    const count = (label: string) => field(z.int().min(1).max(8), { label, help: `The ${label}.` });
    const schema = z
      .strictObject({ fewest: count("fewest"), most: count("most") })
      .refine((value) => value.fewest < value.most, {
        message: "Fewest must be below most.",
        path: ["most"],
      });
    expect(adviceFor(everyKind(toyBlock(schema, { fewest: 1, most: 2 })), 'field "most"')).toBe(
      'in its fixtures.ts, add a `longest.only` hook for "most", one value: the rule names it with `path`, so the hook may change that value, and no other, in "wide", "japanese", "mixed" and "wide-bare".',
    );
  });

  it("does not blame the hook for a field it left out as generated: the sample is invalid, and says so", () => {
    const schema = z
      .strictObject({ email: optionalText(40, "email") })
      .refine((value) => value.email !== undefined, { message: "Add an email.", path: ["email"] });
    const toy = toyBlock(schema, { email: "a" }, (generated) => generated);
    expect(problemsIn(toy, "wide-bare")).toEqual([
      'Block "toy", layout "only", longest-words sample "wide-bare": field "email" does not pass its schema after the block\'s own adjustment: Add an email. Fix `longest.only` in the block\'s fixtures.ts: it is called for each of the four kinds.',
    ]);
  });
});

describe("a choice a path rule names (M2-T13 review, round 3)", () => {
  // B1: how a booking is taken; showing it on the page works for some providers only.
  const booking = z
    .strictObject({
      kind: choice(
        [
          ["link", "A link"],
          ["embed", "Shown on the page"],
        ],
        { label: "How", help: "How people book." },
      ),
      address: field(webAddressSchema, { label: "Address", help: "Where people book." }),
    })
    .refine(
      (value) => value.kind !== "embed" || value.address.startsWith("https://calendly.com/"),
      {
        message: "Only some providers can be shown on the page.",
        path: ["kind"],
      },
    );
  const bookingStart = { kind: "link", address: "https://example.com" };

  it("B1: the words say the hook may change it, and its other option, with a shorter name, is taken", () => {
    const problems = everyKind(toyBlock(booking, bookingStart));
    expect(adviceFor(problems, 'field "kind"')).toBe(
      'in its fixtures.ts, add a `longest.only` hook for "kind", one value: the rule names it with `path`, so the hook may change that value, and no other, in "wide", "japanese", "mixed" and "wide-bare".',
    );
    const following: Hook = (generated) => ({ ...(generated as Content), kind: "link" });
    expect(everyKind(toyBlock(booking, bookingStart, following))).toEqual([]);
  });

  it("B1: a value that is not one of its options is refused by its schema", () => {
    const toy = toyBlock(booking, bookingStart, (generated) => ({
      ...(generated as Content),
      kind: "popup",
    }));
    expect(longestSampleDetail(toy.block, "only", kindOf("wide")).refused).toEqual([]);
    expect(problemsIn(toy, "wide")).toEqual([
      expect.stringMatching(
        /^Block "toy", layout "only", longest-words sample "wide": field "kind" does not pass its schema after the block's own adjustment: .+ Fix `longest\.only` in the block's fixtures\.ts: it is called for each of the four kinds\.$/u,
      ),
    ]);
  });

  // H5: an optional choice the rule names, which "wide-bare" leaves out.
  const sized = z
    .strictObject({
      title: requiredText(5, "title"),
      size: field(
        choice(
          [
            ["s", "Small"],
            ["medium", "Medium"],
            ["large", "Large"],
          ],
          { label: "Size", help: "How big." },
        ),
        { label: "Size", help: "How big.", start: "s" },
      ).exactOptional(),
      note: optionalText(6, "note"),
    })
    .refine((value) => value.size !== undefined || value.note !== undefined, {
      message: "Give a size or a note.",
      path: ["size"],
    });
  const sizedStart = { title: "t", size: "s" };
  const addingSize =
    (size: string): Hook =>
    (generated, kind) =>
      kind.id === "wide-bare" ? { ...(generated as Content), size } : generated;

  it("H5: where a kind leaves it out, the hook may add any of its options", () => {
    for (const size of ["s", "medium", "large"]) {
      expect(everyKind(toyBlock(sized, sizedStart, addingSize(size))), size).toEqual([]);
    }
  });

  it("H5: a value that is not one of its options is refused by its schema", () => {
    const problems = problemsIn(toyBlock(sized, sizedStart, addingSize("tiny")), "wide-bare");
    expect(problems).toEqual([
      expect.stringMatching(
        /^Block "toy", layout "only", longest-words sample "wide-bare": field "size" does not pass its schema after the block's own adjustment: /u,
      ),
    ]);
  });
});

describe("advice the earlier rounds got wrong, held by a test each (M2-T13 review, round 3)", () => {
  it("H10: a field failing in three kinds inside a group the fourth leaves out gets words, not code", () => {
    const schema = z
      .strictObject({
        title: requiredText(5, "title"),
        extra: optionalGroup(
          z.strictObject({
            note: digits(/^[0-9]+$/u, 10, "Note"),
            label: requiredText(12, "label"),
          }),
          "Extra",
          { note: "1", label: "l" },
        ),
      })
      .refine((value) => value.extra !== undefined, {
        message: "Add a note.",
        path: ["extra", "note"],
      });
    const start = { title: "t", extra: { note: "1", label: "l" } };
    const problems = everyKind(toyBlock(schema, start));
    noWrongCode(schema, start, problems);
    expect(adviceFor(problems, 'field "extra.note"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: set "extra.note" to a valid value 10 long, as long as generated, in "wide", "japanese" and "mixed"; in "wide-bare", which leaves "extra" out, add "extra" with "extra.note" set to a valid value 10 long and every other required field in it, and in any group inside it that the hook adds, equal to what the sample with every optional field present has (a text as long, an on/off, a number or a choice the same value, a list with as many items); the guard's refusal names any field that is missing or differs.${tellApart}${atMax}`,
    );
    const following: Hook = (generated, kind) => {
      const value = generated as { extra: Content };
      return kind.id === "wide-bare"
        ? { ...value, extra: { note: "1".repeat(10), label: "1".repeat(12) } }
        : { ...value, extra: { ...value.extra, note: "1".repeat(10) } };
    };
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("a list item's field failing in all four kinds gets words, not code", () => {
    const schema = z.strictObject({
      hours: field(
        z
          .array(
            field(z.strictObject({ closes: digits(/^[0-9:]+$/u, 5, "Closes") }), {
              label: "Day",
              help: "A day.",
              start: { closes: "17:00" },
            }),
          )
          .max(2),
        { label: "Hours", help: "When you are open." },
      ),
    });
    const start = { hours: [] };
    const problems = everyKind(toyBlock(schema, start));
    noWrongCode(schema, start, problems);
    expect(problems.some((problem) => problem.includes("add `longest: {"))).toBe(false);
    expect(adviceFor(problems, 'field "hours.0.closes"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: set "hours.0.closes" to a valid value 5 long, as long as generated, in "wide", "japanese", "mixed" and "wide-bare".${atMax}`,
    );
  });

  it("J5: a group a path rule names, which one kind leaves out: add it with every other required field", () => {
    const schema = z
      .strictObject({
        title: requiredText(5, "title"),
        address: optionalGroup(
          z.strictObject({ street: requiredText(20, "street"), town: requiredText(10, "town") }),
          "Address",
          { street: "s", town: "t" },
        ),
        phone: optionalText(10, "phone"),
      })
      .refine((value) => value.address !== undefined || value.phone !== undefined, {
        message: "Give an address or a phone.",
        path: ["address"],
      });
    const start = { title: "t", address: { street: "s", town: "t" } };
    const advice = adviceFor(everyKind(toyBlock(schema, start)), 'field "address"');
    expect(advice).toContain(
      "out, add it with every other required field in it, and in any group inside it that the hook adds, equal to what the sample with every optional field present has",
    );
    const following: Hook = (generated, kind) =>
      kind.id === "wide-bare"
        ? { ...(generated as Content), address: { street: "1".repeat(20), town: "1".repeat(10) } }
        : generated;
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("N2: two fields that fail in different kinds: each field's advice names its own kinds", () => {
    const schema = z.strictObject({
      name: digits(/^[\p{L}\p{M} '.-]+$/u, 12, "Name"),
      postcode: digits(/^[A-Z]{1,2}[0-9]{1,2} ?[0-9][A-Z]{2}$/u, 8, "Postcode"),
    });
    const start = { name: "a", postcode: "LS1 1AA" };
    const problems = everyKind(toyBlock(schema, start));
    expect(adviceFor(problems, 'field "name"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: set "name" to a valid value 12 long, as long as generated, in "mixed"; return \`generated\` unchanged in "wide", "japanese" and "wide-bare", where the sample passes.${tellApart}${atMax}`,
    );
    expect(adviceFor(problems, 'field "postcode"')).toBe(
      `in its fixtures.ts, add \`longest: { only: (generated) => ({ ...generated, postcode: <a valid value 8 long> }) }\`, the same in all four kinds. The value must be 8 long, as long as generated.${atMax}`,
    );
    const following: Hook = (generated, kind) => ({
      ...(generated as Content),
      postcode: "LS12 3AB",
      ...(kind.id === "mixed" ? { name: "a".repeat(12) } : {}),
    });
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });
});

describe("the refusals an author meets adding a group (M2-T13 review)", () => {
  // A group a path rule needs, holding a required text, a choice and a list.
  const schema = z
    .strictObject({
      extra: optionalGroup(
        z.strictObject({
          note: requiredText(10, "note"),
          label: requiredText(6, "label"),
          size: choice(
            [
              ["small", "Small"],
              ["large", "Large"],
            ],
            { label: "Size", help: "How big." },
          ),
          tags: field(
            z
              .array(
                field(z.string().min(1).max(4), { label: "Tag", help: "A tag.", start: "Tag" }),
              )
              .max(3),
            { label: "Tags", help: "Some tags." },
          ),
        }),
        "Extra",
        { note: "n", label: "l", size: "small", tags: [] },
      ),
    })
    .refine((value) => value.extra !== undefined, {
      message: "Add a note.",
      path: ["extra", "note"],
    });
  const start = { extra: { note: "n", label: "l", size: "small", tags: [] } };
  const refusedFor = (extra: Content) =>
    longestSampleDetail(
      toyBlock(schema, start, (generated, kind) =>
        kind.id === "wide-bare" ? { ...(generated as Content), extra } : generated,
      ).block,
      "only",
      kindOf("wide-bare"),
    ).refused;
  const full = {
    note: "1".repeat(10),
    label: "1".repeat(6),
    size: "large",
    tags: ["1111", "1111", "1111"],
  };

  it("names each, with what is required: a missing field, a shorter text, a changed choice, a shorter list", () => {
    const { label: _left, ...withoutLabel } = full;
    expect(refusedFor(withoutLabel)).toEqual([
      'added "extra" without its required field "extra.label"',
    ]);
    expect(refusedFor({ ...full, label: "1" })).toEqual([
      expect.stringMatching(
        /^made "extra\.label" shorter than .*: 1 long, there 6, the field's `\.max\(\)`$/u,
      ),
    ]);
    expect(refusedFor({ ...full, size: "small" })).toEqual([
      expect.stringContaining('changed "extra.size" under a failing rule: ') as unknown,
    ]);
    expect(refusedFor({ ...full, size: "small" })[0]).toContain('("large")');
    expect(refusedFor({ ...full, tags: ["1111"] })).toEqual([
      expect.stringMatching(
        /^left fewer items in "extra\.tags" .*: 1, there 3, each as long as there$/u,
      ),
    ]);
    expect(refusedFor(full)).toEqual([]);
  });
});

describe("the message for a value refused as shorter than generated", () => {
  // A postcode whose pattern matches eight characters at most, in a field of ten.
  const postcode = (max: number) =>
    z.strictObject({ postcode: digits(/^[A-Z]{1,2}[0-9]{1,2} [0-9][A-Z]{2}$/u, max, "Postcode") });
  const hook: Hook = (generated) => ({ ...(generated as Content), postcode: "LS12 3AB" });

  it("gives both lengths, says the generated one is the field's .max(), and says to lower the .max()", () => {
    expect(problemsIn(toyBlock(postcode(10), { postcode: "LS1 1AA" }, hook), "wide")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide": the block's \`longest.only\` made "postcode" shorter than generated: 8 long, generated 10, the field's \`.max()\`. ${hookRule} ${lowerMaxTip}`,
    ]);
  });

  it("takes the same hook once the .max() is the longest valid length", () => {
    expect(everyKind(toyBlock(postcode(8), { postcode: "LS1 1AA" }, hook))).toEqual([]);
  });

  it("says a required field removed where it fails was removed, not made shorter", () => {
    const toy = toyBlock(postcode(8), { postcode: "LS1 1AA" }, (generated) => {
      const { postcode: _left, ...rest } = generated as Content;
      return rest;
    });
    expect(longestSampleDetail(toy.block, "only", kindOf("wide")).refused).toEqual([
      'removed "postcode", which fails its own schema or a rule: replace it with a valid value instead',
    ]);
  });
});

describe("a longest hook that throws (M2-T13)", () => {
  // A hook that reads inside an optional group without checking it is there: in
  // "wide-bare" the group is left out, so it throws for that kind only.
  const schema = z.strictObject({
    title: field(z.string().min(1).max(10), { label: "Title", help: "The title." }),
    extra: field(z.strictObject({ code: digits(/^[0-9]+$/u, 6, "Code") }), {
      label: "Extra",
      help: "More.",
      start: { code: "1" },
    }).exactOptional(),
  });
  const careless: Hook = (generated) => {
    const value = generated as { extra: { code: string } };
    return { ...value, extra: { ...value.extra, code: "1".repeat(value.extra.code.length) } };
  };
  const toy = toyBlock(schema, { title: "T", extra: { code: "1" } }, careless);

  it("names the block, the layout and the kind, says what it threw, and uses the generated sample", () => {
    const [problem, ...more] = problemsIn(toy, "wide-bare");
    expect(more).toEqual([]);
    expect(problem).toMatch(
      /^Block "toy", layout "only", longest-words sample "wide-bare": the block's `longest\.only` threw instead of returning a sample \(TypeError: .+\)\. It threw for "wide-bare" alone, which leaves every optional field out: check that an optional field is there before reading inside it\. The generated sample is used instead\.$/u,
    );
    const detail = longestSampleDetail(toy.block, "only", kindOf("wide-bare"));
    expect(detail.sample).toEqual(longestWordsSample(schema, "wide", { optionalFields: false }));
    // The kinds it does not throw for are adjusted and pass.
    for (const kind of ["wide", "japanese", "mixed"])
      expect(problemsIn(toy, kind), kind).toEqual([]);
  });

  it("does not point at optional fields when the hook throws in every kind", () => {
    const writing: Hook = (generated, kind) => {
      kind.optionalFields = false;
      return generated;
    };
    const problems = problemsIn(
      toyBlock(schema, { title: "T", extra: { code: "1" } }, writing),
      "wide-bare",
    );
    expect(problems).toEqual([
      expect.stringMatching(
        /threw instead of returning a sample \(TypeError: .+\)\. It is called for each of the four kinds\. The generated sample is used instead\.$/u,
      ),
    ]);
  });

  it("leaves the block's other samples, and every other block's, listed as before", () => {
    const header = { definition: headerDefinition, fixtures: headerFixtures };
    const listed = [toy.block, header].map((block) => blockSamples(block));
    expect(listed[0]?.map((sample) => sample.id)).toEqual([
      "starting",
      "full",
      "longest-wide",
      "longest-japanese",
      "longest-mixed",
      "longest-wide-bare",
    ]);
    expect(listed[0]?.find((sample) => sample.id === "longest-wide")?.props).toMatchObject({
      extra: { code: "111111" },
    });
    expect(listed[1]).toEqual(blockSamples(header));
  });
});
