// What `checkBlock` tells a block's author about the longest-words samples: the
// full path of a field the generator cannot fill, advice worked out over all four
// kinds (code only where one unconditional hook is right in all of them, words
// otherwise), why a refused value is refused, and a hook that throws.

import {
  choice,
  createRegistry,
  emailAddressSchema,
  field,
  imageSchema,
  linkSchema,
  webAddressSchema,
} from "@builder/site-model";
import { describe, expect, it, vi } from "vitest";
import * as z from "zod";

import { fontChoices } from "../brand/fonts";
import { headerDefinition } from "../blocks/header/definition";
import { headerFixtures } from "../blocks/header/fixtures";
import { defineBlock } from "../contract/define-block";
import { hookRule, longestSampleProblems, lowerMaxTip } from "./longest-check";
import { longestText, longestWordsKinds, longestWordsSample } from "./longest-words";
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
      `in its fixtures.ts, add a \`longest.only\` hook that: set "handle" to a valid value 12 long, as long as generated, in "japanese" and "mixed"; leave "handle" as generated in "wide" and "wide-bare", where it passes.${tellApart}${atMax}`,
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
      `in its fixtures.ts, add a \`longest.only\` hook that: set "name" to a valid value 12 long, as long as generated, in "mixed"; leave "name" as generated in "wide", "japanese" and "wide-bare", where it passes.${tellApart}${atMax}`,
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
      `in its fixtures.ts, add a \`longest.only\` hook that: set "box.code" to a valid value 6 long, as long as generated, in "wide", "japanese" and "mixed"; leave "box.code" as generated in "wide-bare", where it passes ("wide-bare" leaves "box" out).${tellApart}${atMax}`,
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
      `in its fixtures.ts, add a \`longest.only\` hook that: add "email" as a valid value 40 long, as long as the sample with every optional field present has it, in "wide-bare", which leaves it out; leave "email" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}${atMax}`,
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
      `in its fixtures.ts, add a \`longest.only\` hook that: in "wide-bare", which leaves "a" out, add "a" with "a.b.note" set to a valid value 10 long and every other required field in it, and in any group inside it that the hook adds, equal to what the sample with every optional field present has (a text as long, an on/off, a number or a choice the same value, a list with as many items); the guard's refusal names any field that is missing or differs; leave "a.b.note" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}${atMax}`,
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
      `in its fixtures.ts, add a \`longest.only\` hook that: set "box.hours.1.closes" to a valid value 5 long, as long as generated, in "wide", "japanese" and "mixed"; leave "box.hours.1.closes" as generated in "wide-bare", where it passes ("wide-bare" leaves "box" out).${tellApart}${atMax}`,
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
      `in its fixtures.ts, add a \`longest.only\` hook that changes the fields under the rule until it passes in "wide", "mixed" and "wide-bare": no text shorter and no list with fewer items than generated, an on/off, a number or a choice there keeps its generated value unless the rule names it with \`path\`, and a field it adds is held to the sample with every optional field present; leave the content as generated in "japanese", where it passes.${tellApart}`,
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

  /** What the advice says of a number with a maximum that fails, after "needs the block's help: " or a hook's "adjustment: …". */
  /** How the number words name the hook: one to add, or the layout's own. */
  const toAdd = "A `longest.only` hook, added in its fixtures.ts,";
  const ownHook = "`longest.only`, in the block's fixtures.ts,";
  const numberAdvice = (
    name: string,
    kinds: string,
    high: number,
    low: number,
    hookIn = toAdd,
  ): string =>
    `"${name}", a number, fails, as generated, in ${kinds}. If "${name}" fails at first, the generator tries its whole values from ${high} down to ${low} in turn, the other fields as they are then, and keeps the first with which it no longer fails there, or ${low} if it fails with each; if it passes at first, it is not tried; either way, a number the generator tries later can make it fail. ${hookIn} may set "${name}" there to any value that passes. If another field fails in those kinds too, the two may depend on each other, and the hook may need to change that one, this one, or both together. If nothing the hook may change makes the sample pass, change the rule or the field's limits.`;
  const allFour = '"wide", "japanese", "mixed" and "wide-bare"';
  const count = (label: string) => field(z.int().min(1).max(8), { label, help: `The ${label}.` });
  // (a) No value of "most" passes, and nothing else fails.
  const pair = z
    .strictObject({ fewest: count("fewest"), most: count("most") })
    .refine((value) => value.fewest < value.most, {
      message: "Fewest must be below most.",
      path: ["most"],
    });
  const pairStart = { fewest: 1, most: 2 };

  it("a number a path rule names, which fails at every value the search tries: the search, and what is left (M2-T18 round 3)", () => {
    expect(problemsIn(toyBlock(pair, pairStart), "wide")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide": field "most" does not pass its schema: Fewest must be below most. ${needsHelp}${numberAdvice("most", allFour, 8, 1)}`,
    ]);
  });

  it("the same, with a hook on the layout that sets the number to its values in turn (M2-T18 round 3)", () => {
    for (const most of [1, 2, 7, 8]) {
      const setting: Hook = (generated) => ({ ...(generated as Content), most });
      expect(problemsIn(toyBlock(pair, pairStart, setting), "wide"), String(most)).toEqual([
        `Block "toy", layout "only", longest-words sample "wide": field "most" does not pass its schema after the block's own adjustment: Fewest must be below most. ${numberAdvice("most", allFour, 8, 1, ownHook)}`,
      ]);
    }
  });

  it("a number that only a value below the search passes: the hook sets it, and the sample passes (M2-T18 round 3)", () => {
    // Its minimum is more than a thousand below its maximum: the search stops at -992.
    const schema = z.strictObject({
      count: field(
        z
          .int()
          .min(-5000)
          .max(8)
          .refine((value) => value === -2000, { message: "Only -2000." }),
        { label: "Count", help: "How many." },
      ),
    });
    const start = { count: -2000 };
    expect(adviceFor(everyKind(toyBlock(schema, start)), 'field "count"')).toBe(
      numberAdvice("count", allFour, 8, -992),
    );
    const following: Hook = (generated) => ({ ...(generated as Content), count: -2000 });
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("a number that fails because another field fails: the hook fixes that one, and the sample passes (M2-T18 round 3)", () => {
    const schema = z
      .strictObject({
        opens: digits(/^\d\d:\d\d$/u, 5, "Opens"),
        hours: field(z.int().min(1).max(12), { label: "Hours", help: "The hours." }),
      })
      .refine((value) => Number.parseInt(value.opens, 10) + value.hours <= 24, {
        message: "Close by midnight.",
        path: ["hours"],
      });
    const start = { opens: "09:00", hours: 8 };
    expect(adviceFor(everyKind(toyBlock(schema, start)), 'field "hours"')).toBe(
      numberAdvice("hours", allFour, 12, 1),
    );
    const following: Hook = (generated) => ({ ...(generated as Content), opens: "09:00" });
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  // A number that passes at first and fails once "a" is fitted below 3, so the
  // search never tries it; "wide-bare" leaves it out.
  const below3 = (shape: z.ZodRawShape) =>
    z
      .strictObject({ a: count("a"), ...shape })
      .refine((value: { a: number }) => value.a < 3, { message: "A below 3.", path: ["a"] });
  const optionalCount = (label: string) =>
    field(z.int().min(1).max(8), { label, help: `The ${label}.`, start: 1 }).exactOptional();

  it("a number that fails in three kinds and is left out in the fourth (M2-T18 round 3)", () => {
    const schema = below3({ c: optionalCount("c") }).refine(
      (value: { a: number; c?: number }) =>
        value.c === undefined ? value.a !== 2 : value.c > 100 || value.a > 5,
      { message: "C over 100, or a over 5.", path: ["c"] },
    );
    expect(adviceFor(everyKind(toyBlock(schema, { a: 1 })), 'field "c"')).toBe(
      `"c", a number, fails, as generated, in "wide", "japanese" and "mixed", and is left out, as generated, in "wide-bare", where a rule fails without it. If "c" fails at first, the generator tries its whole values from 8 down to 1 in turn, putting it in where the sample leaves it out, the other fields as they are then, and keeps the first with which it no longer fails there, or 1 if it fails with each; if it passes at first, it is not tried; either way, a number the generator tries later can make it fail. ${toAdd} may set "c" there to any value that passes, adding it where it is left out. If another field fails in those kinds too, the two may depend on each other, and the hook may need to change that one, this one, or both together. If nothing the hook may change makes the sample pass, change the rule or the field's limits.${tellApart}`,
    );
  });

  it("a number left out in one kind only: the hook adds it, and the sample passes (M2-T18 round 3)", () => {
    const schema = below3({ c: optionalCount("c") }).refine(
      (value: { a: number; c?: number }) => (value.c === undefined ? value.a !== 2 : true),
      { message: "C, or a not 2.", path: ["c"] },
    );
    expect(adviceFor(everyKind(toyBlock(schema, { a: 1 })), 'field "c"')).toBe(
      `"c", a number, is left out, as generated, in "wide-bare", where a rule fails without it. If "c" fails at first, the generator tries its whole values from 8 down to 1 in turn, putting it in where the sample leaves it out, the other fields as they are then, and keeps the first with which it no longer fails there, or 1 if it fails with each; if it passes at first, it is not tried; either way, a number the generator tries later can make it fail. ${toAdd} may set "c" there to any value that passes, adding it where it is left out. If another field fails in those kinds too, the two may depend on each other, and the hook may need to change that one, this one, or both together. If nothing the hook may change makes the sample pass, change the rule or the field's limits. Leave "c" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}`,
    );
    const following: Hook = (generated, kind) =>
      kind.id === "wide-bare" ? { ...(generated as Content), c: 1 } : generated;
    expect(everyKind(toyBlock(schema, { a: 1 }, following))).toEqual([]);
  });

  it("a number in a group one kind leaves out: the group is named (M2-T18 round 3)", () => {
    const schema = below3({
      g: optionalGroup(z.strictObject({ c: count("c") }), "G", { c: 1 }),
    }).refine(
      (value: { a: number; g?: { c: number } }) =>
        value.g === undefined ? value.a !== 2 : value.g.c > 100 || value.a > 5,
      { message: "C over 100, or a over 5.", path: ["g", "c"] },
    );
    expect(adviceFor(everyKind(toyBlock(schema, { a: 1 })), 'field "g.c"')).toBe(
      `"g.c", a number, fails, as generated, in "wide", "japanese" and "mixed", and is left out, as generated, in "wide-bare", which leaves "g" out, where a rule fails without it. If "g.c" fails at first in a sample that has "g", the generator tries its whole values from 8 down to 1 in turn, the other fields as they are then, and keeps the first with which it no longer fails there, or 1 if it fails with each; if it passes at first, it is not tried; either way, a number the generator tries later can make it fail. ${toAdd} may set "g.c" there to any value that passes, adding it where it is left out, and "g" with it where it is left out. If another field fails in those kinds too, the two may depend on each other, and the hook may need to change that one, this one, or both together. If nothing the hook may change makes the sample pass, change the rule or the field's limits. A group the hook adds has every other required field in it, and in any group inside it that the hook adds, equal to what the sample with every optional field present has (a text as long, an on/off, a number or a choice the same value, a list with as many items); the guard's refusal names any field that is missing or differs.${tellApart}`,
    );
  });

  it("a number whose own schema refuses every whole value, beside a text whose rule reads it: the hook sets the number alone (M2-T18 round 4)", () => {
    const schema = z
      .strictObject({
        t: field(z.string().min(1).max(5), { label: "T", help: "The t." }),
        n: field(
          z
            .number()
            .min(1)
            .max(8)
            .refine((value) => !Number.isInteger(value), { message: "Half steps only." }),
          { label: "N", help: "The n." },
        ),
      })
      .refine((value) => value.t.length <= value.n, {
        message: "T no longer than n.",
        path: ["t"],
      });
    const start = { t: "a", n: 1.5 };
    expect(adviceFor(everyKind(toyBlock(schema, start)), 'field "n"')).toBe(
      numberAdvice("n", allFour, 8, 1),
    );
    const following: Hook = (generated) => ({ ...(generated as Content), n: 7.5 });
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("two numbers that pass only together: the hook sets both (M2-T18 round 4)", () => {
    const both = (value: { a: number; b: number }) => value.a === 2 && value.b === 2;
    const schema = z
      .strictObject({ a: count("a"), b: count("b") })
      .refine(both, { message: "Both two (a).", path: ["a"] })
      .refine(both, { message: "Both two (b).", path: ["b"] });
    const start = { a: 2, b: 2 };
    const problems = everyKind(toyBlock(schema, start));
    expect(adviceFor(problems, 'field "a"')).toBe(numberAdvice("a", allFour, 8, 1));
    expect(adviceFor(problems, 'field "b"')).toBe(numberAdvice("b", allFour, 8, 1));
    const following: Hook = (generated) => ({ ...(generated as Content), a: 2, b: 2 });
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  /** A rule on "n" that passes for a Latin title, or for a value `passes` takes. */
  const latinOr = (n: z.ZodType, passes: (value: number) => boolean) =>
    z
      .strictObject({
        title: requiredText(5, "title"),
        n: field(n, { label: "N", help: "The n." }),
      })
      .refine((value) => /^[A-Za-z]+$/u.test(value.title) || passes(value.n as number), {
        message: "Latin titles, or another n.",
        path: ["n"],
      });

  it("a number whose minimum is its maximum: the search is that one value (M2-T18 round 4)", () => {
    const schema = latinOr(z.int().min(5).max(5), (value) => value !== 5);
    const problems = everyKind(toyBlock(schema, { title: "Hi", n: 5 }));
    expect(adviceFor(problems, 'field "n"')).toBe(
      `${numberAdvice("n", '"japanese" and "mixed"', 5, 5)} Leave "n" as generated in "wide" and "wide-bare", where it passes.${tellApart}`,
    );
  });

  it("a number whose range holds no whole value: the one-value words, and no range (M2-T18 round 4)", () => {
    const schema = latinOr(z.number().min(0.2).max(0.8), (value) => value < 0.5);
    const start = { title: "Hi", n: 0.3 };
    expect(adviceFor(everyKind(toyBlock(schema, start)), 'field "n"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: set "n", one value, to a valid value in "japanese" and "mixed" (it fails its own schema or a rule that names it with \`path\`, so the hook may change it); leave "n" as generated in "wide" and "wide-bare", where it passes.${tellApart}`,
    );
    const following: Hook = (generated, kind) =>
      kind.id === "japanese" || kind.id === "mixed"
        ? { ...(generated as Content), n: 0.3 }
        : generated;
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("a number in a group one kind leaves out, and in it alone: the group-only words (M2-T18 round 4)", () => {
    const schema = below3({
      g: optionalGroup(z.strictObject({ c: count("c") }), "G", { c: 1 }),
    }).refine(
      (value: { a: number; g?: { c: number } }) => (value.g === undefined ? value.a !== 2 : true),
      { message: "G, or a not 2.", path: ["g", "c"] },
    );
    expect(adviceFor(everyKind(toyBlock(schema, { a: 1 })), 'field "g.c"')).toBe(
      `"g.c", a number, is left out, as generated, in "wide-bare", which leaves "g" out, where a rule fails without it. If "g.c" fails at first in a sample that has "g", the generator tries its whole values from 8 down to 1 in turn, the other fields as they are then, and keeps the first with which it no longer fails there, or 1 if it fails with each; if it passes at first, it is not tried; either way, a number the generator tries later can make it fail. ${toAdd} may set "g.c" there to any value that passes, adding it where it is left out, and "g" with it where it is left out. If another field fails in those kinds too, the two may depend on each other, and the hook may need to change that one, this one, or both together. If nothing the hook may change makes the sample pass, change the rule or the field's limits. Leave "g.c" as generated in "wide", "japanese" and "mixed", where it passes. A group the hook adds has every other required field in it, and in any group inside it that the hook adds, equal to what the sample with every optional field present has (a text as long, an on/off, a number or a choice the same value, a list with as many items); the guard's refusal names any field that is missing or differs.${tellApart}`,
    );
    const following: Hook = (generated, kind) =>
      kind.id === "wide-bare" ? { ...(generated as Content), g: { c: 1 } } : generated;
    expect(everyKind(toyBlock(schema, { a: 1 }, following))).toEqual([]);
  });

  it("a number in a group, inside a group that is there, which one kind leaves out: the inner group is named by its full path (M2-T18 round 4)", () => {
    const schema = below3({
      o: field(
        z.strictObject({
          title: requiredText(4, "title"),
          g: optionalGroup(z.strictObject({ c: count("c") }), "G", { c: 1 }),
        }),
        { label: "O", help: "The o." },
      ),
    }).refine(
      (value: { a: number; o?: { g?: { c: number } } }) =>
        value.o?.g === undefined ? value.a !== 2 : true,
      { message: "G, or a not 2.", path: ["o", "g", "c"] },
    );
    expect(
      adviceFor(everyKind(toyBlock(schema, { a: 1, o: { title: "t" } })), 'field "o.g.c"'),
    ).toBe(
      `"o.g.c", a number, is left out, as generated, in "wide-bare", which leaves "o.g" out, where a rule fails without it. If "o.g.c" fails at first in a sample that has "o.g", the generator tries its whole values from 8 down to 1 in turn, the other fields as they are then, and keeps the first with which it no longer fails there, or 1 if it fails with each; if it passes at first, it is not tried; either way, a number the generator tries later can make it fail. ${toAdd} may set "o.g.c" there to any value that passes, adding it where it is left out, and "o.g" with it where it is left out. If another field fails in those kinds too, the two may depend on each other, and the hook may need to change that one, this one, or both together. If nothing the hook may change makes the sample pass, change the rule or the field's limits. Leave "o.g.c" as generated in "wide", "japanese" and "mixed", where it passes. A group the hook adds has every other required field in it, and in any group inside it that the hook adds, equal to what the sample with every optional field present has (a text as long, an on/off, a number or a choice the same value, a list with as many items); the guard's refusal names any field that is missing or differs.${tellApart}`,
    );
  });

  it("a number that fails in some kinds only: those kinds are named, and the others left as generated (M2-T18 round 3)", () => {
    const schema = z
      .strictObject({ title: requiredText(5, "title"), n: count("n") })
      .refine((value) => /^[A-Za-z]+$/u.test(value.title) || value.n > 100, {
        message: "Latin titles, or over 100.",
        path: ["n"],
      });
    const problems = everyKind(toyBlock(schema, { title: "Hi", n: 1 }));
    expect(problems.map((problem) => problem.slice(0, problem.indexOf(":")))).toEqual([
      'Block "toy", layout "only", longest-words sample "japanese"',
      'Block "toy", layout "only", longest-words sample "mixed"',
    ]);
    expect(adviceFor(problems, 'field "n"')).toBe(
      `${numberAdvice("n", '"japanese" and "mixed"', 8, 1)} Leave "n" as generated in "wide" and "wide-bare", where it passes.${tellApart}`,
    );
  });
  it("does not blame the hook for a field it left out as generated: the sample is invalid, and says what the hook must add", () => {
    const schema = z
      .strictObject({ email: optionalText(40, "email") })
      .refine((value) => value.email !== undefined, { message: "Add an email.", path: ["email"] });
    const toy = toyBlock(schema, { email: "a" }, (generated) => generated);
    expect(longestSampleDetail(toy.block, "only", kindOf("wide-bare")).refused).toEqual([]);
    expect(problemsIn(toy, "wide-bare")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide-bare": field "email" does not pass its schema after the block's own adjustment: Add an email. Fix \`longest.only\` in the block's fixtures.ts so that it does this: add "email" as a valid value 40 long, as long as the sample with every optional field present has it, in "wide-bare", which leaves it out; leave "email" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}${atMax}`,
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
      'in its fixtures.ts, add a `longest.only` hook that: set "kind", one value, to a valid value in "wide", "japanese", "mixed" and "wide-bare" (it fails its own schema or a rule that names it with `path`, so the hook may change it).',
    );
    const following: Hook = (generated) => ({ ...(generated as Content), kind: "link" });
    expect(everyKind(toyBlock(booking, bookingStart, following))).toEqual([]);
  });

  it("B1: a value that is not one of its options is refused by its schema, and the message names the options", () => {
    const toy = toyBlock(booking, bookingStart, (generated) => ({
      ...(generated as Content),
      kind: "popup",
    }));
    expect(longestSampleDetail(toy.block, "only", kindOf("wide")).refused).toEqual([]);
    expect(problemsIn(toy, "wide")).toEqual([
      'Block "toy", layout "only", longest-words sample "wide": field "kind" does not pass its schema after the block\'s own adjustment: “How” isn\'t filled in correctly. Change it and try again. "popup" is not one of the options of "kind": "link" and "embed". Fix `longest.only` in the block\'s fixtures.ts so that it does this: set "kind", one value, to a valid value in "wide", "japanese", "mixed" and "wide-bare" (it fails its own schema or a rule that names it with `path`, so the hook may change it).',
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

  it("H5: a value that is not one of its options is refused by its schema, and the message names the options", () => {
    const problems = problemsIn(toyBlock(sized, sizedStart, addingSize("tiny")), "wide-bare");
    expect(problems).toEqual([
      `Block "toy", layout "only", longest-words sample "wide-bare": field "size" does not pass its schema after the block's own adjustment: “Size” isn't filled in correctly. Change it and try again. "tiny" is not one of the options of "size": "s", "medium" and "large". Fix \`longest.only\` in the block's fixtures.ts so that it does this: add "size", one value, with any valid value, in "wide-bare", which leaves it out; leave "size" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}`,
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

  it("J5: a group a path rule names, which one kind leaves out: add it as the sample with every optional field present has it", () => {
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
    expect(advice).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that changes the fields under "address" until it passes in "wide-bare": no text shorter and no list with fewer items than generated, an on/off, a number or a choice there keeps its generated value unless the rule names it with \`path\`, and a field it adds is held to the sample with every optional field present; in "wide-bare", which leaves "address" out, add it as the sample with every optional field present has it (a text as long, an on/off, a number or a choice the same value, a list with as many items, a group with every required field, a picture with every part it has there, a link to a web address), at every depth; the guard's refusal names any field that is missing or differs; leave "address" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}`,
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
      `in its fixtures.ts, add a \`longest.only\` hook that: set "name" to a valid value 12 long, as long as generated, in "mixed"; leave "name" as generated in "wide", "japanese" and "wide-bare", where it passes.${tellApart}${atMax}`,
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
    expect(problem).toBe(
      'Block "toy", layout "only", longest-words sample "wide-bare": the block\'s `longest.only` threw instead of returning a sample (TypeError: Cannot read properties of undefined (reading \'code\')). It threw for "wide-bare" alone, the kind that leaves optional fields out: check that an optional field is there before reading inside it. The generated sample is used instead.',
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

describe("the advice's words, case by case (M2-T18)", () => {
  const sizeChoice = () =>
    choice(
      [
        ["small", "Small"],
        ["large", "Large"],
      ],
      { label: "Size", help: "How big." },
    );
  const advisedFor = (schema: z.ZodType, start: unknown, fieldName: string): string =>
    adviceFor(everyKind(toyBlock(schema, start)), fieldName);

  it("one value failing in two kinds: set it there, leave it as generated in the others", () => {
    const schema = z
      .strictObject({ title: requiredText(5, "title"), size: sizeChoice() })
      .refine((value) => value.size !== "large" || !value.title.includes("W"), {
        message: "No W beside a large size.",
        path: ["size"],
      });
    expect(advisedFor(schema, { title: "t", size: "small" }, 'field "size"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: set "size", one value, to a valid value in "wide" and "wide-bare" (it fails its own schema or a rule that names it with \`path\`, so the hook may change it); leave "size" as generated in "japanese" and "mixed", where it passes.${tellApart}`,
    );
  });

  it("an optional choice a rule names, which one kind leaves out: add it there with any valid value", () => {
    const schema = z
      .strictObject({
        title: requiredText(5, "title"),
        size: field(sizeChoice(), {
          label: "Size",
          help: "How big.",
          start: "small",
        }).exactOptional(),
        note: optionalText(6, "note"),
      })
      .refine((value) => value.size !== undefined || value.note !== undefined, {
        message: "Give a size or a note.",
        path: ["size"],
      });
    expect(advisedFor(schema, { title: "t", size: "small" }, 'field "size"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: add "size", one value, with any valid value, in "wide-bare", which leaves it out; leave "size" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}`,
    );
  });

  it("an optional on/off a rule names, which one kind leaves out: add it there with any valid value", () => {
    const schema = z
      .strictObject({
        title: requiredText(5, "title"),
        shown: field(z.boolean(), { label: "Shown", help: "Shown.", start: false }).exactOptional(),
        note: optionalText(6, "note"),
      })
      .refine((value) => value.shown !== undefined || value.note !== undefined, {
        message: "Say whether it shows.",
        path: ["shown"],
      });
    const advice = advisedFor(schema, { title: "t", shown: true }, 'field "shown"');
    expect(advice).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: add "shown", one value, with any valid value, in "wide-bare", which leaves it out; leave "shown" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}`,
    );
    const following: Hook = (generated, kind) =>
      kind.id === "wide-bare" ? { ...(generated as Content), shown: false } : generated;
    expect(everyKind(toyBlock(schema, { title: "t", shown: true }, following))).toEqual([]);
  });

  it("one value in a group one kind leaves out: add the group there", () => {
    const schema = z
      .strictObject({
        box: optionalGroup(
          z.strictObject({ size: sizeChoice(), label: requiredText(4, "label") }),
          "Box",
          {
            size: "small",
            label: "l",
          },
        ),
      })
      .refine((value) => value.box?.size === "small", {
        message: "The box must be small.",
        path: ["box", "size"],
      });
    const start = { box: { size: "small", label: "l" } };
    expect(advisedFor(schema, start, 'field "box.size"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that: set "box.size", one value, to a valid value in "wide", "japanese" and "mixed" (it fails its own schema or a rule that names it with \`path\`, so the hook may change it); in "wide-bare", which leaves "box" out, add "box" with "box.size" set to a valid value and every other required field in it, and in any group inside it that the hook adds, equal to what the sample with every optional field present has (a text as long, an on/off, a number or a choice the same value, a list with as many items); the guard's refusal names any field that is missing or differs.${tellApart}`,
    );
    const following: Hook = (generated, kind) => {
      const value = generated as { box?: Content };
      return kind.id === "wide-bare"
        ? { box: { size: "small", label: "WMWW" } }
        : { ...value, box: { ...value.box, size: "small" } };
    };
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("a choice whose own schema refuses its last option: the words do not say a rule names it", () => {
    const schema = z.strictObject({
      size: field(
        sizeChoice().refine((value) => value !== "large", { message: "Large is sold out." }),
        { label: "Size", help: "How big." },
      ),
    });
    const problems = everyKind(toyBlock(schema, { size: "small" }));
    expect(problems[0]).toBe(
      'Block "toy", layout "only", longest-words sample "wide": field "size" does not pass its schema: Large is sold out. The sample is made from each field\'s kind and limits only, so a pattern or a rule needs the block\'s help: in its fixtures.ts, add a `longest.only` hook that: set "size", one value, to a valid value in "wide", "japanese", "mixed" and "wide-bare" (it fails its own schema or a rule that names it with `path`, so the hook may change it).',
    );
    const following: Hook = (generated) => ({ ...(generated as Content), size: "small" });
    expect(everyKind(toyBlock(schema, { size: "small" }, following))).toEqual([]);
  });

  it("an on/off whose own schema refuses on: the same words", () => {
    const schema = z.strictObject({
      off: field(
        z.boolean().refine((value) => !value, { message: "Must be off." }),
        {
          label: "Off",
          help: "Off.",
        },
      ),
    });
    expect(advisedFor(schema, { off: false }, 'field "off"')).toBe(
      'in its fixtures.ts, add a `longest.only` hook that: set "off", one value, to a valid value in "wide", "japanese", "mixed" and "wide-bare" (it fails its own schema or a rule that names it with `path`, so the hook may change it).',
    );
  });

  it("a group a rule names inside a group one kind leaves out: add the outer group, with the named one in it", () => {
    const schema = z
      .strictObject({
        outer: optionalGroup(
          z.strictObject({
            address: optionalGroup(
              z.strictObject({ street: requiredText(20, "street") }),
              "Address",
              {
                street: "s",
              },
            ),
          }),
          "Outer",
          { address: { street: "s" } },
        ),
      })
      .refine((value) => value.outer?.address !== undefined, {
        message: "Give an address.",
        path: ["outer", "address"],
      });
    const start = { outer: { address: { street: "s" } } };
    expect(advisedFor(schema, start, 'field "outer.address"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that changes the fields under "outer.address" until it passes in "wide-bare": no text shorter and no list with fewer items than generated, an on/off, a number or a choice there keeps its generated value unless the rule names it with \`path\`, and a field it adds is held to the sample with every optional field present; in "wide-bare", which leaves "outer" out, add "outer" with "outer.address" and every other required field in it, and in any group inside it that the hook adds, equal to what the sample with every optional field present has (a text as long, an on/off, a number or a choice the same value, a list with as many items); the guard's refusal names any field that is missing or differs; leave "outer.address" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}`,
    );
    const following: Hook = (generated, kind) =>
      kind.id === "wide-bare"
        ? { outer: { address: { street: longestText(20, "wide") } } }
        : generated;
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("an optional list a rule names, which one kind leaves out: add it as the sample with every optional field present has it", () => {
    const schema = z
      .strictObject({
        tags: field(
          z
            .array(field(z.string().min(1).max(4), { label: "Tag", help: "A tag.", start: "Tag" }))
            .max(2),
          { label: "Tags", help: "Some tags.", start: [] },
        ).exactOptional(),
      })
      .refine((value) => value.tags !== undefined, { message: "Add tags.", path: ["tags"] });
    const advice = advisedFor(schema, { tags: [] }, 'field "tags"');
    expect(advice).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that changes the fields under "tags" until it passes in "wide-bare": no text shorter and no list with fewer items than generated, an on/off, a number or a choice there keeps its generated value unless the rule names it with \`path\`, and a field it adds is held to the sample with every optional field present; in "wide-bare", which leaves "tags" out, add it as the sample with every optional field present has it (a text as long, an on/off, a number or a choice the same value, a list with as many items, a group with every required field, a picture with every part it has there, a link to a web address), at every depth; the guard's refusal names any field that is missing or differs; leave "tags" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}`,
    );
    const reference = longestWordsSample(schema, "wide") as Content;
    const following: Hook = (generated, kind) =>
      kind.id === "wide-bare" ? { tags: reference.tags } : generated;
    expect(everyKind(toyBlock(schema, { tags: [] }, following))).toEqual([]);
  });

  it("an optional link a rule names, which one kind leaves out: the same words", () => {
    const schema = z
      .strictObject({
        title: requiredText(10, "title"),
        action: field(linkSchema, {
          label: "Button",
          help: "A button.",
          start: { label: "Visit", to: { kind: "url", href: "https://example.com" } },
        }).exactOptional(),
      })
      .refine((value) => value.action !== undefined, {
        message: "Add a button.",
        path: ["action"],
      });
    const start = {
      title: "T",
      action: { label: "Visit", to: { kind: "url", href: "https://example.com" } },
    };
    expect(advisedFor(schema, start, 'field "action"')).toBe(
      `in its fixtures.ts, add a \`longest.only\` hook that changes the fields under "action" until it passes in "wide-bare": no text shorter and no list with fewer items than generated, an on/off, a number or a choice there keeps its generated value unless the rule names it with \`path\`, and a field it adds is held to the sample with every optional field present; in "wide-bare", which leaves "action" out, add it as the sample with every optional field present has it (a text as long, an on/off, a number or a choice the same value, a list with as many items, a group with every required field, a picture with every part it has there, a link to a web address), at every depth; the guard's refusal names any field that is missing or differs; leave "action" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}`,
    );
  });

  it("names a choice's options only for a value that is none of them", () => {
    // A choice in each item of a list, and a code that fails its pattern in every kind.
    const schema = z.strictObject({
      rows: field(
        z
          .array(
            field(z.strictObject({ size: sizeChoice() }), {
              label: "Row",
              help: "A row.",
              start: { size: "small" },
            }),
          )
          .max(1),
        { label: "Rows", help: "Rows." },
      ),
      code: digits(/^[0-9]+$/u, 3, "Code"),
    });
    const toy = toyBlock(schema, { rows: [], code: "1" }, (generated) => {
      const value = generated as { rows: Content[] };
      return { ...value, code: "123", rows: value.rows.map((row) => ({ ...row, size: "huge" })) };
    });
    expect(problemsIn(toy, "wide")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide": the block's \`longest.only\` changed "rows.0.size", which the generated sample already filled validly. ${hookRule}`,
      'Block "toy", layout "only", longest-words sample "wide": field "rows.0.size" does not pass its schema after the block\'s own adjustment: “Size” isn\'t filled in correctly. Change it and try again. "huge" is not one of the options of "rows.0.size": "small" and "large". Fix `longest.only` in the block\'s fixtures.ts: it is called for each of the four kinds.',
    ]);
    // Without a hook the generated value is an option the rule refuses: no options named.
    const booking = z
      .strictObject({ size: sizeChoice() })
      .refine((value) => value.size !== "large", { message: "Not large.", path: ["size"] });
    expect(problemsIn(toyBlock(booking, { size: "small" }), "wide")).toEqual([
      'Block "toy", layout "only", longest-words sample "wide": field "size" does not pass its schema: Not large. The sample is made from each field\'s kind and limits only, so a pattern or a rule needs the block\'s help: in its fixtures.ts, add a `longest.only` hook that: set "size", one value, to a valid value in "wide", "japanese", "mixed" and "wide-bare" (it fails its own schema or a rule that names it with `path`, so the hook may change it).',
    ]);
  });
});

describe("the advice where the layout already has a hook (M2-T18)", () => {
  const n2 = z.strictObject({
    name: digits(/^[\p{L}\p{M} '.-]+$/u, 12, "Name"),
    postcode: digits(/^[A-Z]{1,2}[0-9]{1,2} ?[0-9][A-Z]{2}$/u, 8, "Postcode"),
  });
  const n2Start = { name: "a", postcode: "LS1 1AA" };

  it("keeps the other failing field's kinds and length, in words the hook can follow", () => {
    const toy = toyBlock(n2, n2Start, (generated) => ({
      ...(generated as Content),
      postcode: "LS12 3AB",
    }));
    expect(everyKind(toy)).toEqual([
      `Block "toy", layout "only", longest-words sample "mixed": field "name" does not pass its schema after the block's own adjustment: “Name” isn't filled in correctly. Change it and try again. Fix \`longest.only\` in the block's fixtures.ts so that it does this: set "name" to a valid value 12 long, as long as generated, in "mixed"; leave "name" as generated in "wide", "japanese" and "wide-bare", where it passes.${tellApart}${atMax}`,
    ]);
  });

  it("gives words, not code to paste, where a layout without a hook would get code", () => {
    const toy = toyBlock(n2, n2Start, (generated, kind) =>
      kind.id === "mixed" ? { ...(generated as Content), name: "a".repeat(12) } : generated,
    );
    expect(problemsIn(toy, "wide")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide": field "postcode" does not pass its schema after the block's own adjustment: “Postcode” isn't filled in correctly. Change it and try again. Fix \`longest.only\` in the block's fixtures.ts so that it does this: set "postcode" to a valid value 8 long, as long as generated, in "wide", "japanese", "mixed" and "wide-bare".${atMax}`,
    ]);
  });

  it("for a rule on the whole content, says what the hook must change", () => {
    const schema = z
      .strictObject({
        from: field(z.string().min(1).max(5), { label: "From", help: "The first." }),
        to: field(z.string().min(1).max(5), { label: "To", help: "The second." }),
      })
      .refine((value) => value.from < value.to, { message: "From must come before To." });
    const toy = toyBlock(schema, { from: "A", to: "B" }, (generated) => generated);
    expect(problemsIn(toy, "wide")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide": the content does not pass its schema after the block's own adjustment: From must come before To. Fix \`longest.only\` in the block's fixtures.ts so that it changes the fields under the rule until it passes in "wide", "mixed" and "wide-bare": no text shorter and no list with fewer items than generated, an on/off, a number or a choice there keeps its generated value unless the rule names it with \`path\`, and a field it adds is held to the sample with every optional field present; leave the content as generated in "japanese", where it passes.${tellApart}`,
    ]);
  });

  it("says only to fix the hook where the generated samples pass and the hook broke the field", () => {
    const schema = z.strictObject({
      title: requiredText(10, "title"),
      postcode: digits(/^[A-Z]{1,2}[0-9]{1,2} ?[0-9][A-Z]{2}$/u, 8, "Postcode"),
    });
    const toy = toyBlock(schema, { title: "t", postcode: "LS1 1AA" }, (generated) => ({
      ...(generated as Content),
      postcode: "LS12 3AB",
      title: "",
    }));
    expect(problemsIn(toy, "wide")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide": the block's \`longest.only\` changed "title", which the generated sample already filled validly. ${hookRule}`,
      'Block "toy", layout "only", longest-words sample "wide": field "title" does not pass its schema after the block\'s own adjustment: “title” is empty. Write something in it. Fix `longest.only` in the block\'s fixtures.ts: it is called for each of the four kinds.',
    ]);
  });
});

describe("messages quoted whole, each with the input that prints it (M2-T18 round 2)", () => {
  /** An optional picture a rule names with `path`: "wide-bare" leaves it out. */
  const pictured = z
    .strictObject({
      title: requiredText(5, "title"),
      picture: field(imageSchema, {
        label: "Picture",
        help: "The picture.",
        start: { alt: "" },
      }).exactOptional(),
      note: optionalText(5, "note"),
    })
    .refine((value) => value.picture !== undefined || value.note !== undefined, {
      message: "Give a picture or a note.",
      path: ["picture"],
    });
  const picturedStart = { title: "t", picture: { alt: "" } };

  it("a picture the path itself names, which one kind leaves out: add it with every part", () => {
    expect(problemsIn(toyBlock(pictured, picturedStart), "wide-bare")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide-bare": field "picture" does not pass its schema: Give a picture or a note. ${needsHelp}in its fixtures.ts, add a \`longest.only\` hook that changes the fields under "picture" until it passes in "wide-bare": no text shorter and no list with fewer items than generated, an on/off, a number or a choice there keeps its generated value unless the rule names it with \`path\`, and a field it adds is held to the sample with every optional field present; in "wide-bare", which leaves "picture" out, add it as the sample with every optional field present has it (a text as long, an on/off, a number or a choice the same value, a list with as many items, a group with every required field, a picture with every part it has there, a link to a web address), at every depth; the guard's refusal names any field that is missing or differs; leave "picture" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}`,
    ]);
    const reference = longestWordsSample(pictured, "wide") as { picture: Content };
    const following: Hook = (generated, kind) =>
      kind.id === "wide-bare"
        ? { ...(generated as Content), picture: reference.picture }
        : generated;
    expect(everyKind(toyBlock(pictured, picturedStart, following))).toEqual([]);
  });

  it("the same picture added without its file: the guard says so", () => {
    const { picture } = longestWordsSample(pictured, "wide") as { picture: Content };
    const { assetId: _left, ...withoutFile } = picture;
    const toy = toyBlock(pictured, picturedStart, (generated, kind) =>
      kind.id === "wide-bare" ? { ...(generated as Content), picture: withoutFile } : generated,
    );
    expect(problemsIn(toy, "wide-bare")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide-bare": the block's \`longest.only\` added the picture "picture" without "picture.assetId": a picture the hook adds keeps every part the sample with every optional field present gives it. ${hookRule}`,
    ]);
  });

  it("with a hook on the layout: a link a rule names, which the hook leaves as generated", () => {
    const schema = z
      .strictObject({ action: field(linkSchema, { label: "Button", help: "A button." }) })
      .refine((value) => !value.action.label.includes("W"), {
        message: "No W in the button.",
        path: ["action"],
      });
    const start = { action: { label: "Go", to: { kind: "url", href: "https://example.com" } } };
    const toy = toyBlock(schema, start, (generated) => generated);
    expect(problemsIn(toy, "wide")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide": field "action" does not pass its schema after the block's own adjustment: No W in the button. Fix \`longest.only\` in the block's fixtures.ts so that it changes the fields under "action" until it passes in "wide" and "wide-bare": no text shorter and no list with fewer items than generated, an on/off, a number or a choice there keeps its generated value unless the rule names it with \`path\`, and a field it adds is held to the sample with every optional field present; leave "action" as generated in "japanese" and "mixed", where it passes.${tellApart}`,
    ]);
  });

  it("with a hook on the layout: a group a rule names, which one kind leaves out", () => {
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
    const toy = toyBlock(
      schema,
      { title: "t", address: { street: "s", town: "t" } },
      (generated) => generated,
    );
    expect(problemsIn(toy, "wide-bare")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide-bare": field "address" does not pass its schema after the block's own adjustment: Give an address or a phone. Fix \`longest.only\` in the block's fixtures.ts so that it changes the fields under "address" until it passes in "wide-bare": no text shorter and no list with fewer items than generated, an on/off, a number or a choice there keeps its generated value unless the rule names it with \`path\`, and a field it adds is held to the sample with every optional field present; in "wide-bare", which leaves "address" out, add it as the sample with every optional field present has it (a text as long, an on/off, a number or a choice the same value, a list with as many items, a group with every required field, a picture with every part it has there, a link to a web address), at every depth; the guard's refusal names any field that is missing or differs; leave "address" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}`,
    ]);
  });

  it("with a hook on the layout: a text a rule names in a group one kind leaves out", () => {
    const schema = z
      .strictObject({
        a: optionalGroup(
          z.strictObject({ note: optionalText(10, "note"), other: requiredText(3, "other") }),
          "A",
          { other: "o" },
        ),
      })
      .refine((value) => value.a?.note !== undefined, {
        message: "Add a note.",
        path: ["a", "note"],
      });
    const toy = toyBlock(schema, { a: { other: "o", note: "" } }, (generated) => generated);
    expect(problemsIn(toy, "wide-bare")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide-bare": field "a.note" does not pass its schema after the block's own adjustment: Add a note. Fix \`longest.only\` in the block's fixtures.ts so that it does this: in "wide-bare", which leaves "a" out, add "a" with "a.note" set to a valid value 10 long and every other required field in it, and in any group inside it that the hook adds, equal to what the sample with every optional field present has (a text as long, an on/off, a number or a choice the same value, a list with as many items); the guard's refusal names any field that is missing or differs; leave "a.note" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}${atMax}`,
    ]);
  });

  it("an on/off a rule names, failing in two kinds: set it there", () => {
    const schema = z
      .strictObject({
        title: requiredText(5, "title"),
        shown: field(z.boolean(), { label: "Shown", help: "Shown." }),
      })
      .refine((value) => !value.shown || /^[A-Za-z]+$/u.test(value.title), {
        message: "Latin titles only when shown.",
        path: ["shown"],
      });
    const start = { title: "t", shown: false };
    expect(problemsIn(toyBlock(schema, start), "japanese")).toEqual([
      `Block "toy", layout "only", longest-words sample "japanese": field "shown" does not pass its schema: Latin titles only when shown. ${needsHelp}in its fixtures.ts, add a \`longest.only\` hook that: set "shown", one value, to a valid value in "japanese" and "mixed" (it fails its own schema or a rule that names it with \`path\`, so the hook may change it); leave "shown" as generated in "wide" and "wide-bare", where it passes.${tellApart}`,
    ]);
    const following: Hook = (generated, kind) =>
      kind.id === "japanese" || kind.id === "mixed"
        ? { ...(generated as Content), shown: false }
        : generated;
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });
});

describe("a number in a group the sample leaves out, a long search, a whole number with no `.max()` (M2-T24)", () => {
  const count = (label: string) => field(z.int().min(1).max(8), { label, help: `The ${label}.` });
  const toAdd = "A `longest.only` hook, added in its fixtures.ts,";
  const afterHook =
    "If another field fails in those kinds too, the two may depend on each other, and the hook may need to change that one, this one, or both together. If nothing the hook may change makes the sample pass, change the rule or the field's limits.";
  const allFour = '"wide", "japanese", "mixed" and "wide-bare"';

  it("a number in an optional group, which a rule needs: no throw, the four samples, and the words for a group one kind leaves out", () => {
    const schema = z
      .strictObject({
        title: requiredText(5, "title"),
        box: optionalGroup(z.strictObject({ count: count("count") }), "Box", { count: 1 }),
      })
      .refine((value: { box?: { count: number } }) => value.box?.count !== undefined, {
        message: "Give a count.",
        path: ["box", "count"],
      });
    const start = { title: "t", box: { count: 1 } };
    const toy = toyBlock(schema, start);
    expect(blockSamples(toy.block).filter((sample) => sample.kind === "longest")).toHaveLength(4);
    expect(everyKind(toy)).toEqual([
      `Block "toy", layout "only", longest-words sample "wide-bare": field "box.count" does not pass its schema: Give a count. ${needsHelp}"box.count", a number, is left out, as generated, in "wide-bare", which leaves "box" out, where a rule fails without it. If "box.count" fails at first in a sample that has "box", the generator tries its whole values from 8 down to 1 in turn, the other fields as they are then, and keeps the first with which it no longer fails there, or 1 if it fails with each; if it passes at first, it is not tried; either way, a number the generator tries later can make it fail. ${toAdd} may set "box.count" there to any value that passes, adding it where it is left out, and "box" with it where it is left out. ${afterHook} Leave "box.count" as generated in "wide", "japanese" and "mixed", where it passes. A group the hook adds has every other required field in it, and in any group inside it that the hook adds, equal to what the sample with every optional field present has (a text as long, an on/off, a number or a choice the same value, a list with as many items); the guard's refusal names any field that is missing or differs.${tellApart}`,
    ]);
    const following: Hook = (generated, kind) =>
      kind.id === "wide-bare" ? { ...(generated as Content), box: { count: 1 } } : generated;
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("a number in an optional list, which a rule needs: no throw, the four samples, and a hook that adds the list passes", () => {
    const schema = z
      .strictObject({
        items: field(
          z
            .array(
              field(z.strictObject({ n: count("n") }), {
                label: "Item",
                help: "I.",
                start: { n: 1 },
              }),
            )
            .max(2),
          { label: "Items", help: "Some items.", start: [] },
        ).exactOptional(),
      })
      .refine((value: { items?: { n: number }[] }) => value.items?.[0]?.n !== undefined, {
        message: "Give an item.",
        path: ["items", 0, "n"],
      });
    const start = { items: [{ n: 1 }] };
    const toy = toyBlock(schema, start);
    expect(blockSamples(toy.block).filter((sample) => sample.kind === "longest")).toHaveLength(4);
    const problems = everyKind(toy);
    expect(problems.map((problem) => problem.slice(0, problem.indexOf(" does not")))).toEqual([
      'Block "toy", layout "only", longest-words sample "wide-bare": field "items.0.n"',
    ]);
    const following: Hook = (generated, kind) =>
      kind.id === "wide-bare"
        ? { ...(generated as Content), items: [{ n: 8 }, { n: 8 }] }
        : generated;
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  /** A list of `max` items whose "hi" fails as `rule` says, with "lo" and "hi" at most `hiMax`. */
  const int = (label: string, max = 8) => field(z.int().max(max), { label, help: `The ${label}.` });
  const loHiList = (max: number, hiMax = 8) =>
    z.strictObject({
      items: field(
        z
          .array(
            field(
              z
                .strictObject({ lo: int("lo"), hi: int("hi", hiMax) })
                .refine((value) => value.lo < value.hi, { message: "Lo below hi.", path: ["hi"] }),
              { label: "Item", help: "An item.", start: { lo: 1, hi: 2 } },
            ),
          )
          .max(max),
        { label: "Items", help: "Some items." },
      ),
    });
  const loHiStart = { items: [{ lo: 1, hi: 2 }] };
  /** The number words for "items.<index>.hi" of such a list, searched from 8 to -992, after "fails, as generated, in …". */
  const listAdvice = (
    index: number | string,
    kinds: string,
    stoppedIn: string | undefined,
    hookIn = toAdd,
    stands = `fails, as generated, in ${kinds}`,
    putting = "",
  ) => {
    const name = typeof index === "number" ? `"items.${index}.hi"` : `"${index}"`;
    const stops =
      stoppedIn === undefined
        ? ""
        : `, but it stops once it has tried 5,000 values in one sample, over all its numbers, and leaves every number it has not finished as generated, as it left ${name} in ${stoppedIn}`;
    return `${name}, a number, ${stands}. If ${name} fails at first, the generator tries its whole values from 8 down to -992 in turn${putting}, the other fields as they are then, and keeps the first with which it no longer fails there, or -992 if it fails with each${stops}; if it passes at first, it is not tried; either way, a number the generator tries later can make it fail. ${hookIn} may set ${name} there to any value that passes${putting === "" ? "" : ", adding it where it is left out"}. ${afterHook}`;
  };

  it("twelve items whose number no value passes: the samples and twelve messages a kind, in the test's time, the last eight saying where the search stopped", () => {
    const schema = loHiList(12);
    const parse = vi.spyOn(schema, "safeParse");
    const problems = everyKind(toyBlock(schema, loHiStart));
    expect(problems).toHaveLength(48);
    // The four samples, made once each, and `validateSection`'s own parses (49 a
    // kind when this was written); before M2-T24 each kind made 97 samples of 12,013.
    expect(parse.mock.calls.length).toBeLessThanOrEqual(4 * (1 + 5000) + 4 * 100);
    expect(adviceFor(problems, 'field "items.0.hi"')).toBe(listAdvice(0, allFour, undefined));
    expect(adviceFor(problems, 'field "items.3.hi"')).toBe(listAdvice(3, allFour, undefined));
    for (const index of [4, 5, 11]) {
      expect(adviceFor(problems, `field "items.${index}.hi"`)).toBe(
        listAdvice(index, allFour, allFour),
      );
    }
    // Changing the field's limits, as the advice says where no value passes.
    expect(everyKind(toyBlock(loHiList(12, 9), loHiStart))).toEqual([]);
  });

  it("the same where only a value below the search passes: the hook sets every item's number, and the sample passes", () => {
    const schema = z.strictObject({
      items: field(
        z
          .array(
            field(
              z
                .strictObject({
                  hi: field(z.int().min(-5000).max(8), { label: "hi", help: "The hi." }),
                })
                .refine((value) => value.hi === -2000, { message: "Only -2000.", path: ["hi"] }),
              { label: "Item", help: "An item.", start: { hi: -2000 } },
            ),
          )
          .max(12),
        { label: "Items", help: "Some items." },
      ),
    });
    const start = { items: [{ hi: -2000 }] };
    const problems = everyKind(toyBlock(schema, start));
    expect(problems).toHaveLength(48);
    expect(adviceFor(problems, 'field "items.7.hi"')).toBe(listAdvice(7, allFour, allFour));
    const following: Hook = (generated) => ({
      ...(generated as Content),
      items: (generated as { items: Content[] }).items.map((entry) => ({ ...entry, hi: -2000 })),
    });
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("the search stopped in some kinds only: those kinds are named, and the others left as generated", () => {
    const listOf = (hiMax: number) =>
      z.strictObject({
        items: field(
          z
            .array(
              field(
                z
                  .strictObject({
                    name: requiredText(4, "name"),
                    lo: int("lo"),
                    hi: int("hi", hiMax),
                  })
                  .refine((value) => /^[A-Za-z]+$/u.test(value.name) || value.lo < value.hi, {
                    message: "Lo below hi, or a Latin name.",
                    path: ["hi"],
                  }),
                { label: "Item", help: "An item.", start: { name: "a", lo: 1, hi: 2 } },
              ),
            )
            .max(6),
          { label: "Items", help: "Some items." },
        ),
      });
    const start = { items: [{ name: "a", lo: 1, hi: 2 }] };
    const problems = everyKind(toyBlock(listOf(8), start));
    const twoKinds = '"japanese" and "mixed"';
    const leave = (index: number) =>
      ` Leave "items.${index}.hi" as generated in "wide" and "wide-bare", where it passes.${tellApart}`;
    expect(adviceFor(problems, 'field "items.3.hi"')).toBe(
      `${listAdvice(3, twoKinds, undefined)}${leave(3)}`,
    );
    expect(adviceFor(problems, 'field "items.5.hi"')).toBe(
      `${listAdvice(5, twoKinds, twoKinds)}${leave(5)}`,
    );
    expect(everyKind(toyBlock(listOf(9), start))).toEqual([]);
  });

  it("the search stopped before a number that passes in the end in some kinds: only the kinds where it fails are named", () => {
    // "a" passes at 0 after 9 values; five numbers no value tried passes take the
    // other 4,991, so "b" is never tried. "b" passes once "a" is 0, where the
    // title is Latin.
    // Each passes only at -2000, below the search.
    const never = (key: string) => (value: Record<string, unknown>) => value[key] === -2000;
    const schema = z
      .strictObject({
        title: requiredText(5, "title"),
        a: int("a"),
        v: int("v"),
        w: int("w"),
        x: int("x"),
        y: int("y"),
        z: int("z"),
        b: int("b"),
      })
      .refine((value) => value.a <= 0, { message: "A at most 0.", path: ["a"] })
      .refine(never("v"), { message: "Never v.", path: ["v"] })
      .refine(never("w"), { message: "Never w.", path: ["w"] })
      .refine(never("x"), { message: "Never x.", path: ["x"] })
      .refine(never("y"), { message: "Never y.", path: ["y"] })
      .refine(never("z"), { message: "Never z.", path: ["z"] })
      .refine((value) => value.a <= 0 && /^[A-Za-z]+$/u.test(value.title), {
        message: "A at most 0, and a Latin title.",
        path: ["b"],
      });
    const start = { title: "t", a: 0, v: -2000, w: -2000, x: -2000, y: -2000, z: -2000, b: 0 };
    const twoKinds = '"japanese" and "mixed"';
    expect(adviceFor(everyKind(toyBlock(schema, start)), 'field "b"')).toBe(
      `${listAdvice("b", twoKinds, twoKinds)} Leave "b" as generated in "wide" and "wide-bare", where it passes.${tellApart}`,
    );
  });

  it("the search stopped while it was putting a number in where the sample leaves it out", () => {
    const listOf = (hiMax: number) =>
      z.strictObject({
        items: field(
          z
            .array(
              field(
                z
                  .strictObject({
                    lo: int("lo"),
                    hi: field(z.int().max(hiMax), {
                      label: "hi",
                      help: "The hi.",
                      start: 2,
                    }).exactOptional(),
                  })
                  .refine((value) => value.hi !== undefined && value.lo < value.hi, {
                    message: "Lo below hi.",
                    path: ["hi"],
                  }),
                { label: "Item", help: "An item.", start: { lo: 1, hi: 2 } },
              ),
            )
            .max(5),
          { label: "Items", help: "Some items." },
        ),
      });
    const problems = everyKind(toyBlock(listOf(8), loHiStart));
    expect(adviceFor(problems, 'field "items.4.hi"')).toBe(
      `${listAdvice(
        4,
        allFour,
        allFour,
        toAdd,
        'fails, as generated, in "wide", "japanese" and "mixed", and is left out, as generated, in "wide-bare", where a rule fails without it',
        ", putting it in where the sample leaves it out",
      )}${tellApart}`,
    );
    expect(everyKind(toyBlock(listOf(9), loHiStart))).toEqual([]);
  });

  it("the search stopped in the kinds with optional fields and not in the one without: only those kinds are named (M2-T24 round 2)", () => {
    // Five optional numbers and "n", each passing only at -2000, below the search.
    // With the optional ones present, four take 4,004 values and "e" the other 996,
    // so "n" is not tried; in "wide-bare" they are left out, their rules pass, and
    // "n" is searched to -992.
    const optional = (label: string) =>
      field(z.int().max(8), { label, help: `The ${label}.`, start: 1 }).exactOptional();
    const atOrOut = (key: "a" | "b" | "c" | "d" | "e") => (value: Record<string, unknown>) =>
      value[key] === undefined || value[key] === -2000;
    const schema = z
      .strictObject({
        title: requiredText(5, "title"),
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
    const start = { title: "t", n: -2000 };
    const toy = toyBlock(schema, start);
    const advice = listAdvice("n", allFour, '"wide", "japanese" and "mixed"');
    for (const kind of ["wide", "wide-bare"]) {
      expect(problemsIn(toy, kind).filter((problem) => problem.includes('field "n"'))).toEqual([
        `Block "toy", layout "only", longest-words sample "${kind}": field "n" does not pass its schema: N at -2000. ${needsHelp}${advice}`,
      ]);
    }
    const following: Hook = (generated) =>
      Object.fromEntries(
        Object.entries(generated as Content).map(([key, value]) => [
          key,
          typeof value === "number" ? -2000 : value,
        ]),
      );
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });

  it("the search stopped, with a hook on the layout: the layout's own hook is named", () => {
    const toy = toyBlock(loHiList(12), loHiStart, (generated) => generated);
    expect(problemsIn(toy, "wide")[4]).toBe(
      `Block "toy", layout "only", longest-words sample "wide": field "items.4.hi" does not pass its schema after the block's own adjustment: Lo below hi. ${listAdvice(4, allFour, allFour, "`longest.only`, in the block's fixtures.ts,")}`,
    );
  });

  it("a whole number with no `.max()`: not searched, and the words for one value, as for a number with no maximum", () => {
    const under100 = (number: z.ZodNumber) =>
      z.strictObject({
        n: field(
          number.refine((value) => value < 100, { message: "Under 100." }),
          { label: "N", help: "N." },
        ),
      });
    expect(problemsIn(toyBlock(under100(z.int()), { n: 1 }), "wide")).toEqual([
      `Block "toy", layout "only", longest-words sample "wide": field "n" does not pass its schema: Under 100. ${needsHelp}in its fixtures.ts, add a \`longest.only\` hook that: set "n", one value, to a valid value in ${allFour} (it fails its own schema or a rule that names it with \`path\`, so the hook may change it).`,
    ]);
    const following: Hook = (generated) => ({ ...(generated as Content), n: 99 });
    expect(everyKind(toyBlock(under100(z.int()), { n: 1 }, following))).toEqual([]);
    expect(everyKind(toyBlock(under100(z.int().max(99)), { n: 1 }))).toEqual([]);
  });

  it("an optional whole number with no `.max()` a rule needs: not added, and the words for one value left out", () => {
    const schema = z
      .strictObject({
        title: requiredText(5, "title"),
        n: field(z.int(), { label: "N", help: "N.", start: 1 }).exactOptional(),
        note: optionalText(4, "note"),
      })
      .refine((value) => value.n !== undefined || value.note !== undefined, {
        message: "A number or a note.",
        path: ["n"],
      });
    const start = { title: "t", n: 1 };
    expect(everyKind(toyBlock(schema, start))).toEqual([
      `Block "toy", layout "only", longest-words sample "wide-bare": field "n" does not pass its schema: A number or a note. ${needsHelp}in its fixtures.ts, add a \`longest.only\` hook that: add "n", one value, with any valid value, in "wide-bare", which leaves it out; leave "n" as generated in "wide", "japanese" and "mixed", where it passes.${tellApart}`,
    ]);
    const following: Hook = (generated, kind) =>
      kind.id === "wide-bare" ? { ...(generated as Content), n: 5 } : generated;
    expect(everyKind(toyBlock(schema, start, following))).toEqual([]);
  });
});
