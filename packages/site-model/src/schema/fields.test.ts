import { describe, expect, it } from "vitest";
import * as z from "zod";

import {
  testBaseboardSchema,
  testBlocks,
  testMastheadSchema,
  testShowcaseSplitSchema,
  testShowcaseStackedSchema,
} from "../fixtures";
import { describeFieldAt, describeFields, findFieldProblems, labelAlong } from "./fields";
import { choice, field } from "./labels";
import { siteSchema } from "./site";
import { emailAddressSchema, webAddressSchema } from "./addresses";
import { imageSchema, linkSchema, richTextSchema } from "./values";

/** A kind of text a future Zod might add: parsed like text, but not a z.ZodString and not a check. */
const futureText = (): z.ZodType => {
  const FutureText = z.core.$constructor<z.core.$ZodString>("ZodFutureText", (inst, def) => {
    z.core.$ZodString.init(inst, def);
    z.ZodType.init(inst as unknown as z.ZodType, def);
  });
  return new FutureText({ type: "string" }) as unknown as z.ZodType;
};

describe("describeFields", () => {
  it("describes every kind of field in the toy blocks", () => {
    const stacked = describeFields(testShowcaseStackedSchema);
    expect(stacked.map((entry) => [entry.key, entry.kind, entry.optional])).toEqual([
      ["heading", "text", false],
      ["body", "richText", false],
      ["picture", "image", false],
      ["action", "link", true],
      ["style", "group", false],
      ["items", "list", false],
    ]);
    const split = describeFields(testShowcaseSplitSchema);
    expect(split.find((entry) => entry.key === "side")).toEqual({
      key: "side",
      path: ["side"],
      kind: "choice",
      optional: false,
      label: "Picture side",
      help: "Which side of the text the picture goes on.",
      options: [
        { value: "left", label: "Picture on the left" },
        { value: "right", label: "Picture on the right" },
      ],
    });
    expect(describeFields(testMastheadSchema)[1]).toMatchObject({
      key: "menu",
      kind: "list",
      maxItems: 8,
      item: { key: null, kind: "link", label: "Menu link" },
    });
  });

  it("gives limits, labels and help for text, numbers and lists", () => {
    const [heading, body] = describeFields(testShowcaseStackedSchema);
    expect(heading).toEqual({
      key: "heading",
      path: ["heading"],
      kind: "text",
      optional: false,
      label: "Heading",
      help: "The main line of this section. Keep it short.",
      minLength: 1,
      maxLength: 80,
    });
    expect(body).toMatchObject({ kind: "richText", label: "Text", maxLength: 1500 });
  });

  it("describes fields inside a nested group with their full path", () => {
    const style = describeFields(testShowcaseStackedSchema).find((entry) => entry.key === "style");
    expect(style?.fields).toEqual([
      {
        key: "spacing",
        path: ["style", "spacing"],
        kind: "choice",
        optional: false,
        label: "Space around",
        help: "How much room there is above and below this section.",
        options: [
          { value: "tight", label: "Snug" },
          { value: "normal", label: "Standard" },
          { value: "airy", label: "Roomy" },
        ],
      },
      {
        key: "highlight",
        path: ["style", "highlight"],
        kind: "toggle",
        optional: false,
        label: "Make it stand out",
        help: "When on, this section gets a coloured background.",
      },
    ]);
  });

  it("describes a list's item with paths that start from the item", () => {
    const items = describeFields(testShowcaseStackedSchema).find((entry) => entry.key === "items");
    expect(items).toMatchObject({ kind: "list", maxItems: 12, label: "Items" });
    expect(items?.item).toMatchObject({ key: null, path: [], kind: "group", label: "Item" });
    expect(items?.item?.fields).toEqual([
      {
        key: "title",
        path: ["title"],
        kind: "text",
        optional: false,
        label: "Item name",
        help: "What this item is called.",
        minLength: 1,
        maxLength: 60,
      },
      {
        key: "detail",
        path: ["detail"],
        kind: "longText",
        optional: false,
        label: "Item details",
        help: "A sentence or two about this item.",
        maxLength: 400,
      },
      {
        key: "price",
        path: ["price"],
        kind: "number",
        optional: true,
        label: "Price",
        help: "The price in pounds, such as 3.5 for £3.50. Leave it out if there is none.",
        min: 0,
        max: 10000,
        integer: false,
        start: 0,
      },
      {
        key: "tags",
        path: ["tags"],
        kind: "list",
        optional: false,
        label: "Tags",
        help: "Short words shown beside the item, such as “vegan”.",
        maxItems: 4,
        item: {
          key: null,
          path: [],
          kind: "text",
          optional: false,
          label: "Tag",
          help: "One word or two about this item.",
          minLength: 1,
          maxLength: 20,
          start: "New",
        },
      },
    ]);
  });

  it("keeps a label given before or after making a field optional", () => {
    const schema = z.strictObject({
      before: field(z.string().max(5), { label: "Before", help: "B." }).optional(),
      after: field(z.string().max(5).exactOptional(), { label: "After", help: "A." }),
      relabelled: field(field(z.string().max(5), { label: "Old", help: "Old." }), {
        label: "New",
        help: "New.",
      }).max(3),
    });
    expect(describeFields(schema).map((entry) => [entry.label, entry.optional])).toEqual([
      ["Before", true],
      ["After", true],
      ["New", false],
    ]);
    expect(describeFields(schema)[2]?.maxLength).toBe(3);
  });

  it("labels each use of a shared value type on its own", () => {
    const schema = z.strictObject({
      first: field(linkSchema, { label: "First button", help: "One." }),
      second: field(linkSchema, { label: "Second button", help: "Two." }),
      plain: linkSchema,
      picture: imageSchema,
      text: richTextSchema,
    });
    expect(describeFields(schema).map((entry) => [entry.kind, entry.label])).toEqual([
      ["link", "First button"],
      ["link", "Second button"],
      ["link", "Link"],
      ["image", "Picture"],
      ["richText", "Text"],
    ]);
  });
});

describe("describeFieldAt and labelAlong", () => {
  it("find a field by a concrete path, through list positions", () => {
    expect(describeFieldAt(testShowcaseStackedSchema, ["items", 3, "price"])).toMatchObject({
      key: "price",
      path: ["items", 3, "price"],
      kind: "number",
      label: "Price",
    });
    expect(describeFieldAt(testShowcaseStackedSchema, ["style", "spacing"])?.kind).toBe("choice");
    expect(describeFieldAt(testShowcaseStackedSchema, ["items", "price"])).toBeUndefined();
    expect(describeFieldAt(testShowcaseStackedSchema, ["nothing"])).toBeUndefined();
  });

  it("follow a link's target into the right kind", () => {
    expect(labelAlong(testShowcaseStackedSchema, ["action", "to", "href"])).toEqual({
      label: "Web address",
      help: "The full address of the other website, starting with https://.",
      exact: true,
    });
    expect(labelAlong(testShowcaseStackedSchema, ["action", "to", "address"])?.label).toBe(
      "Email address",
    );
  });

  it("fall back to the closest labelled field around an unlabelled one", () => {
    expect(labelAlong(siteSchema, ["pages", 0, "id"])).toEqual({
      label: "Page",
      help: "One page of your site.",
      exact: false,
    });
    expect(labelAlong(siteSchema, ["assets", "ast_x", "name"])?.label).toBe("File name");
    expect(labelAlong(siteSchema, ["schemaVersion"])).toBeUndefined();
  });
});

describe("findFieldProblems", () => {
  it("finds nothing wrong with any layout of the toy blocks", () => {
    for (const block of testBlocks) {
      for (const layout of block.layouts) {
        expect(findFieldProblems(layout.schema), `${block.type}/${layout.id}`).toEqual([]);
      }
    }
    expect(findFieldProblems(testBaseboardSchema)).toEqual([]);
  });

  it("reports a field with no label or help, at any depth", () => {
    const schema = z.strictObject({
      heading: z.string().max(10),
      style: field(
        z.strictObject({ size: field(z.string().max(5), { label: "Size", help: "" }) }),
        { label: "Style", help: "How it looks." },
      ),
      items: field(
        z
          .array(z.strictObject({ name: field(z.string().max(5), { label: "Name", help: "N." }) }))
          .max(3),
        { label: "Items", help: "Things." },
      ),
    });
    // An empty help text counts as given; a missing one does not.
    expect(findFieldProblems(schema)).toEqual([
      { where: "heading", problem: "has no label; use field() to give it a label and help text" },
      {
        where: "heading",
        problem: "has no help text; use field() to give it a label and help text",
      },
      { where: "items[]", problem: "has no label; use field() to give it a label and help text" },
      {
        where: "items[]",
        problem:
          "has no starting value for a new item; use field() with a start to give the value an added item starts with",
      },
    ]);
  });

  /** The problems findFieldProblems reports for one labelled field named "x". */
  const problemsFor = (schema: z.ZodType): string[] =>
    findFieldProblems(z.strictObject({ x: field(schema, { label: "X", help: "X." }) })).map(
      (problem) => {
        expect(problem.where).toBe("x");
        return problem.problem;
      },
    );

  const unknownCheck = {
    _zod: { def: { check: "mystery" }, check: () => undefined, onattach: [] },
  };

  const instead =
    "use text, a number, on/off, a choice, a group, a list, or a shared link, picture or formatted text";
  const formatReason = (format: string) =>
    `is a format check (${format})${format === "url" ? ", which changes the text as Zod reads it" : ""}; ${
      format === "url"
        ? "use the shared web address value (webAddressSchema)"
        : format === "email"
          ? "use the shared email address value (emailAddressSchema)"
          : format === "e164"
            ? "use the shared link value (linkSchema) for a phone number people can call, otherwise use .regex()"
            : "use .regex(), or the shared web or email address value (webAddressSchema, emailAddressSchema) for an address"
    }`;

  const refused: [string, z.ZodType, string[]][] = [
    ["no upper limit on text", z.string(), ["has no upper limit on its length; use .max()"]],
    [
      "no upper limit on a list",
      z.array(field(z.string().max(3), { label: "One", help: "O.", start: "a" })),
      ["has no upper limit on its number of items; use .max()"],
    ],
    [
      "a plain optional",
      z.string().max(3).optional(),
      ["uses a plain optional, which can hold an explicit empty value; use .exactOptional()"],
    ],
    [
      "a default",
      z.string().max(3).default("x"),
      ["uses a default value; use the block's defaults for starting values"],
    ],
    [
      "a prefault",
      z.string().max(3).prefault("x"),
      ["uses a default value; use the block's defaults for starting values"],
    ],
    ["null", z.string().max(3).nullable(), ["uses an empty (null) value; use .exactOptional()"]],
    [
      "a fallback",
      z.string().max(3).catch("x"),
      [
        "uses a fallback value, which replaces what was written; use .refine() with a message to refuse a bad value instead",
      ],
    ],
    [
      "a read-only wrapper",
      z.string().max(3).readonly(),
      [
        "uses a read-only wrapper, which freezes the value it returns; use the field without .readonly()",
      ],
    ],
    [
      "a required-again wrapper",
      z.string().max(3).exactOptional().nonoptional(),
      [
        "uses a required-again wrapper (.nonoptional()); use the field without .exactOptional() to make it required",
      ],
    ],
    [
      "a transform",
      z
        .string()
        .max(3)
        .transform((text) => text.trim()),
      [
        "uses a transform, which changes the value as it is read; use .refine() with a message to check the value instead",
      ],
    ],
    [
      "a union",
      z.union([z.string().max(3), z.number()]),
      [`is a union of kinds of value, which a panel cannot edit; ${instead}`],
    ],
    ["a literal", z.literal("a"), ["is a fixed value (a literal); use a choice"]],
    [
      "a record",
      z.record(z.string(), z.string().max(3)),
      ["is a record of named entries; use a list of groups"],
    ],
    [
      "a lazy schema",
      z.lazy(() => z.string().max(3)),
      [`is a kind of value this package does not accept (lazy); ${instead}`],
    ],
    [
      "an intersection",
      z.intersection(z.string().max(3), z.string().max(4)),
      [`is a kind of value this package does not accept (intersection); ${instead}`],
    ],
    [
      "a tuple",
      z.tuple([z.string().max(3)]),
      [`is a kind of value this package does not accept (tuple); ${instead}`],
    ],
    ["a .url() on text", z.string().max(99).url(), [formatReason("url")]],
    ["a .email() on text", z.string().max(99).email(), [formatReason("email")]],
    ["a .uuid() on text", z.string().max(99).uuid(), [formatReason("uuid")]],
    ["a format as a check", z.string().max(99).check(z.url()), [formatReason("url")]],
    ["z.url() as a field", z.url(), [formatReason("url")]],
    ["z.email() as a field", z.email(), [formatReason("email")]],
    ["z.e164() as a field", z.e164(), [formatReason("e164")]],
    [
      "starts-with, which is not on the allow-list",
      z.string().max(9).startsWith("a"),
      [formatReason("starts_with")],
    ],
    [
      "a rewriting check on a number, with an alternative numbers have",
      z
        .number()
        .min(0)
        .max(9)
        .overwrite((n) => Math.round(n)),
      [
        "rewrites the value as it is read; use .refine() with a message to refuse such a value instead",
      ],
    ],
    [
      "a lowercase check, which only refuses",
      z.string().max(9).lowercase(),
      [formatReason("lowercase")],
    ],
    [
      "a strict lower bound",
      z.number().positive().max(9),
      ["uses a strict bound (such as .positive(), .gt() or .lt()); use .min() or .max()"],
    ],
    [
      "a strict upper bound",
      z.number().min(0).lt(10),
      ["uses a strict bound (such as .positive(), .gt() or .lt()); use .min() or .max()"],
    ],
    [
      "a check kind this package does not know",
      z.string().max(9).check(unknownCheck),
      [
        "uses a check this package does not accept (mystery), which may change what was written; use .min(), .max(), .length(), .regex(), or .refine() with a message",
      ],
    ],
    [
      "a superRefine, even one whose issue has a message",
      z
        .string()
        .max(9)
        .superRefine((text, context) => {
          if (text === "x") context.addIssue({ code: "custom", message: "Not x." });
        }),
      [
        "uses .superRefine() or a check function, whose messages cannot be checked; use .refine() with a message",
      ],
    ],
    [
      "a bare check function",
      z
        .string()
        .max(9)
        .check(() => undefined),
      [
        "uses .superRefine() or a check function, whose messages cannot be checked; use .refine() with a message",
      ],
    ],
    [
      "a refine with no message",
      z
        .string()
        .max(9)
        .refine((text) => text !== "x"),
      ["has a rule with no message of its own to show when it fails; use .refine() with a message"],
    ],
    [
      "a superRefine added onto the shared link value",
      field(linkSchema, { label: "Button", help: "B." }).superRefine(() => undefined),
      [
        "uses .superRefine() or a check function, whose messages cannot be checked; use .refine() with a message",
      ],
    ],
    [
      "a rule with no message added onto the shared picture value",
      imageSchema.refine((picture) => picture.alt !== "x"),
      ["has a rule with no message of its own to show when it fails; use .refine() with a message"],
    ],
    [
      "a choice without labels",
      z.enum(["a", "b"]),
      [
        'has no label for the choice "a"; use choice() to label every value',
        'has no label for the choice "b"; use choice() to label every value',
      ],
    ],
  ];

  it.each(refused)("reports %s", (_name, schema, expected) => {
    const found = problemsFor(schema);
    for (const problem of expected) expect(found).toContain(problem);
    expect(found.length).toBeGreaterThan(0);
  });

  it.each([
    [
      "bounded text with a pattern",
      z
        .string()
        .min(1)
        .max(9)
        .regex(/^[a-z]+$/u),
    ],
    ["text of a fixed length", z.string().length(4)],
    ["a bounded number", z.number().min(0).max(9)],
    ["a whole number with a step", z.int().min(0).max(100).step(5)],
    ["on/off", z.boolean()],
    ["a labelled choice", choice({ a: "A", b: "B" }, { label: "Pick", help: "P." })],
    [
      "an exact optional with a starting value",
      field(z.string().max(3), { label: "X", help: "X.", start: "a" }).exactOptional(),
    ],
    [
      "a rule with a message",
      z
        .string()
        .max(3)
        .refine((text) => text !== "x", "Not x."),
    ],
    ["formatted text with a lower limit", richTextSchema.max(300)],
    ["a link", linkSchema],
    ["a picture", imageSchema],
    [
      "a bounded list of groups",
      z
        .array(
          field(z.strictObject({ a: field(z.boolean(), { label: "A", help: "A." }) }), {
            label: "Item",
            help: "I.",
            start: { a: false },
          }),
        )
        .max(100),
    ],
    ["a bare web address", webAddressSchema],
    ["a bare email address", emailAddressSchema],
    ["a bare web address with a lower limit", webAddressSchema.max(500)],
    [
      "a bare email address with a rule",
      emailAddressSchema.refine((text) => text !== "a@b.co", "No."),
    ],
  ])("accepts %s", (_name, schema) => {
    expect(problemsFor(schema)).toEqual([]);
  });

  it("ends every reason it can give with what to use instead", () => {
    const deep: z.ZodType = z.strictObject({
      get child(): z.ZodType {
        return field(deep, { label: "C", help: "C." }).exactOptional();
      },
    });
    const wide = z.strictObject(
      Object.fromEntries(
        Array.from({ length: 1001 }, (_, index) => [
          `f${index}`,
          field(z.boolean(), { label: "F", help: "F." }),
        ]),
      ),
    );
    const reasons = new Set([
      ...refused.flatMap(([, schema]) => problemsFor(schema)),
      ...problemsFor(z.string().max(3).trim()),
      ...problemsFor(z.coerce.number().max(3)),
      ...[
        z.object({ a: z.string() }),
        z.strictObject({ a: z.array(z.string().max(1)).max(101) }),
        z.strictObject({ a: field(z.enum(["a"]), { label: "A", help: "A." }) }),
        deep,
        wide,
        linkSchema,
        z.strictObject({ [Symbol("s")]: field(z.boolean(), { label: "S", help: "S." }) }),
      ].flatMap((schema) => findFieldProblems(schema).map((problem) => problem.problem)),
      ...problemsFor(z.stringFormat("regex", () => true)),
      ...problemsFor(futureText()),
    ]);
    // Every kind of reason is in the set.
    for (const start of [
      "has no label",
      "has no help text",
      "has no upper limit on its length",
      "has no upper limit on its number of items",
      "allows more than",
      "accepts keys",
      "has no label for the choice",
      "nests more than",
      "is too large",
      "uses a plain optional",
      "uses a default",
      "uses an empty",
      "uses a fallback",
      "uses a read-only",
      "uses a required-again",
      "uses a transform",
      "rewrites the value",
      "converts other kinds",
      "is a format check",
      "uses a strict bound",
      "uses a check this package does not accept",
      "uses .superRefine()",
      "has a rule with no message",
      "is a union",
      "is a fixed value",
      "is a record",
      "is a kind of value this package does not accept",
      "is a text format this package cannot check",
      "has no starting value for a new item",
      "is optional but has no starting value",
      "is a kind of text this package does not know",
      "is not a group of fields",
      "has a field under a symbol key",
    ]) {
      expect(
        [...reasons].some((reason) => reason.startsWith(start)),
        start,
      ).toBe(true);
    }
    for (const reason of reasons) expect(reason, reason).toMatch(/[;,] (?:otherwise )?use /u);
  });

  it("refuses a custom text format, even one named after .regex()", () => {
    const custom = (check: (text: string) => boolean) => z.stringFormat("regex", check);
    const reason =
      'is a text format this package cannot check ("regex"); use .regex(), or .refine() with a message';
    expect(problemsFor(custom((value) => value.length < 3))).toContain(reason);
    expect(
      problemsFor(
        z
          .string()
          .max(9)
          .check(custom(() => true)),
      ),
    ).toContain(reason);
    // A check that only calls itself a pattern is not one.
    const FakePattern = z.core.$constructor<z.core.$ZodCheck<string>>(
      "FakePattern",
      (inst, def) => {
        z.core.$ZodCheck.init(inst, def);
      },
    );
    const fake = new FakePattern({ check: "string_format", format: "regex" } as never);
    expect(problemsFor(z.string().max(9).check(fake))).toEqual([formatReason("regex")]);
    // A real .regex() is still accepted.
    expect(problemsFor(z.string().max(9).regex(/^a/u))).toEqual([]);
  });

  it("words the reason for Zod's own formats built like a custom one without naming z.stringFormat()", () => {
    expect(problemsFor(z.hex())).toEqual([
      'is a text format this package cannot check ("hex"); use .regex(), or .refine() with a message',
    ]);
    const [hash] = problemsFor(z.hash("sha256"));
    expect(hash).toMatch(/^is a text format this package cannot check \("sha256_hex"\); use /u);
    expect(hash).not.toContain("stringFormat");
  });

  it("refuses a kind of text it does not know, as it refuses an unknown check", () => {
    const unknown = futureText();
    expect(unknown.safeParse("anything at all").success).toBe(true);
    expect(problemsFor(unknown)).toEqual([
      "is a kind of text this package does not know (ZodFutureText), so it cannot be checked; use z.string() with .max(), and .regex() or .refine() with a message for anything more",
    ]);
    // It is still described as text, so a panel can show what is wrong.
    expect(
      describeFields(z.strictObject({ x: field(unknown, { label: "X", help: "X." }) }))[0]?.kind,
    ).toBe("text");
  });

  it("refuses a layout schema that is not a group of fields", () => {
    const groupReason =
      "is not a group of fields, so a panel cannot show it; use z.strictObject() for a layout's properties";
    expect(findFieldProblems(linkSchema)).toEqual([
      { where: "(the whole schema)", problem: groupReason },
    ]);
    expect(findFieldProblems(field(z.string().max(5), { label: "A", help: "A." }))).toEqual([
      { where: "(the whole schema)", problem: groupReason },
    ]);
    expect(findFieldProblems(z.strictObject({}))).toEqual([]);
  });

  it("reports a field under a symbol key, which no panel or path can reach", () => {
    expect(
      findFieldProblems(
        z.strictObject({
          a: field(z.boolean(), { label: "A", help: "A." }),
          [Symbol("hidden")]: field(z.string().max(3).default("x"), { label: "H", help: "H." }),
        }),
      ),
    ).toEqual([
      {
        where: "(the whole schema)",
        problem: "has a field under a symbol key, which no panel or path can reach; use a name",
      },
    ]);
  });

  it("counts only a choice's own labels, not what every object inherits", () => {
    const pick = choice({ a: "A" }, { label: "Pick", help: "P." });
    const widened = pick.clone(
      {
        ...pick.def,
        entries: Object.assign({}, pick.def.entries, { ["constructor"]: "constructor" }),
      },
      { parent: true },
    );
    expect(problemsFor(widened)).toEqual([
      'has no label for the choice "constructor"; use choice() to label every value',
    ]);
    expect(
      describeFields(z.strictObject({ x: widened }))[0]?.options?.find(
        (option) => option.value === "constructor",
      ),
    ).toEqual({ value: "constructor", label: "constructor" });
  });

  it("reads what Zod reads, not the writable .def beside it", () => {
    const trimmed = field(z.string().max(9).trim(), { label: "X", help: "X." });
    Object.defineProperty(trimmed, "def", { value: z.string().max(9).def });
    const long = field(
      z.array(field(z.boolean(), { label: "On", help: "O.", start: false })).max(500),
      {
        label: "Y",
        help: "Y.",
      },
    );
    Object.defineProperty(long, "def", { value: z.array(z.boolean()).max(5).def });
    const coerced = field(z.coerce.number().min(0).max(5), { label: "Z", help: "Z." });
    Object.defineProperty(coerced, "def", { value: z.number().min(0).max(5).def });
    // Zod still converts with the definition it parses with.
    expect(coerced.safeParse("3")).toEqual({ success: true, data: 3 });
    expect(findFieldProblems(z.strictObject({ x: trimmed, y: long, z: coerced }))).toEqual([
      {
        where: "x",
        problem:
          "rewrites the value as it is read (such as trimming spaces or changing capitals); use .regex() or .refine() with a message to refuse such text instead",
      },
      {
        where: "y",
        problem: "allows more than 100 items, more than a path can address; use .max(100) or less",
      },
      {
        where: "z",
        problem:
          "converts other kinds of value into this one (coercion); use the plain kind, such as z.string() or z.number()",
      },
    ]);
  });

  it("says a format check changes the text only for the one that does", () => {
    expect(problemsFor(z.string().max(99).url())[0]).toContain(
      "which changes the text as Zod reads it",
    );
    for (const schema of [
      z.string().max(9).startsWith("a"),
      z.string().max(9).lowercase(),
      z.email(),
    ]) {
      expect(problemsFor(schema)[0]).not.toContain("changes the text");
    }
    expect(
      problemsFor(
        z
          .number()
          .max(9)
          .overwrite((n) => n),
      )[0],
    ).not.toContain(".regex()");
  });

  it("names a format check and points to the shared value rather than calling it an unknown kind", () => {
    expect(problemsFor(z.email())).toEqual([formatReason("email")]);
  });

  it("reports a non-strict group, and still checks the fields inside it", () => {
    expect(
      findFieldProblems(z.object({ free: field(z.string(), { label: "Free", help: "F." }) })),
    ).toEqual([
      {
        where: "(the whole schema)",
        problem: "accepts keys it does not name; use z.strictObject()",
      },
      { where: "free", problem: "has no upper limit on its length; use .max()" },
    ]);
  });

  it.each([
    ["trimming", z.string().max(9).trim()],
    ["lowercasing", z.string().max(9).toLowerCase()],
    ["uppercasing", z.string().max(9).toUpperCase()],
    ["normalising", z.string().max(9).normalize()],
  ])("reports a check that rewrites the value as it is read (%s)", (_name, rewriting) => {
    expect(problemsFor(rewriting)).toEqual([
      "rewrites the value as it is read (such as trimming spaces or changing capitals); use .regex() or .refine() with a message to refuse such text instead",
    ]);
  });

  it.each([
    ["text", z.coerce.string().max(9)],
    ["a number", z.coerce.number().max(9)],
    ["on/off", z.coerce.boolean()],
  ])("reports coercion into %s", (_name, coercing) => {
    expect(problemsFor(coercing)).toEqual([
      "converts other kinds of value into this one (coercion); use the plain kind, such as z.string() or z.number()",
    ]);
  });

  it("reports a rule with no message wherever it is attached", () => {
    const schema = z.strictObject({
      bare: field(
        z
          .string()
          .max(9)
          .refine((text) => text !== "x"),
        { label: "Bare", help: "B." },
      ),
      outer: field(z.string().max(9), { label: "Outer", help: "O.", start: "a" })
        .exactOptional()
        .refine((text) => text !== "x"),
    });
    expect(findFieldProblems(schema)).toEqual([
      {
        where: "bare",
        problem:
          "has a rule with no message of its own to show when it fails; use .refine() with a message",
      },
      {
        where: "outer",
        problem:
          "has a rule with no message of its own to show when it fails; use .refine() with a message",
      },
    ]);
  });

  it("reports a list longer than a path can address", () => {
    const item = field(z.string().max(5), { label: "One", help: "O.", start: "a" });
    const schema = z.strictObject({
      fine: field(z.array(item).max(100), { label: "Fine", help: "F." }),
      long: field(z.array(item).max(101), { label: "Long", help: "L." }),
    });
    expect(findFieldProblems(schema)).toEqual([
      {
        where: "long",
        problem: "allows more than 100 items, more than a path can address; use .max(100) or less",
      },
    ]);
  });
});

/**
 * The starting value of an optional child in the schemas below: a node with no
 * children. Their getters are typed as any schema, which hides the node's own type.
 */
const leafStart = { name: "a" } as never;

describe("schemas that nest too deeply", () => {
  // A schema that refers to itself, through a getter, as Zod's docs show.
  const node = z.strictObject({
    name: field(z.string().max(5), { label: "Name", help: "N." }),
    get child(): z.ZodType {
      return field(node, { label: "Child", help: "C.", start: leafStart }).exactOptional();
    },
  });

  it("are cut off by describeFields at the depth a path can reach", () => {
    const fields = describeFields(node);
    let depth = 0;
    let current = fields.find((entry) => entry.key === "child");
    while (current?.kind === "group") {
      depth += 1;
      current = current.fields?.find((entry) => entry.key === "child");
    }
    // Sixteen levels of groups; a field below them would need a path of 17 steps.
    expect(depth).toBe(16);
    expect(current?.kind).toBe("unsupported");
    expect(current?.path).toHaveLength(17);
  });

  it("are reported by findFieldProblems instead of exhausting the stack", () => {
    const problems = findFieldProblems(node);
    expect(problems.map((problem) => problem.where.split(".").slice(-1)[0])).toEqual([
      "name",
      "child",
    ]);
    for (const problem of problems) {
      expect(problem.problem).toBe(
        "nests more than 16 levels deep, further than a path can reach; use a flatter structure",
      );
      expect(problem.where.split(".")).toHaveLength(17);
    }
  });

  it("stop following a union that contains itself", () => {
    const looping = z.union([
      z.strictObject({ a: field(z.string().max(3), { label: "A", help: "A." }) }),
      z.strictObject({ b: field(z.string().max(3), { label: "B", help: "B." }) }),
    ]);
    // Make the union one of its own options: a cycle no schema-building call makes,
    // which only the depth cap on following unions can stop.
    (looping.def.options as unknown as z.ZodType[]).unshift(looping);
    const holder = z.strictObject({ value: field(looping, { label: "Value", help: "V." }) });
    expect(labelAlong(holder, ["value", "b"])).toMatchObject({ label: "B", exact: true });
    expect(labelAlong(holder, ["value", "c"])).toMatchObject({ label: "Value", exact: false });
  });

  it("are followed promptly by labelAlong and describeFieldAt when a union holds itself three times", () => {
    const looping = z.union([
      z.strictObject({ a: field(z.string().max(3), { label: "A", help: "A." }) }),
    ]);
    const options = looping.def.options as unknown as z.ZodType[];
    options.unshift(looping, looping, looping);
    const holder = z.strictObject({ value: field(looping, { label: "Value", help: "V." }) });
    const started = Date.now();
    expect(labelAlong(holder, ["value", "missing", "deeper"])).toMatchObject({
      label: "Value",
      exact: false,
    });
    expect(describeFieldAt(holder, ["value", "missing"])).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("are refused promptly when they refer to themselves several times", () => {
    const tree = z.strictObject({
      name: field(z.string().max(5), { label: "Name", help: "N." }),
      get left(): z.ZodType {
        return field(tree, { label: "Left", help: "L.", start: leafStart }).exactOptional();
      },
      get right(): z.ZodType {
        return field(tree, { label: "Right", help: "R.", start: leafStart }).exactOptional();
      },
      get middle(): z.ZodType {
        return field(tree, { label: "Middle", help: "M.", start: leafStart }).exactOptional();
      },
    });
    const started = Date.now();
    const problems = findFieldProblems(tree);
    const fields = describeFields(tree);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(problems).toContainEqual({
      where: "(the whole schema)",
      problem:
        "is too large: more than 1000 fields; use fewer fields, or split the content across sections",
    });
    expect(problems.length).toBeLessThanOrEqual(1001);
    const count = (entries: readonly { fields?: unknown[]; item?: unknown }[]): number =>
      entries.reduce(
        (total, entry) =>
          total + 1 + count((entry.fields ?? []) as { fields?: unknown[]; item?: unknown }[]),
        0,
      );
    // Past the budget each field still gets an entry, marked unsupported and not
    // followed: at most the siblings along the open path (16 levels of 4) more.
    expect(count(fields)).toBeLessThanOrEqual(1001 + 16 * 4);
  });

  it("still let a concrete path be described or labelled", () => {
    expect(labelAlong(node, ["child", "child", "name"])).toMatchObject({
      label: "Name",
      exact: true,
    });
    expect(describeFieldAt(node, ["child", "name"])?.kind).toBe("text");
  });
});
