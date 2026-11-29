// createRegistry refuses a faulty block definition when it is created, naming the
// block, the layout and the field: what findFieldProblems reports, and starting
// content that is not accepted when read exactly as validateSection reads it.

import { describe, expect, it } from "vitest";
import * as z from "zod";

import { testFonts, testShowcaseBlock } from "./fixtures";
import { createRegistry, type BlockDefinition, type PropsSchema } from "./registry";
import { choice, field } from "./schema/labels";
import { linkSchema } from "./schema/values";

const text = (label: string) => ({ label, help: `${label}.` });

/** A page block with one layout, "plain", holding `schema` and starting with `defaults`. */
const faulty = (schema: z.ZodType, defaults: () => unknown = () => ({})): BlockDefinition => ({
  type: "test-faulty",
  label: "Test faulty",
  description: "Test double with one faulty layout.",
  placement: "page",
  layouts: [{ id: "plain", label: "Test plain", schema: schema as PropsSchema }],
  defaults,
  tweaks: [],
});

const create = (block: BlockDefinition) => () => createRegistry({ blocks: [block], fonts: [] });

describe("createRegistry and the field check", () => {
  it.each([
    [
      "an unlabelled field",
      z.strictObject({ heading: z.string().max(10) }),
      { heading: "Hi" },
      'Block "test-faulty", layout "plain": field "heading" has no label; use field() to give it a label and help text',
    ],
    [
      "an unbounded field",
      z.strictObject({ heading: field(z.string(), text("Heading")) }),
      { heading: "Hi" },
      'Block "test-faulty", layout "plain": field "heading" has no upper limit on its length; use .max()',
    ],
    [
      "a list with no upper limit",
      z.strictObject({
        items: field(z.array(field(z.string().max(5), text("Item"))), text("Items")),
      }),
      { items: [] },
      'Block "test-faulty", layout "plain": field "items" has no upper limit on its number of items',
    ],
    [
      "a field that changes its value",
      z.strictObject({ heading: field(z.string().max(10).trim(), text("Heading")) }),
      { heading: "Hi" },
      'Block "test-faulty", layout "plain": field "heading" rewrites the value as it is read',
    ],
    [
      "a field inside a list item that changes its value",
      z.strictObject({
        items: field(
          z
            .array(
              field(
                z.strictObject({ title: field(z.string().max(9).toLowerCase(), text("Title")) }),
                text("Item"),
              ),
            )
            .max(3),
          text("Items"),
        ),
      }),
      { items: [] },
      'Block "test-faulty", layout "plain": field "items[].title" rewrites the value as it is read',
    ],
    [
      "a default value",
      z.strictObject({ heading: field(z.string().max(10).default("Hi"), text("Heading")) }),
      { heading: "Hi" },
      'Block "test-faulty", layout "plain": field "heading" uses a default value',
    ],
    [
      "a layout schema that is not a group",
      linkSchema,
      { label: "Go", to: { kind: "url", href: "https://example.com" } },
      'Block "test-faulty", layout "plain": the schema is not a group of fields',
    ],
  ])("refuses %s, naming the block, the layout and the field", (_name, schema, start, message) => {
    expect(create(faulty(schema, () => start))).toThrow(message);
  });

  it("names the layout the problem is in, when it is not the first", () => {
    const [stacked] = testShowcaseBlock.layouts;
    if (!stacked) throw new Error("No layout");
    const block: BlockDefinition = {
      ...testShowcaseBlock,
      layouts: [
        stacked,
        { id: "wide", label: "Test wide", schema: z.strictObject({ note: z.string().max(5) }) },
      ],
      defaults: (layout) => (layout === "wide" ? { note: "" } : testShowcaseBlock.defaults(layout)),
    };
    expect(create(block)).toThrow(
      'Block "test-showcase", layout "wide": field "note" has no label',
    );
  });

  it("refuses a schema that throws when it is read, naming the block and the layout", () => {
    const schema = z.strictObject({
      get broken(): z.ZodType {
        throw new Error("A getter in the schema went wrong.");
      },
    });
    expect(create(faulty(schema))).toThrow(
      'Block "test-faulty", layout "plain": its schema could not be read: A getter in the schema went wrong.',
    );
  });
});

describe("createRegistry and each layout's starting content", () => {
  const priced = z.strictObject({
    heading: field(z.string().min(1).max(20), text("Heading")),
    price: field(z.number().min(-10).max(10), text("Price")),
  });

  it("accepts starting content that its layout's schema reads exactly", () => {
    expect(create(faulty(priced, () => ({ heading: "Hi", price: 0 })))).not.toThrow();
  });

  it("refuses starting content its own schema rejects, naming each problem's place", () => {
    expect(create(faulty(priced, () => ({ heading: "", price: 20 })))).toThrow(
      'Block "test-faulty", layout "plain": its defaults are refused by its own schema: heading (too-short): “Heading” is empty. Write something in it.; price (too-high): “Price” is too high. Use 10 or less.',
    );
  });

  it("refuses starting content that changes when it is read", () => {
    const start = () => {
      let reads = 0;
      return {
        get heading(): string {
          reads += 1;
          return reads === 1 ? "First" : "Second";
        },
        price: 1,
      };
    };
    expect(create(faulty(priced, start))).toThrow(
      'Block "test-faulty", layout "plain": reading its defaults changes them, at heading',
    );
  });

  it("refuses a layout whose rule throws when its starting content is read", () => {
    const schema = z.strictObject({
      heading: field(
        z
          .string()
          .max(20)
          .refine(() => {
            throw new Error("A block's rule went wrong.");
          }, "Never shown."),
        text("Heading"),
      ),
    });
    expect(create(faulty(schema, () => ({ heading: "Hi" })))).toThrow(
      'Block "test-faulty", layout "plain": reading its defaults threw an error',
    );
  });

  it("refuses a layout whose rule's message throws when its starting content is read", () => {
    const schema = z.strictObject({
      heading: field(
        z
          .string()
          .max(20)
          .refine((value) => value !== "Hi", {
            error: () => {
              throw new Error("A rule's message went wrong.");
            },
          }),
        text("Heading"),
      ),
    });
    expect(create(faulty(schema, () => ({ heading: "Hi" })))).toThrow(
      "reading its defaults threw an error",
    );
  });

  it("refuses starting content holding -0, which saving would turn into 0", () => {
    expect(create(faulty(priced, () => ({ heading: "Hi", price: -0 })))).toThrow(
      'Block "test-faulty", layout "plain": its defaults are refused by its own schema: price (not-allowed)',
    );
  });

  it("refuses starting content that is not plain data", () => {
    expect(create(faulty(priced, () => ({ heading: "Hi", price: Object(1) as unknown })))).toThrow(
      "price (not-allowed)",
    );
  });

  it("refuses a defaults() that throws, naming the block and the layout", () => {
    const block = faulty(priced, () => {
      throw new Error("No defaults here.");
    });
    expect(create(block)).toThrow(
      'Block "test-faulty", layout "plain": defaults() threw: No defaults here.',
    );
  });
});

describe("createRegistry and the rest of a definition", () => {
  it("refuses a placement that is not one of the three", () => {
    const block = { ...testShowcaseBlock, placement: "sidebar" } as unknown as BlockDefinition;
    expect(() => createRegistry({ blocks: [block], fonts: testFonts })).toThrow(
      'Block "test-showcase": the placement must be "header", "footer" or "page".',
    );
  });

  it("accepts a choice listed as pairs, which keeps whole-number values in order", () => {
    const schema = z.strictObject({
      minutes: choice(
        [
          ["30", "Half an hour"],
          ["5", "Five minutes"],
        ],
        text("Wait"),
      ),
    });
    expect(create(faulty(schema, () => ({ minutes: "30" })))).not.toThrow();
  });
});
