import { describe, expect, it } from "vitest";
import * as z from "zod";

import {
  testBaseboardSchema,
  testBlocks,
  testMastheadSchema,
  testShowcaseSplitSchema,
  testShowcaseStackedSchema,
} from "../fixtures";
import {
  describeFieldAt,
  describeFields,
  findFieldProblems,
  labelAlong,
  ownLimitAt,
  startingValueAt,
} from "./fields";
import { choice, field } from "./labels";
import type { Path } from "./path";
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

  it("follow a list only by a position that is a whole number, not negative", () => {
    const item = { title: "New item", detail: "", tags: [] };
    for (const position of [0, 3, 100, 101]) {
      expect(startingValueAt(testShowcaseStackedSchema, ["items", position])).toEqual({
        found: true,
        value: item,
      });
      expect(describeFieldAt(testShowcaseStackedSchema, ["items", position])?.label).toBe("Item");
      expect(labelAlong(testShowcaseStackedSchema, ["items", position, "title"])).toMatchObject({
        label: "Item name",
        exact: true,
      });
    }
    // Anything else leads nowhere: the readers stop at the list, as they do at a
    // property name the list does not have.
    for (const position of [-1, 1.5, null, Number.NaN, Infinity, -Infinity, "0"]) {
      const at = ["items", position] as unknown as Path;
      const below = ["items", position, "title"] as unknown as Path;
      expect(startingValueAt(testShowcaseStackedSchema, at), String(position)).toEqual({
        found: false,
      });
      expect(describeFieldAt(testShowcaseStackedSchema, at), String(position)).toBeUndefined();
      expect(describeFieldAt(testShowcaseStackedSchema, below), String(position)).toBeUndefined();
      expect(labelAlong(testShowcaseStackedSchema, below), String(position)).toMatchObject({
        label: "Items",
        exact: false,
      });
    }
    // A site's own lists hold more than a path can address, and are still followed.
    expect(labelAlong(siteSchema, ["unconfirmed", 300, "reason"])).toMatchObject({
      exact: true,
    });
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

  const whenReason =
    "has a check with a when option that is not Zod's own for that check, which can stop it from running or make reading fail; use the same check without its when option";
  const never = () => false;
  /**
   * Options holding a `when`. Zod 4.6.7 types it only on `.refine()`, but every
   * check keeps whatever options it is given, and runs its `when`, so JavaScript
   * or a cast reaches it.
   */
  const withWhen = (when: unknown) => ({ when }) as unknown as { abort?: boolean };
  /** A rule's options: a message and a `when`. */
  const ruleWith = (when: unknown) => ({ message: "No.", when }) as unknown as { message: string };
  /** The `when` Zod gives its length checks, read off one, as an author could. */
  const lengthWhen: unknown = z.string().max(1)._zod.def.checks?.[0]?._zod.def.when;
  const labelled = (schema: z.ZodType) => field(schema, { label: "A", help: "A." });
  /** A check given its own `when`: each kind the allow-list accepts, and a rule. */
  const whenRows: [string, z.ZodType, string[]][] = [
    ["a text limit with its own when", z.string().max(5, withWhen(never)), [whenReason]],
    ["a text minimum with its own when", z.string().max(5).min(1, withWhen(never)), [whenReason]],
    ["a fixed text length with its own when", z.string().length(4, withWhen(never)), [whenReason]],
    [
      "a pattern with its own when",
      z.string().max(5).regex(/^a+$/u, withWhen(never)),
      [whenReason],
    ],
    ["a number bound with its own when", z.number().min(0).max(9, withWhen(never)), [whenReason]],
    [
      "a whole-number check with its own when",
      z.number().min(0).max(9).int(withWhen(never)),
      [whenReason],
    ],
    ["a whole number with its own when", z.int(withWhen(never)).min(0).max(9), [whenReason]],
    ["a step with its own when", z.number().min(0).max(9).step(2, withWhen(never)), [whenReason]],
    [
      "a list limit with its own when",
      z.array(field(z.boolean(), { label: "I", help: "I.", start: false })).max(3, withWhen(never)),
      [whenReason],
    ],
    [
      "a rule with a message and its own when",
      z
        .string()
        .max(5)
        .refine((text) => text !== "x", { message: "Not x.", when: never }),
      [whenReason],
    ],
    [
      "a rule with its own when added onto the shared link value",
      field(linkSchema, { label: "Button", help: "B." }).refine(() => true, {
        message: "No.",
        when: never,
      }),
      [whenReason],
    ],
    [
      "a limit with its own when added onto the shared web address value",
      webAddressSchema.max(500, withWhen(never)),
      [whenReason],
    ],
    [
      "formatted text with a limit of its own when",
      richTextSchema.max(300, withWhen(never)),
      [whenReason],
    ],
    // Zod's own length `when`, copied onto a check Zod does not give it to, where
    // the value has no length (a number, on/off, a group, a picture, a link): the
    // check never runs.
    [
      "a number limit with Zod's length when",
      z.number().min(0).max(9, withWhen(lengthWhen)),
      [whenReason],
    ],
    [
      "a number minimum with Zod's length when",
      z.number().max(9).min(0, withWhen(lengthWhen)),
      [whenReason],
    ],
    [
      "a whole-number check with Zod's length when",
      z.number().min(0).max(9).int(withWhen(lengthWhen)),
      [whenReason],
    ],
    [
      "a whole number with Zod's length when",
      z.int(withWhen(lengthWhen)).min(0).max(9),
      [whenReason],
    ],
    [
      "a step with Zod's length when",
      z.number().min(0).max(9).step(2, withWhen(lengthWhen)),
      [whenReason],
    ],
    [
      "a rule on on/off with Zod's length when",
      z.boolean().refine((on) => on, ruleWith(lengthWhen)),
      [whenReason],
    ],
    [
      "a rule on a group with Zod's length when",
      z.strictObject({ a: labelled(z.boolean()) }).refine((group) => group.a, ruleWith(lengthWhen)),
      [whenReason],
    ],
    [
      "a rule on the shared picture with Zod's length when",
      imageSchema.refine((picture) => picture.alt !== "x", ruleWith(lengthWhen)),
      [whenReason],
    ],
    [
      "a rule on the shared link with Zod's length when",
      linkSchema.refine((link) => link.label !== "x", ruleWith(lengthWhen)),
      [whenReason],
    ],
    // On text and lists the value has a length, so a pattern or a rule given Zod's
    // length `when` still runs; it is refused only because that `when` is not
    // Zod's own for a pattern or a rule.
    [
      "a pattern with Zod's length when",
      z.string().max(5).regex(/^a+$/u, withWhen(lengthWhen)),
      [whenReason],
    ],
    [
      "a rule on text with Zod's length when",
      z
        .string()
        .max(5)
        .refine((text) => text !== "x", ruleWith(lengthWhen)),
      [whenReason],
    ],
    [
      "a rule on a list with Zod's length when",
      z
        .array(field(z.boolean(), { label: "I", help: "I.", start: false }))
        .max(3)
        .refine((items) => items.length !== 2, ruleWith(lengthWhen)),
      [whenReason],
    ],
    // A truthy when that is not a function: Zod calls it, and reading fails.
    ...[true, 1, "yes", {}].flatMap((when): [string, z.ZodType, string[]][] => [
      [
        `a text limit with the when ${JSON.stringify(when)}`,
        z.string().max(5, withWhen(when)),
        [whenReason],
      ],
      [
        `a pattern with the when ${JSON.stringify(when)}`,
        z.string().max(5).regex(/a/u, withWhen(when)),
        [whenReason],
      ],
      [
        `a number limit with the when ${JSON.stringify(when)}`,
        z.number().min(0).max(9, withWhen(when)),
        [whenReason],
      ],
      [
        `a rule with the when ${JSON.stringify(when)}`,
        z
          .string()
          .max(5)
          .refine((text) => text !== "x", ruleWith(when)),
        [whenReason],
      ],
    ]),
    // A falsy when on a list's length check. On a leading .max() or .length() Zod
    // calls it before reading a list longer than the limit, and reading fails; on
    // a .min() it never does, but every length check of a list is refused alike.
    ...[false, 0, "", Number.NaN].flatMap((when): [string, z.ZodType, string[]][] => {
      const name = typeof when === "string" ? JSON.stringify(when) : String(when);
      const list = z.array(field(z.boolean(), { label: "I", help: "I.", start: false }));
      return [
        [`a list limit with the when ${name}`, list.max(3, withWhen(when)), [whenReason]],
        [`a fixed list length with the when ${name}`, list.length(2, withWhen(when)), [whenReason]],
        [
          `a fixed list length after a limit with the when ${name}`,
          list.max(5).length(2, withWhen(when)),
          [whenReason],
        ],
        [`a list minimum with the when ${name}`, list.max(3).min(1, withWhen(when)), [whenReason]],
      ];
    }),
  ];

  const refusedCheck = (name: string) =>
    `uses a check this package does not accept (${name}), which may change what was written; use .min(), .max(), .length(), .regex(), or .refine() with a message`;
  const listOf = () => z.array(field(z.boolean(), { label: "I", help: "I.", start: false }));
  /**
   * A size check, typed by Zod for values with a size only, put on another kind
   * as JavaScript or a cast can.
   */
  const sized = <T>(check: z.core.$ZodCheck<never>) => check as unknown as z.core.$ZodCheck<T>;
  /** A size check, which Zod gives a `when` of its own and this package does not accept on any kind. */
  const sizeRows: [string, z.ZodType, string[]][] = [
    [
      "a size limit on text",
      z
        .string()
        .max(9)
        .check(sized<string>(z.maxSize(3))),
      [refusedCheck("max_size")],
    ],
    [
      "a size minimum on text",
      z
        .string()
        .max(9)
        .check(sized<string>(z.minSize(1))),
      [refusedCheck("min_size")],
    ],
    [
      "a fixed size on text",
      z
        .string()
        .max(9)
        .check(sized<string>(z.size(2))),
      [refusedCheck("size_equals")],
    ],
    [
      "a size limit on a list",
      listOf()
        .max(3)
        .check(sized<boolean[]>(z.maxSize(2))),
      [refusedCheck("max_size")],
    ],
    [
      "a size limit on a number",
      z
        .number()
        .max(3)
        .check(sized<number>(z.maxSize(2))),
      [refusedCheck("max_size")],
    ],
  ];

  const textLimit = (method: string, shown: string) =>
    `has a limit in ${method} of ${shown}, which is not a whole number from 0 to 9007199254740991; use ${method} with a whole number of characters`;
  const listLimit = (method: string, shown: string) =>
    `has a limit in ${method} of ${shown}, which is not a whole number from 0 to 9007199254740991; use ${method} with a whole number of items, no more than 100`;
  /** A length limit that is not a whole number from 0 to Number.MAX_SAFE_INTEGER. */
  const limitRows: [string, z.ZodType, string[]][] = [
    ["a text limit of Infinity", z.string().max(Infinity), [textLimit(".max()", "Infinity")]],
    ["a text limit too large to be exact", z.string().max(1e308), [textLimit(".max()", "1e+308")]],
    [
      "a text limit just past the safe whole numbers",
      z.string().max(2 ** 53),
      [textLimit(".max()", "9007199254740992")],
    ],
    ["a text limit that is not whole", z.string().max(2.5), [textLimit(".max()", "2.5")]],
    ["a negative text limit", z.string().max(-1), [textLimit(".max()", "-1")]],
    ["a text limit of NaN", z.string().max(9).max(Number.NaN), [textLimit(".max()", "NaN")]],
    ["a text minimum that is not whole", z.string().max(9).min(0.5), [textLimit(".min()", "0.5")]],
    [
      "a text minimum of Infinity",
      z.string().max(9).min(Infinity),
      [textLimit(".min()", "Infinity")],
    ],
    [
      "a fixed text length that is not whole",
      z.string().length(2.5),
      [textLimit(".length()", "2.5")],
    ],
    [
      "a text limit that is a bigint",
      z.string().max(5n as unknown as number),
      [
        "has a limit in .max() that is the bigint 5n, not a number; use .max() with a whole number of characters",
      ],
    ],
    [
      "a text limit that is text",
      z.string().max("5" as unknown as number),
      [
        'has a limit in .max() that is the text "5", not a number; use .max() with a whole number of characters',
      ],
    ],
    [
      "a list minimum that is missing",
      listOf()
        .max(3)
        .min(undefined as unknown as number),
      [
        "has a limit in .min() that is missing, not a number; use .min() with a whole number of items, no more than 100",
      ],
    ],
    [
      "formatted text with a limit of Infinity",
      richTextSchema.max(Infinity),
      [textLimit(".max()", "Infinity")],
    ],
    ["a list limit of Infinity", listOf().max(Infinity), [listLimit(".max()", "Infinity")]],
    ["a list limit too large to be exact", listOf().max(1e308), [listLimit(".max()", "1e+308")]],
    ["a list limit that is not whole", listOf().max(2.5), [listLimit(".max()", "2.5")]],
    ["a list limit of NaN", listOf().max(Number.NaN), [listLimit(".max()", "NaN")]],
    ["a negative list minimum", listOf().max(3).min(-1), [listLimit(".min()", "-1")]],
    [
      "a fixed list length of Infinity",
      listOf().max(3).length(Infinity),
      [listLimit(".length()", "Infinity")],
    ],
  ];
  /**
   * A list limit that cannot be used, on a check whose when is refused too: both
   * reasons, and not the one about more than 100 items, which the limit replaces.
   */
  const whenAndLimitRows: [string, z.ZodType, string[]][] = [
    [
      "a list limit of Infinity with its own when",
      listOf().max(Infinity, withWhen(never)),
      [whenReason, listLimit(".max()", "Infinity")],
    ],
    [
      "a list limit too large to be exact with a falsy when",
      listOf().max(1e21, withWhen(false)),
      [whenReason, listLimit(".max()", "1e+21")],
    ],
    [
      "a list limit just past the safe whole numbers with the when true",
      listOf().max(2 ** 53, withWhen(true)),
      [whenReason, listLimit(".max()", "9007199254740992")],
    ],
    [
      "a text limit of Infinity with its own when",
      z.string().max(Infinity, withWhen(never)),
      [whenReason, textLimit(".max()", "Infinity")],
    ],
  ];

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
    ...whenRows,
    ...sizeRows,
    ...limitRows,
    ...whenAndLimitRows,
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

  // The kind of a check is judged before its when, and a limit that cannot be
  // used is reported once, with its check: each of these gives that reason alone.
  it.each([...sizeRows, ...limitRows, ...whenAndLimitRows])(
    "gives exactly the true reasons for %s",
    (_name, schema, expected) => {
      expect(problemsFor(schema)).toEqual(expected);
    },
  );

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
    ["text with the largest limit that is a safe whole number", z.string().max(2 ** 53 - 1)],
    ["text with a limit of nothing", z.string().max(0)],
    ["text with a whole-number minimum and fixed length", z.string().min(0).length(3)],
    [
      "a list with whole-number limits",
      z
        .array(field(z.boolean(), { label: "I", help: "I.", start: false }))
        .min(0)
        .max(100)
        .length(2),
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
      "has a check with a when option that is not Zod's own",
      "has a limit in",
    ]) {
      expect(
        [...reasons].some((reason) => reason.startsWith(start)),
        start,
      ).toBe(true);
    }
    for (const reason of reasons) expect(reason, reason).toMatch(/[;,] (?:otherwise )?use /u);
  });

  it("refuses a limit with its own when, which would let any length through", () => {
    const unlimited = z.string().max(5, withWhen(never));
    // The hole itself: Zod skips the limit, so a thousand characters pass.
    expect(unlimited.safeParse("x".repeat(1000)).success).toBe(true);
    expect(problemsFor(unlimited)).toEqual([whenReason]);
  });

  it("accepts the checks Zod builds with a when of its own, and only Zod's", () => {
    // In Zod 4.6.7 the length checks carry Zod's own when, one function for all;
    // the other accepted checks carry none.
    const carrying = (schema: z.ZodType) =>
      (schema._zod.def.checks ?? []).flatMap((check) => {
        const { check: name, when } = check._zod.def as { check?: string; when?: unknown };
        return when === undefined ? [] : [name];
      });
    expect(
      carrying(
        z
          .string()
          .min(1)
          .max(5)
          .length(3)
          .regex(/a/u)
          .refine(() => true, "Ok."),
      ),
    ).toEqual(["min_length", "max_length", "length_equals"]);
    expect(carrying(z.number().min(0).max(9).int().step(1))).toEqual([]);
    expect(carrying(z.array(z.boolean()).min(1).max(3).length(2))).toEqual([
      "min_length",
      "max_length",
      "length_equals",
    ]);
    expect(carrying(imageSchema)).toEqual([]);
    expect(carrying(webAddressSchema)).toEqual(["max_length"]);
    expect(carrying(emailAddressSchema)).toEqual(["max_length"]);
    expect(carrying(richTextSchema.max(9))).toEqual(["max_length", "max_length"]);
    expect(carrying(z.string().max(9).max(5, withWhen(never)))).toEqual([
      "max_length",
      "max_length",
    ]);
    // Zod's length when copied onto another length check is what Zod builds by
    // default, and runs as Zod's would: text and lists always have a length.
    expect(problemsFor(z.string().max(5, withWhen(lengthWhen)))).toEqual([]);
    expect(problemsFor(z.string().max(5).min(1, withWhen(lengthWhen)))).toEqual([]);
    expect(problemsFor(z.string().length(3, withWhen(lengthWhen)))).toEqual([]);
    const list = z.array(field(z.boolean(), { label: "I", help: "I.", start: false }));
    expect(problemsFor(list.max(3, withWhen(lengthWhen)))).toEqual([]);
    expect(list.max(3, withWhen(lengthWhen)).safeParse([true, true, true, true]).success).toBe(
      false,
    );
  });

  it("refuses Zod's length when on a number's limit, which would let any number through", () => {
    const unlimited = z.number().min(0).max(9, withWhen(lengthWhen));
    expect(unlimited.safeParse(1e9).success).toBe(true);
    expect(problemsFor(unlimited)).toEqual([whenReason]);
  });

  it("accepts a falsy when where Zod ignores it, and runs the check as if it had none", () => {
    for (const when of [null, false, 0, "", Number.NaN]) {
      const name = typeof when === "string" ? JSON.stringify(when) : String(when);
      const rule = z
        .string()
        .max(5)
        .refine((text) => text !== "x", ruleWith(when));
      const pattern = z.string().max(5).regex(/^a+$/u, withWhen(when));
      const bound = z.number().min(0).max(9, withWhen(when));
      const text = z.string().max(5, withWhen(when));
      for (const schema of [rule, pattern, bound, text]) {
        expect(problemsFor(schema), name).toEqual([]);
      }
      expect(rule.safeParse("x").success, name).toBe(false);
      expect(pattern.safeParse("b").success, name).toBe(false);
      expect(bound.safeParse(10).success, name).toBe(false);
      expect(text.safeParse("abcdef").success, name).toBe(false);
    }
    // On a list's limit Zod replaces null with its own when, as if none were given.
    const list = z.array(field(z.boolean(), { label: "I", help: "I.", start: false }));
    expect(problemsFor(list.max(3, withWhen(null)))).toEqual([]);
    // Any other falsy when there is called, and reading a long list fails: on a
    // leading .max() or .length(), but not on a .min(), which is refused all the same.
    const four = [true, true, true, true];
    expect(() => list.max(3, withWhen(false)).safeParse(four)).toThrow();
    expect(() => list.length(3, withWhen(false)).safeParse(four)).toThrow();
    expect(() => list.max(5).length(2, withWhen(false)).safeParse([true, true, true])).toThrow();
    expect(list.max(3).min(1, withWhen(false)).safeParse([]).success).toBe(false);
    expect(problemsFor(list.max(3).min(1, withWhen(false)))).toEqual([whenReason]);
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

describe("the field's own limit, only where the field is certain", () => {
  /** The tightest upper limit of the field at `path`, when it carries the limit 9 that an issue reported. */
  const upper = (schema: z.ZodType, value: unknown, path: readonly (string | number)[]) =>
    ownLimitAt(schema, value, path, "upper", "value", { value: 9, inclusive: true })?.value;
  /** A number field that carries 9 and a tighter 5 beside it. */
  const tight = () => z.int().max(9).max(5);

  it.each([
    ["a group's own field", z.strictObject({ n: tight() }), { n: 10 }, ["n"], 5],
    // A record's entry is the record's value schema, whatever its key.
    [
      "a record's entry",
      z.strictObject({ r: z.record(z.string(), tight()) }),
      { r: { a: 10 } },
      ["r", "a"],
      5,
    ],
    // Through a plain union, the one option that has the field while every other certainly does not.
    [
      "one option of a union",
      z.union([z.strictObject({ n: tight() }), z.strictObject({ m: z.int() })]),
      { n: 10 },
      ["n"],
      5,
    ],
  ] as const)("names it for %s", (_name, schema, value, path, limit) => {
    expect(upper(schema, value, path)).toBe(limit);
  });

  it("names none once the lookup's budget is used up: a plain union of more than 1,000 options", () => {
    // The first option carries 9 and 5; the last, which the value was read with,
    // only 9. The options between certainly hold no such field, but past the
    // budget (1,000 steps, as for every reader) the lookup cannot tell, so it
    // makes no guess: counting the options it never reached as certainly absent
    // would name the first option's 5.
    const between = Array.from({ length: 999 }, (_, index) =>
      z.strictObject({ [`k${index}`]: z.int() }),
    );
    const wide = z.union([
      z.strictObject({ n: tight() }),
      ...between,
      z.strictObject({ n: z.int().max(9) }),
    ]);
    expect(upper(wide, { n: 10 }, ["n"])).toBeUndefined();
    // The same union with the last option taken away is within the budget.
    const fits = z.union([z.strictObject({ n: tight() }), ...between.slice(0, 990)]);
    expect(upper(fits, { n: 10 }, ["n"])).toBe(5);
  });

  it("names none past the depth to which unions are followed", () => {
    // Unions inside unions, 17 deep, around a group whose field carries only 9.
    let deep: z.ZodType = z.strictObject({ n: z.int().max(9) });
    for (let level = 0; level < 17; level += 1)
      deep = z.union([deep, z.strictObject({ m: z.int() })]);
    // Beside it, an option that carries 9 and 5: the deep one cannot be ruled out,
    // so neither is named.
    expect(
      upper(z.union([z.strictObject({ n: tight() }), deep]), { n: 10 }, ["n"]),
    ).toBeUndefined();
  });
});
