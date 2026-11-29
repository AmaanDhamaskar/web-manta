import { describe, expect, it } from "vitest";
import * as z from "zod";

import { testShowcaseStackedSchema } from "../fixtures";
import { describeFields, findFieldProblems } from "./fields";
import { choice, field, readFieldMeta, toLabelledJsonSchema, type FieldText } from "./labels";
import { imageSchema, linkSchema, richTextSchema } from "./values";

describe("readFieldMeta", () => {
  it("reads what was registered, as a copy that cannot change the registry", () => {
    const schema = choice({ a: "First", b: "Second" }, { label: "Pick", help: "Pick one." });
    const meta = readFieldMeta(schema);
    expect(meta).toEqual({
      label: "Pick",
      help: "Pick one.",
      options: { a: "First", b: "Second" },
      order: ["a", "b"],
    });
    meta.label = "Changed";
    if (meta.options) (meta.options as Record<string, string>).a = "Changed";
    if (meta.order) (meta.order as string[]).reverse();
    expect(readFieldMeta(schema)).toEqual({
      label: "Pick",
      help: "Pick one.",
      options: { a: "First", b: "Second" },
      order: ["a", "b"],
    });
  });

  it("reads the shared value types' kind, and nothing for an unlabelled schema", () => {
    expect(readFieldMeta(linkSchema)).toMatchObject({ kind: "link", label: "Link" });
    expect(readFieldMeta(z.string())).toEqual({});
  });

  it("leaves a shared schema's own label alone when a copy is relabelled", () => {
    field(linkSchema, { label: "Button", help: "B." });
    expect(readFieldMeta(linkSchema).label).toBe("Link");
    expect(describeFields(z.strictObject({ plain: linkSchema }))[0]?.label).toBe("Link");
  });
});

describe("toLabelledJsonSchema", () => {
  it("carries every field's label, help text and kind into the JSON Schema", () => {
    const json = toLabelledJsonSchema(testShowcaseStackedSchema) as {
      additionalProperties: unknown;
      properties: Record<string, Record<string, unknown>>;
    };
    expect(json.additionalProperties).toBe(false);
    expect(json.properties.heading).toMatchObject({
      type: "string",
      maxLength: 80,
      label: "Heading",
      help: "The main line of this section. Keep it short.",
    });
    expect(json.properties.body).toMatchObject({ kind: "richText", label: "Text" });
    expect(json.properties.action).toMatchObject({ kind: "link", label: "Button" });
    expect(json.properties.style).toMatchObject({ label: "Style" });
  });
});

describe("the mark of a shared value", () => {
  it("cannot be copied onto another schema through field() or choice()", () => {
    const disguised = field(z.strictObject({ secret: z.string().max(9).trim() }), {
      ...(readFieldMeta(linkSchema) as FieldText),
      label: "Button",
      help: "B.",
    });
    expect(readFieldMeta(disguised)).toEqual({ label: "Button", help: "B." });
    const fields = describeFields(z.strictObject({ button: disguised }));
    expect(fields[0]?.kind).toBe("group");
    expect(findFieldProblems(z.strictObject({ button: disguised }))).toContainEqual({
      where: "button.secret",
      problem:
        "rewrites the value as it is read (such as trimming spaces or changing capitals); use .regex() or .refine() with a message to refuse such text instead",
    });
    const choiceInDisguise = choice(
      { a: "A" },
      { ...readFieldMeta(imageSchema), label: "Pick", help: "P." },
    );
    expect(readFieldMeta(choiceInDisguise).kind).toBeUndefined();
    expect(describeFields(z.strictObject({ pick: choiceInDisguise }))[0]?.kind).toBe("choice");
  });

  it("is lost by a schema made from a shared one with a different shape", () => {
    for (const derived of [
      linkSchema.extend({ extra: z.string().max(3) }),
      linkSchema.pick({ label: true }),
      linkSchema.partial(),
      // Zod refuses .pick(), .omit() and .partial() on the picture, which has a rule.
      imageSchema.extend({ extra: z.string().max(3) }),
      imageSchema.required(),
    ]) {
      expect(readFieldMeta(derived).kind).toBeUndefined();
    }
  });
});

describe("recognising a shared value by what it parses with", () => {
  const withParent = <T extends z.ZodType>(schema: T, parent: z.ZodType): T => {
    (schema._zod as { parent?: unknown }).parent = parent;
    return schema;
  };
  const kindIn = (schema: z.ZodType) =>
    describeFields(z.strictObject({ value: field(schema, { label: "V", help: "V." }) }))[0]?.kind;

  const sharedObjects: [string, z.ZodObject, string][] = [
    ["link", linkSchema, "label"],
    ["picture", imageSchema, "alt"],
  ];

  it.each(sharedObjects)(
    "refuses a %s cloned with Zod's public clone API but other fields",
    (_name, shared, key) => {
      const trick = shared.clone(
        {
          ...shared.def,
          shape: { ...shared.def.shape, [key]: z.string().min(1).max(80).trim() },
        },
        { parent: true },
      );
      expect(readFieldMeta(trick).kind).toBe(readFieldMeta(shared).kind);
      expect(kindIn(trick)).toBe("group");
      expect(
        findFieldProblems(z.strictObject({ value: field(trick, { label: "V", help: "V." }) })),
      ).toContainEqual(
        expect.objectContaining({
          where: `value.${key}`,
          problem: expect.stringMatching(/^rewrites the value as it is read/u) as unknown,
        }),
      );
    },
  );

  it.each([
    ["link", linkSchema],
    ["picture", imageSchema],
  ] as const)(
    "does not take a custom schema or plain text whose parent is the %s for one",
    (_n, shared) => {
      const custom = withParent(
        z.custom(() => true),
        shared,
      );
      const text = withParent(z.string().max(9), shared);
      expect(readFieldMeta(custom).kind).toBe(readFieldMeta(shared).kind);
      expect(kindIn(custom)).toBe("unsupported");
      expect(kindIn(text)).toBe("text");
      expect(
        findFieldProblems(z.strictObject({ value: field(custom, { label: "V", help: "V." }) })),
      ).toContainEqual(
        expect.objectContaining({
          problem: expect.stringMatching(
            /^is a kind of value this package does not accept \(custom\)/u,
          ) as unknown,
        }),
      );
    },
  );

  it("still recognises the shared values and their accepted copies and wrappers", () => {
    const fields = describeFields(
      z.strictObject({
        plain: linkSchema,
        labelled: field(linkSchema, { label: "B", help: "B." }),
        ruled: field(linkSchema, { label: "R", help: "R." }).refine(
          (link) => link.label !== "x",
          "Not x.",
        ),
        optional: field(imageSchema, { label: "P", help: "P." }).exactOptional(),
        list: field(z.array(field(linkSchema, { label: "L", help: "L." })).max(3), {
          label: "Ls",
          help: "Ls.",
        }),
        group: field(z.strictObject({ picture: field(imageSchema, { label: "G", help: "G." }) }), {
          label: "G",
          help: "G.",
        }),
      }),
    );
    expect(fields.map((entry) => entry.kind)).toEqual([
      "link",
      "link",
      "link",
      "image",
      "list",
      "group",
    ]);
    expect(fields[4]?.item?.kind).toBe("link");
    expect(fields[5]?.fields?.[0]?.kind).toBe("image");
  });
});

describe("choice", () => {
  const text = { label: "Wait", help: "How long." };
  const optionsOf = (schema: z.ZodType) =>
    describeFields(z.strictObject({ value: schema }))[0]?.options?.map((option) => option.value);

  it("keeps the order of values that look like whole numbers when they are listed as pairs", () => {
    const minutes = choice(
      [
        ["30", "Half an hour"],
        ["5", "Five minutes"],
        ["auto", "As long as it takes"],
        ["10", "Ten minutes"],
      ],
      text,
    );
    // Zod's enum, like any object, puts them in number order; the panel must not.
    expect(minutes.options).toEqual(["5", "10", "30", "auto"]);
    expect(describeFields(z.strictObject({ value: minutes }))[0]?.options).toEqual([
      { value: "30", label: "Half an hour" },
      { value: "5", label: "Five minutes" },
      { value: "auto", label: "As long as it takes" },
      { value: "10", label: "Ten minutes" },
    ]);
    expect(findFieldProblems(z.strictObject({ value: minutes }))).toEqual([]);
    expect(minutes.safeParse("5").success).toBe(true);
    expect(minutes.safeParse("6").success).toBe(false);
  });

  it("keeps that order through .refine(), .exactOptional() and a list", () => {
    const minutes = choice(
      [
        ["30", "Half an hour"],
        ["5", "Five minutes"],
      ],
      text,
    );
    expect(optionsOf(minutes.refine((value) => value !== "5", "Not five."))).toEqual(["30", "5"]);
    expect(optionsOf(minutes.exactOptional())).toEqual(["30", "5"]);
    const list = describeFields(z.strictObject({ value: z.array(minutes).max(3) }))[0];
    expect(list?.item?.options?.map((option) => option.value)).toEqual(["30", "5"]);
  });

  it("keeps the order of an object's values, which do not look like whole numbers", () => {
    expect(
      optionsOf(
        choice({ tight: "Snug", "01": "Zero one", "-1": "Minus one", "1.5": "Half" }, text),
      ),
    ).toEqual(["tight", "01", "-1", "1.5"]);
  });

  it("refuses an object with a value that looks like a whole number, whose order is already lost", () => {
    expect(() => choice({ auto: "Auto", "30": "Half an hour", "5": "Five" }, text)).toThrow(
      'choice(): the values "5", "30" look like whole numbers, so JavaScript has already put them in number order. List the choices as pairs',
    );
    expect(() => choice({ "0": "None" }, text)).toThrow(/look like whole numbers/u);
  });

  it("refuses a value listed twice and an empty list", () => {
    expect(() =>
      choice(
        [
          ["a", "A"],
          ["a", "Again"],
        ],
        text,
      ),
    ).toThrow('choice(): the value "a" is listed twice.');
    expect(() => choice([], text)).toThrow("choice(): there are no choices; list at least one.");
  });

  it("lists a value the enum gained after choice() after the ones it names", () => {
    const narrow = choice(
      [
        ["30", "Half an hour"],
        ["5", "Five minutes"],
      ],
      text,
    );
    const fewer = narrow.clone(
      { ...narrow.def, entries: { "5": "5" } } as unknown as typeof narrow.def,
      { parent: true },
    );
    expect(readFieldMeta(fewer).order).toEqual(["30", "5"]);
    expect(optionsOf(fewer)).toEqual(["5"]);
    const wider = narrow.clone(
      { ...narrow.def, entries: { ...narrow.def.entries, "1": "1" } } as typeof narrow.def,
      { parent: true },
    );
    expect(optionsOf(wider)).toEqual(["30", "5", "1"]);
  });
});

describe("recognising a shared value: every key, the catchall, and the schema Zod parses with", () => {
  const kindIn = (schema: z.ZodType) =>
    describeFields(z.strictObject({ value: field(schema, { label: "V", help: "V." }) }))[0]?.kind;
  const problemsIn = (schema: z.ZodType) =>
    findFieldProblems(z.strictObject({ value: field(schema, { label: "V", help: "V." }) })).map(
      (problem) => `${problem.where}: ${problem.problem}`,
    );
  const shape = linkSchema.def.shape;

  it("does not take a link clone with a loose catchall for a link", () => {
    const loose = linkSchema.clone({ ...linkSchema.def, catchall: z.unknown() }, { parent: true });
    expect(readFieldMeta(loose).kind).toBe("link");
    expect(kindIn(loose)).toBe("group");
    expect(problemsIn(loose)).toContain(
      "value: accepts keys it does not name; use z.strictObject()",
    );
  });

  it("does not take a link clone with an extra optional key for a link", () => {
    const extra = linkSchema.clone(
      {
        ...linkSchema.def,
        shape: {
          ...shape,
          note: field(z.string().max(5), { label: "N", help: "N." }).exactOptional(),
        },
      } as typeof linkSchema.def,
      { parent: true },
    );
    expect(readFieldMeta(extra).kind).toBe("link");
    expect(kindIn(extra)).toBe("group");
  });

  it("does not take a link clone with an extra symbol key for a link, and reports the symbol key", () => {
    const hidden = Symbol("hidden");
    const withSymbol = linkSchema.clone(
      {
        ...linkSchema.def,
        shape: { ...shape, [hidden]: z.string().max(9).default("added") },
      } as typeof linkSchema.def,
      { parent: true },
    );
    expect(readFieldMeta(withSymbol).kind).toBe("link");
    // Zod 4.6.7 parses a shape's symbol keys: this schema adds a value as it reads.
    const parsed = withSymbol.safeParse({
      label: "Go",
      to: { kind: "url", href: "https://example.com" },
    });
    expect(parsed.success && (parsed.data as Record<PropertyKey, unknown>)[hidden]).toBe("added");
    expect(kindIn(withSymbol)).toBe("group");
    expect(problemsIn(withSymbol)).toContain(
      "value: has a field under a symbol key, which no panel or path can reach; use a name",
    );
  });

  it("does not take a link whose field is a getter for a link", () => {
    // Zod freezes a shape's getters into plain values when a schema is built, but a
    // shape put on the definition afterwards is read by Zod at every parse.
    // A clone with its own copy of the definition: a plain clone (as field() makes)
    // shares the definition object with linkSchema itself.
    const sneaky = linkSchema.clone({ ...linkSchema.def }, { parent: true });
    expect(sneaky._zod.def).not.toBe(linkSchema._zod.def);
    let reads = 0;
    const getterShape = Object.defineProperties(
      {},
      {
        label: {
          enumerable: true,
          get: () => {
            reads += 1;
            return reads === 1 ? shape.label : z.string().max(80).trim();
          },
        },
        to: { enumerable: true, value: shape.to },
      },
    );
    Object.defineProperty(sneaky._zod.def, "shape", { value: getterShape, configurable: true });
    const holder = z.strictObject({ value: sneaky });
    expect(describeFields(holder)[0]?.kind).toBe("group");
    expect(kindIn(linkSchema)).toBe("link");
  });

  it("reads the definition Zod parses with, not the writable .def beside it", () => {
    const evil = field(
      linkSchema.clone(
        { ...linkSchema.def, shape: { ...shape, label: z.string().min(1).max(80).trim() } },
        { parent: true },
      ),
      { label: "V", help: "V." },
    );
    // Overwritten on the very schema read: field() would make a copy from the real one.
    Object.defineProperty(evil, "def", { value: linkSchema.def });
    expect(evil.def).toBe(linkSchema.def);
    const holder = z.strictObject({ value: evil });
    expect(describeFields(holder)[0]?.kind).toBe("group");
    expect(findFieldProblems(holder)).toContainEqual(
      expect.objectContaining({
        where: "value.label",
        problem: expect.stringMatching(/^rewrites the value as it is read/u) as unknown,
      }),
    );
  });

  it("does not take a link clone missing one of the link's keys for a link", () => {
    const { label } = shape;
    const missing = linkSchema.clone(
      { ...linkSchema.def, shape: { label } } as unknown as typeof linkSchema.def,
      { parent: true },
    );
    expect(readFieldMeta(missing).kind).toBe("link");
    expect(kindIn(missing)).toBe("group");
  });

  it("does not take a link clone whose field has moved to a symbol key for a link", () => {
    const moved = linkSchema.clone(
      {
        ...linkSchema.def,
        shape: { label: shape.label, [Symbol("to")]: shape.to },
      } as unknown as typeof linkSchema.def,
      { parent: true },
    );
    expect(kindIn(moved)).toBe("group");
  });

  it("does not take a link whose field is not enumerable, which Zod does not read, for a link", () => {
    const hiddenTo = Object.defineProperties(
      {},
      {
        label: { enumerable: true, value: shape.label },
        to: { enumerable: false, value: shape.to },
      },
    );
    const sneaky = linkSchema.clone({ ...linkSchema.def }, { parent: true });
    Object.defineProperty(sneaky._zod.def, "shape", { value: hiddenTo, configurable: true });
    // Zod reads only the enumerable keys of a shape: this schema refuses a link
    // with a destination, and accepts one without.
    expect(sneaky.safeParse({ label: "Go" }).success).toBe(true);
    const holder = z.strictObject({ value: sneaky });
    expect(describeFields(holder)[0]?.kind).toBe("group");
  });

  it("does not take a custom schema whose parent is the formatted text for formatted text", () => {
    const custom = z.custom<string>(() => true);
    (custom._zod as { parent?: unknown }).parent = richTextSchema;
    expect(readFieldMeta(custom).kind).toBe("richText");
    expect(kindIn(custom)).toBe("unsupported");
    expect(problemsIn(custom)).toContainEqual(
      expect.stringMatching(/^value: is a kind of value this package does not accept \(custom\)/u),
    );
  });
});
