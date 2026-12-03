// Starting values: what a new list item, and an optional field being switched on,
// start with. createRegistry refuses a block that lacks one or whose one is not
// accepted by its field's schema; the field readers report them as fresh copies.

import { describe, expect, it } from "vitest";
import * as z from "zod";

import {
  makeMinimalSite,
  testBaseboardSchema,
  testMastheadSchema,
  testRegistry,
  testShowcaseSplitSchema,
  testShowcaseStackedSchema,
} from "./fixtures";
import {
  createRegistry,
  validateSection,
  type BlockDefinition,
  type PropsSchema,
} from "./registry";
import { describeFieldAt, describeFields, startingValueAt } from "./schema/fields";
import { choice, field, readFieldMeta, toLabelledJsonSchema } from "./schema/labels";
import { linkSchema } from "./schema/values";

const text = (label: string) => ({ label, help: `${label}.` });

/** A page block with one layout, "plain", holding `schema` and starting with `defaults`. */
const block = (schema: z.ZodType, defaults: unknown): BlockDefinition => ({
  type: "test-starting",
  label: "Test starting",
  description: "Test double for starting values.",
  placement: "page",
  layouts: [{ id: "plain", label: "Test plain", schema: schema as PropsSchema }],
  defaults: () => defaults,
  tweaks: [],
});

/** The message createRegistry throws for `definition`, or "accepted". */
const messageOf = (definition: BlockDefinition): string => {
  try {
    createRegistry({ blocks: [definition], fonts: [] });
    return "accepted";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

const title = field(z.string().min(1).max(20), text("Title"));
const where = 'Block "test-starting", layout "plain": ';

/** A list of items holding `item`, with or without a starting item. */
const listOf = (item: z.ZodType, start?: unknown) =>
  z.strictObject({
    items: field(
      z.array(field(item, start === undefined ? text("Item") : { ...text("Item"), start })).max(5),
      text("Items"),
    ),
  });

describe("createRegistry and a missing starting value", () => {
  it("refuses a list whose item has none", () => {
    expect(messageOf(block(listOf(z.strictObject({ title })), { items: [] }))).toBe(
      `${where}field "items[]" has no starting value for a new item; use field() with a start to give the value an added item starts with.`,
    );
  });

  it("refuses an optional field that has none", () => {
    const schema = z.strictObject({
      button: field(linkSchema, text("Button")).exactOptional(),
    });
    expect(messageOf(block(schema, {}))).toBe(
      `${where}field "button" is optional but has no starting value for when it is switched on; use field() with a start to give one.`,
    );
  });

  it("refuses an optional field inside a list item, and a list inside a list item, that have none", () => {
    const item = z.strictObject({
      title,
      note: field(z.string().max(9), text("Note")).exactOptional(),
      tags: field(z.array(field(z.string().max(9), text("Tag"))).max(3), text("Tags")),
    });
    const message = messageOf(block(listOf(item, { title: "New", tags: [] }), { items: [] }));
    expect(message).toContain('field "items[].note" is optional but has no starting value');
    expect(message).toContain('field "items[].tags[]" has no starting value for a new item');
  });

  it("refuses an optional field inside an optional group that has none", () => {
    const schema = z.strictObject({
      extra: field(
        z.strictObject({ title, note: field(z.string().max(9), text("Note")).exactOptional() }),
        { ...text("Extra"), start: { title: "New" } },
      ).exactOptional(),
    });
    expect(messageOf(block(schema, {}))).toBe(
      `${where}field "extra.note" is optional but has no starting value for when it is switched on; use field() with a start to give one.`,
    );
  });

  it("takes a starting value given before or after making the field optional", () => {
    const schema = z.strictObject({
      before: field(z.string().max(9), { ...text("Before"), start: "a" }).exactOptional(),
      after: field(z.string().max(9).exactOptional(), { ...text("After"), start: "b" }),
    });
    expect(messageOf(block(schema, {}))).toBe("accepted");
    expect(describeFields(schema).map((entry) => entry.start)).toEqual(["a", "b"]);
  });
});

describe("createRegistry and a starting value that is not accepted", () => {
  it("refuses a list's starting item its schema rejects, naming the place and the problem", () => {
    expect(messageOf(block(listOf(z.strictObject({ title }), { title: "" }), { items: [] }))).toBe(
      `${where}field "items[]": its starting value is refused by its own schema: title (too-short): “Title” is empty. Write something in it.`,
    );
  });

  it("refuses an optional field's starting value its schema rejects", () => {
    const schema = z.strictObject({
      price: field(z.number().min(0).max(10), { ...text("Price"), start: 50 }).exactOptional(),
    });
    expect(messageOf(block(schema, {}))).toBe(
      `${where}field "price": its starting value is refused by its own schema: (the whole value) (too-high): “Price” is too high. Use 10 or less.`,
    );
  });

  it("refuses a starting value nested in another one's schema, and lists every problem at once", () => {
    const item = z.strictObject({
      title,
      price: field(z.number().max(10), { ...text("Price"), start: 99 }).exactOptional(),
    });
    const message = messageOf(block(listOf(item, { title: "" }), { items: [] }));
    expect(message).toContain('field "items[]": its starting value is refused');
    expect(message).toContain('field "items[].price": its starting value is refused');
  });

  it("refuses a starting value that its schema changes as it reads it", () => {
    // A rule with a message passes the field check; this one edits what it reads.
    const editing = z.strictObject({ title }).refine((item) => {
      item.title = "Changed";
      return true;
    }, "Never shown.");
    expect(messageOf(block(listOf(editing, { title: "New" }), { items: [] }))).toBe(
      `${where}field "items[]": reading its starting value changes it, at title; a schema or a value that answers differently each time it is read cannot be stored as written.`,
    );
  });

  it("refuses a starting value whose rule throws", () => {
    const throwing = z.strictObject({ title }).refine(() => {
      throw new Error("A rule went wrong.");
    }, "Never shown.");
    expect(messageOf(block(listOf(throwing, { title: "New" }), { items: [] }))).toContain(
      'field "items[]": reading its starting value threw an error',
    );
  });

  it("refuses a starting value holding -0, or one that is not plain data", () => {
    const priced = (start: unknown) =>
      z.strictObject({
        price: field(z.number().min(-1).max(10), {
          ...text("Price"),
          start: start as number,
        }).exactOptional(),
      });
    expect(messageOf(block(priced(-0), {}))).toBe(
      `${where}field "price": its starting value cannot be stored as written: (the whole value) is -0, which saving and reloading turns into 0; use 0.`,
    );
    expect(messageOf(block(priced(new Map()), {}))).toContain(
      'field "price": its starting value cannot be stored as written: (the whole value) is not plain data',
    );
  });
});

describe("a choice that is optional or in a list", () => {
  it("takes its starting value from field() around choice(), and is reported by the field reader", () => {
    const pick = choice({ small: "Small", large: "Large" }, text("Size"));
    const schema = z.strictObject({
      size: field(pick, { ...text("Size"), start: "small" }).exactOptional(),
      sizes: field(z.array(field(pick, { ...text("Size"), start: "large" })).max(3), text("Sizes")),
    });
    expect(messageOf(block(schema, { sizes: [] }))).toBe("accepted");
    const [size, sizes] = describeFields(schema);
    expect(size).toMatchObject({ kind: "choice", optional: true, start: "small" });
    expect(size?.options).toEqual([
      { value: "small", label: "Small" },
      { value: "large", label: "Large" },
    ]);
    expect(sizes?.item).toMatchObject({ kind: "choice", start: "large" });
    expect(startingValueAt(schema, ["sizes", 0])).toEqual({ found: true, value: "large" });
    // Without field() around it, choice() has no starting value, and is refused.
    const bare = z.strictObject({ size: pick.exactOptional() });
    expect(messageOf(block(bare, {}))).toContain(
      'field "size" is optional but has no starting value',
    );
  });
});

describe("createRegistry and a starting value that cannot be read", () => {
  it("refuses a starting value whose getter throws, without field() throwing", () => {
    const start = {
      get title(): string {
        throw new Error("A getter in a starting value went wrong.");
      },
    };
    const schema = listOf(z.strictObject({ title }), start);
    expect(messageOf(block(schema, { items: [] }))).toContain(
      'field "items[]": reading its starting value threw an error',
    );
    expect(startingValueAt(schema, ["items", 0])).toEqual({ found: false });
  });
});

describe("the starting values the field readers report", () => {
  it("are reported on every list's item and every optional field of the toy blocks, and nowhere else", () => {
    const stacked = describeFields(testShowcaseStackedSchema);
    const starts: Record<string, unknown> = Object.fromEntries(
      stacked
        .filter((entry) => "start" in entry)
        .map((entry): [string, unknown] => [String(entry.key), entry.start]),
    );
    expect(starts).toEqual({
      action: { label: "Find out more", to: { kind: "url", href: "https://example.com" } },
    });
    const items = stacked.find((entry) => entry.key === "items");
    expect(items?.item?.start).toEqual({ title: "New item", detail: "", tags: [] });
    expect(items?.item?.fields?.find((entry) => entry.key === "price")?.start).toBe(0);
    expect(items?.item?.fields?.find((entry) => entry.key === "tags")?.item?.start).toBe("New");
    expect(describeFields(testMastheadSchema)[1]?.item?.start).toEqual({
      label: "New link",
      to: { kind: "url", href: "https://example.com" },
    });
    expect(
      describeFields(testBaseboardSchema).map((entry) => [entry.key, entry.start ?? null]),
    ).toEqual([
      ["note", null],
      ["contact", { label: "Call us", to: { kind: "phone", number: "0113 496 0000" } }],
      ["messagesTo", "hello@example.com"],
      ["bookingPage", "https://example.com"],
    ]);
    expect(describeFields(testShowcaseSplitSchema).some((entry) => "start" in entry)).toBe(true);
  });

  it("are found by startingValueAt for a list position or an optional field, and only there", () => {
    expect(startingValueAt(testShowcaseStackedSchema, ["items", 4])).toEqual({
      found: true,
      value: { title: "New item", detail: "", tags: [] },
    });
    expect(startingValueAt(testShowcaseStackedSchema, ["items", 0, "price"])).toEqual({
      found: true,
      value: 0,
    });
    expect(startingValueAt(testShowcaseStackedSchema, ["items", 1, "tags", 3])).toEqual({
      found: true,
      value: "New",
    });
    expect(startingValueAt(testShowcaseStackedSchema, ["action"])).toMatchObject({ found: true });
    for (const path of [
      [],
      ["heading"],
      ["items"],
      ["items", 0, "title"],
      ["nowhere"],
      ["items", "x"],
      // A path that goes past a field the schema has.
      ["action", "zzz"],
      // An optional key inside a shared picture, which has no starting value.
      ["picture", "decorative"],
    ]) {
      expect(startingValueAt(testShowcaseStackedSchema, path), path.join(".")).toEqual({
        found: false,
      });
    }
    expect(describeFieldAt(testShowcaseStackedSchema, ["items", 2])?.start).toEqual({
      title: "New item",
      detail: "",
      tags: [],
    });
    expect(describeFieldAt(testShowcaseStackedSchema, ["heading"])).not.toHaveProperty("start");
  });

  it("ignore a starting value on a field that is neither a list's item nor optional", () => {
    const schema = z.strictObject({
      heading: field(z.string().max(9), { ...text("Heading"), start: "a" }),
    });
    expect(describeFields(schema)[0]).not.toHaveProperty("start");
    expect(startingValueAt(schema, ["heading"])).toEqual({ found: false });
  });
});

describe("a starting value is a fresh copy at every use", () => {
  it("shares no object between two uses, so changing one leaves the next alone", () => {
    const first = startingValueAt(testShowcaseStackedSchema, ["items", 0]);
    const second = startingValueAt(testShowcaseStackedSchema, ["items", 0]);
    if (!first.found || !second.found) throw new Error("No starting item");
    expect(first.value).toEqual(second.value);
    expect(first.value).not.toBe(second.value);
    const changed = first.value as { title: string; tags: string[] };
    expect(changed.tags).not.toBe((second.value as { tags: string[] }).tags);
    changed.title = "Changed";
    changed.tags.push("Changed");
    expect(startingValueAt(testShowcaseStackedSchema, ["items", 0])).toEqual({
      found: true,
      value: { title: "New item", detail: "", tags: [] },
    });
    const [a, b] = [
      describeFields(testShowcaseStackedSchema),
      describeFields(testShowcaseStackedSchema),
    ];
    const action = (fields: typeof a) => fields.find((entry) => entry.key === "action")?.start;
    expect(action(a)).toEqual(action(b));
    expect(action(a)).not.toBe(action(b));
  });

  it("keeps what field() was given privately, so changing the original afterwards changes nothing", () => {
    const start = { title: "New", tags: ["a"] };
    const item = field(
      z.strictObject({
        title,
        tags: field(
          z.array(field(z.string().max(9), { ...text("Tag"), start: "t" })).max(3),
          text("Tags"),
        ),
      }),
      { ...text("Item"), start },
    );
    const schema = z.strictObject({ items: field(z.array(item).max(3), text("Items")) });
    start.title = "";
    start.tags.push("b");
    expect(startingValueAt(schema, ["items", 0])).toEqual({
      found: true,
      value: { title: "New", tags: ["a"] },
    });
    expect(messageOf(block(schema, { items: [] }))).toBe("accepted");
  });

  it("is a copy in what readFieldMeta and toLabelledJsonSchema give", () => {
    const item = field(z.strictObject({ title }), { ...text("Item"), start: { title: "New" } });
    const meta = readFieldMeta(item);
    expect(meta.start).toEqual({ title: "New" });
    (meta.start as { title: string }).title = "Changed";
    expect(readFieldMeta(item).start).toEqual({ title: "New" });
    const schema = z.strictObject({ items: field(z.array(item).max(3), text("Items")) });
    const json = toLabelledJsonSchema(schema) as {
      properties: { items: { items: { start: { title: string } } } };
    };
    expect(json.properties.items.items.start).toEqual({ title: "New" });
    json.properties.items.items.start.title = "Changed";
    expect(startingValueAt(schema, ["items", 0])).toEqual({ found: true, value: { title: "New" } });
    expect((toLabelledJsonSchema(schema) as typeof json).properties.items.items.start).toEqual({
      title: "New",
    });
  });
});

describe("a section built from starting values", () => {
  it("validates with a new item added and an optional field switched on", () => {
    const site = makeMinimalSite();
    const section = site.pages[0]?.sections[0];
    if (!section) throw new Error("No section");
    const definition = testRegistry.get(section.block);
    const schema = definition?.layouts.find((layout) => layout.id === section.layout)?.schema;
    if (!schema) throw new Error("No schema");
    const props = section.props as { items: unknown[]; action?: unknown };
    const item = startingValueAt(schema, ["items", props.items.length]);
    const button = startingValueAt(schema, ["action"]);
    if (!item.found || !button.found) throw new Error("No starting values");
    props.items.push(item.value);
    props.action = button.value;
    expect(validateSection(section, testRegistry, { placement: "page" })).toEqual({
      ok: true,
      value: section,
    });
    // Inside the new item: a price switched on and a tag added.
    const price = startingValueAt(schema, ["items", 0, "price"]);
    const tag = startingValueAt(schema, ["items", 0, "tags", 0]);
    if (!price.found || !tag.found) throw new Error("No starting values inside the item");
    const added = props.items[0] as { price?: unknown; tags: unknown[] };
    added.price = price.value;
    added.tags.push(tag.value);
    expect(validateSection(section, testRegistry, { placement: "page" }).ok).toBe(true);

    const footer = site.shared.footer;
    const contact = startingValueAt(testBaseboardSchema, ["contact"]);
    if (!contact.found) throw new Error("No starting contact");
    (footer.props as { contact?: unknown }).contact = contact.value;
    expect(validateSection(footer, testRegistry, { placement: "footer" }).ok).toBe(true);
  });
});
