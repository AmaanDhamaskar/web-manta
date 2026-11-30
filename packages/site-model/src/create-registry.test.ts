// createRegistry refuses a faulty block definition when it is created, naming the
// block, the layout and the field: what findFieldProblems reports, and starting
// content that is not accepted when read exactly as validateSection reads it.

import { describe, expect, it } from "vitest";
import * as z from "zod";

import { testFonts, testShowcaseBlock } from "./fixtures";
import {
  createRegistry,
  validateSection,
  type BlockDefinition,
  type PropsSchema,
} from "./registry";
import { choice, field } from "./schema/labels";
import { imageSchema, linkSchema, type Link } from "./schema/values";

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

/** The message createRegistry throws for `block`. */
const messageOf = (block: BlockDefinition): string => {
  try {
    create(block)();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("createRegistry accepted the block");
};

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
                { ...text("Item"), start: { title: "new" } },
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

  it("refuses starting content holding -0, which saving would turn into 0, saying so", () => {
    expect(messageOf(faulty(priced, () => ({ heading: "Hi", price: -0 })))).toBe(
      'Block "test-faulty", layout "plain": its defaults cannot be stored as written: price is -0, which saving and reloading turns into 0; use 0.',
    );
  });

  it("refuses starting content that is not plain data, saying so", () => {
    for (const odd of [Object(1) as unknown, new Map(), new Date(0)]) {
      expect(messageOf(faulty(priced, () => ({ heading: "Hi", price: odd })))).toBe(
        'Block "test-faulty", layout "plain": its defaults cannot be stored as written: price is not plain data (a Map, a Set, a Date, a boxed value, a class instance, a function…); return only what JSON can hold.',
      );
    }
    expect(
      messageOf(faulty(priced, () => JSON.parse('{"heading":"Hi","price":1,"__proto__":{}}'))),
    ).toBe(
      'Block "test-faulty", layout "plain": its defaults cannot be stored as written: __proto__ is an own "__proto__" key, which Zod would drop; use another name.',
    );
  });

  it("refuses starting content that contains itself with a short path, saying so", () => {
    const start = () => {
      const loop: Record<string, unknown> = { heading: "Hi", price: 1 };
      loop.self = loop;
      return loop;
    };
    expect(messageOf(faulty(priced, start))).toBe(
      'Block "test-faulty", layout "plain": its defaults cannot be stored as written: it nests more than 256 levels deep or contains itself, at self.self.self.self.self.self.self.self… (256 steps); return a value that does not contain itself.',
    );
  });

  it("ends every message with one full stop", () => {
    for (const block of [
      faulty(priced, () => ({ heading: "", price: 20 })),
      faulty(priced, () => ({ heading: "Hi", price: -0 })),
      faulty(z.strictObject({ a: z.string().max(3) })),
    ]) {
      const message = messageOf(block);
      expect(message.endsWith("."), message).toBe(true);
      expect(message.endsWith(".."), message).toBe(false);
    }
  });

  it("lists every problem in one message, the schema's and the input's", () => {
    expect(messageOf(faulty(priced, () => ({ heading: "", price: -0 })))).toBe(
      'Block "test-faulty", layout "plain": its defaults are refused by its own schema: heading (too-short): “Heading” is empty. Write something in it.; its defaults cannot be stored as written: price is -0, which saving and reloading turns into 0; use 0.',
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

describe("every message createRegistry throws ends as a sentence", () => {
  const priced = z.strictObject({ price: field(z.number().min(0).max(9), text("Price")) });
  const thrower = (message: string) => () => {
    throw new Error(message);
  };

  it.each([
    ["boom", "defaults() threw: boom."],
    ["Stop!", "defaults() threw: Stop!"],
    ["Why?", "defaults() threw: Why?"],
    ["Done.", "defaults() threw: Done."],
    ["", "defaults() threw: an error with no message."],
  ])("for a defaults() that throws %j", (thrown, ending) => {
    expect(messageOf(faulty(priced, thrower(thrown)))).toBe(
      `Block "test-faulty", layout "plain": ${ending}`,
    );
  });

  /** An Error whose message is whatever `message` holds, or what a getter on it does. */
  const errorWith = (property: PropertyDescriptor) => () => {
    const error = new Error("Replaced below.");
    Object.defineProperty(error, "message", property);
    throw error;
  };

  it.each([
    ["undefined", { value: undefined }, "an error with no message."],
    ["a number", { value: 42 }, "an error with no message."],
    ["null", { value: null }, "an error with no message."],
    ["only spaces", { value: "  \n" }, "an error with no message."],
    [
      "a getter that throws",
      {
        get: () => {
          throw new Error("No message here.");
        },
      },
      "an error that could not be read.",
    ],
  ])("for a defaults() that throws an Error whose message is %s", (_name, property, ending) => {
    expect(messageOf(faulty(priced, errorWith(property)))).toBe(
      `Block "test-faulty", layout "plain": defaults() threw: ${ending}`,
    );
  });

  it("for a defaults() that throws an Error whose message was set to undefined", () => {
    const block = faulty(priced, () => {
      const error = new Error("Replaced below.");
      (error as { message: unknown }).message = undefined;
      throw error;
    });
    expect(messageOf(block)).toBe(
      'Block "test-faulty", layout "plain": defaults() threw: an error with no message.',
    );
  });

  it("for a defaults() that throws something that is not an Error", () => {
    const block = faulty(priced, () => {
      throw "a string" as unknown as Error;
    });
    expect(messageOf(block)).toBe(
      'Block "test-faulty", layout "plain": defaults() threw: something that is not an Error.',
    );
  });

  it("for a schema that throws when it is read", () => {
    const schema = z.strictObject({
      get broken(): z.ZodType {
        throw new Error("No schema here");
      },
    });
    expect(messageOf(faulty(schema))).toBe(
      'Block "test-faulty", layout "plain": its schema could not be read: No schema here.',
    );
  });

  it.each([
    ["Not bang!", "Not bang!"],
    ["Is it?", "Is it?"],
    ["Plain", "Plain."],
  ])("for a rule whose message is %j", (ruleMessage, ending) => {
    const ruled = z.strictObject({
      price: field(
        z
          .number()
          .max(9)
          .refine((n) => n > 5, ruleMessage),
        text("Price"),
      ),
    });
    expect(messageOf(faulty(ruled, () => ({ price: 1 })))).toBe(
      `Block "test-faulty", layout "plain": its defaults are refused by its own schema: price (rule): ${ending}`,
    );
  });

  it("for a malformed font", () => {
    let message = "";
    try {
      createRegistry({ blocks: [], fonts: [{ id: "Not A Font", label: "Bad" }] });
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }
    expect(message).toBe(
      "Font 1 is malformed: it needs an id of lowercase words joined by hyphens and a label of 1 to 60 characters, and nothing else.",
    );
  });
});

describe("createRegistry and a borrowed when", () => {
  it("refuses a block whose checks carry Zod's length when, so its section is never accepted", () => {
    // Read off a length check, as an author could, and passed as the when option.
    const lengthWhen: unknown = z.string().max(1)._zod.def.checks?.[0]?._zod.def.when;
    const options = { message: "No.", when: lengthWhen } as unknown as { message: string };
    const schema = z.strictObject({
      count: field(
        z
          .number()
          .min(0)
          .max(9, { when: lengthWhen } as unknown as { abort?: boolean }),
        text("How many"),
      ),
      shown: field(
        z.boolean().refine((on) => on, options),
        text("Shown"),
      ),
      picture: field(
        imageSchema.refine((picture) => picture.alt !== "bad", options),
        text("Picture"),
      ),
    });
    const bad = { count: 1e9, shown: false, picture: { alt: "bad" } };
    // Without the field check, every one of these checks is switched off.
    expect(schema.safeParse(bad).success).toBe(true);
    const block = faulty(schema, () => ({ count: 1, shown: true, picture: { alt: "ok" } }));
    const message = messageOf(block);
    for (const name of ["count", "shown", "picture"]) {
      expect(message).toContain(
        `field "${name}" has a check with a when option that is not Zod's own`,
      );
    }
    // No registry holds the block, so no section of it can be validated.
    const registry = createRegistry({ blocks: [testShowcaseBlock], fonts: [] });
    const section = { id: "sec_probe", block: "test-faulty", layout: "plain", props: bad };
    expect(validateSection(section, registry)).toMatchObject({
      ok: false,
      error: { code: "unknown-block" },
    });
  });
});

describe("createRegistry and every problem at once", () => {
  it("names every faulty field in one message, not only the first", () => {
    const message = messageOf(
      faulty(
        z.strictObject({ first: z.string().max(9), second: field(z.string(), text("Second")) }),
        () => ({ first: "", second: "" }),
      ),
    );
    expect(message).toContain('field "first" has no label');
    expect(message).toContain('field "second" has no upper limit on its length');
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

describe("createRegistry and starting values that name something in a site", () => {
  const pageLink = { label: "Home", to: { kind: "page", pageId: "pg_home" } } as unknown as Link;
  const sectionLink = {
    label: "Order",
    to: { kind: "section", sectionId: "sec_order" },
  } as unknown as Link;
  const filedPicture = { assetId: "ast_shop", alt: "The shop" };
  const phoneLink: Link = { label: "Call", to: { kind: "phone", number: "0113 496 0000" } };
  const said = {
    page: "holds a link to a page, which no site has yet; start the link at a web address, a phone number or an email address instead",
    section:
      "holds a link to a section, which no site has yet; start the link at a web address, a phone number or an email address instead",
    picture:
      "holds a picture with a file (an asset id), which no site has yet; leave the file out, so the picture starts as a placeholder",
  };
  const where = 'Block "test-faulty", layout "plain": ';

  /** A layout whose list of entries starts each entry with `item`, holding a link and a picture. */
  const listWith = (item: unknown) =>
    z.strictObject({
      items: field(
        z
          .array(
            field(
              z.strictObject({
                action: field(linkSchema, {
                  ...text("Button"),
                  start: phoneLink,
                }).exactOptional(),
                photo: field(imageSchema, text("Photo")),
              }),
              { ...text("Item"), start: item as never },
            ),
          )
          .max(3),
        text("Items"),
      ),
    });

  /** A layout with an optional link and an optional group holding a picture, starting as given. */
  const optionalWith = (action: unknown, extra: unknown) =>
    z.strictObject({
      action: field(linkSchema, { ...text("Button"), start: action as never }).exactOptional(),
      extra: field(z.strictObject({ photo: field(imageSchema, text("Photo")) }), {
        ...text("Extra"),
        start: extra as never,
      }).exactOptional(),
    });

  it.each([
    [
      "a page",
      { action: pageLink, photo: { alt: "" } },
      'field "items[].action": its starting value ' + said.page,
    ],
    [
      "a section",
      { action: sectionLink, photo: { alt: "" } },
      'field "items[].action": its starting value ' + said.section,
    ],
    [
      "a picture",
      { photo: filedPicture },
      'field "items[].photo": its starting value ' + said.picture,
    ],
  ])("refuses a list item's starting value that names %s", (_name, item, message) => {
    expect(create(faulty(listWith(item), () => ({ items: [] })))).toThrow(`${where}${message}.`);
  });

  it.each([
    ["a page", pageLink, { photo: { alt: "" } }, 'field "action": its starting value ' + said.page],
    [
      "a section",
      sectionLink,
      { photo: { alt: "" } },
      'field "action": its starting value ' + said.section,
    ],
    [
      "a picture",
      phoneLink,
      { photo: filedPicture },
      'field "extra.photo": its starting value ' + said.picture,
    ],
  ])(
    "refuses an optional field's starting value that names %s",
    (_name, action, extra, message) => {
      expect(create(faulty(optionalWith(action, extra), () => ({})))).toThrow(
        `${where}${message}.`,
      );
    },
  );

  it.each([
    [
      "a page",
      { items: [{ action: pageLink, photo: { alt: "" } }] },
      'field "items.0.action": its defaults hold a link to a page',
    ],
    [
      "a section",
      { items: [{ action: sectionLink, photo: { alt: "" } }] },
      'field "items.0.action": its defaults hold a link to a section',
    ],
    [
      "a picture",
      { items: [{ photo: filedPicture }] },
      'field "items.0.photo": its defaults hold a picture with a file',
    ],
  ])(
    "refuses starting content that names %s, at its place in the content",
    (_name, defaults, message) => {
      expect(create(faulty(listWith({ photo: { alt: "" } }), () => defaults))).toThrow(
        `${where}${message}`,
      );
    },
  );

  it("names every such value in one message, at any depth: a list of links inside a list item", () => {
    const schema = z.strictObject({
      groups: field(
        z
          .array(
            field(
              z.strictObject({
                links: field(
                  z.array(field(linkSchema, { ...text("Group link"), start: phoneLink })).max(3),
                  text("Group links"),
                ),
              }),
              { ...text("Group"), start: { links: [phoneLink, pageLink, sectionLink] } },
            ),
          )
          .max(3),
        text("Groups"),
      ),
    });
    const message = messageOf(faulty(schema, () => ({ groups: [] })));
    expect(message).toBe(
      `${where}field "groups[].links.1": its starting value ${said.page}; field "groups[].links.2": its starting value ${said.section}.`,
    );
  });

  it("still accepts starting links to a web address, a phone number or an email address, and pictures without a file", () => {
    const schema = optionalWith(
      { label: "Mail", to: { kind: "email", address: "hello@example.com" } },
      { photo: { alt: "", wanted: "A photo of the shop" } },
    );
    expect(
      create(faulty(schema, () => ({ action: phoneLink, extra: { photo: { alt: "" } } }))),
    ).not.toThrow();
    expect(
      create(
        faulty(
          listWith({
            action: { label: "Web", to: { kind: "url", href: "https://example.com" } },
            photo: { alt: "" },
          }),
          () => ({ items: [] }),
        ),
      ),
    ).not.toThrow();
    // The toy blocks start their links at web addresses and phone numbers.
    expect(() => createRegistry({ blocks: [testShowcaseBlock], fonts: testFonts })).not.toThrow();
  });
});
