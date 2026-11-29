import { describe, expect, it } from "vitest";
import * as z from "zod";

import { testShowcaseStackedSchema } from "../fixtures";
import { describeFields, findFieldProblems } from "./fields";
import { choice, field, readFieldMeta, toLabelledJsonSchema } from "./labels";
import { imageSchema, linkSchema } from "./values";

describe("readFieldMeta", () => {
  it("reads what was registered, as a copy that cannot change the registry", () => {
    const schema = choice({ a: "First", b: "Second" }, { label: "Pick", help: "Pick one." });
    const meta = readFieldMeta(schema);
    expect(meta).toEqual({
      label: "Pick",
      help: "Pick one.",
      options: { a: "First", b: "Second" },
    });
    meta.label = "Changed";
    if (meta.options) (meta.options as Record<string, string>).a = "Changed";
    expect(readFieldMeta(schema)).toEqual({
      label: "Pick",
      help: "Pick one.",
      options: { a: "First", b: "Second" },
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
      ...readFieldMeta(linkSchema),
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
      imageSchema.partial(),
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
