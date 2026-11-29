// Property-style: for every layout of every toy block, a valid value parses to a
// value deeply and strictly equal to itself. Values are made from each layout's
// own field descriptions with a seeded source, so they cover every kind of field,
// optional fields left out and present, lists of several lengths, and text with
// spaces at either end, capitals and line breaks (which a rewriting check such as
// `.trim()` would change).

import { describe, expect, it } from "vitest";

import { testBlocks, testRegistry } from "../fixtures";
import { seededRandom, type RandomSource } from "../ids";
import { validateSection } from "../registry";
import { describeFields, type FieldDescription } from "./fields";

const links = [
  { label: "Order a cake", to: { kind: "page", pageId: "pg_cakes" } },
  { label: " Call us ", to: { kind: "phone", number: "(0113) 496 0000" } },
  { label: "Email", to: { kind: "email", address: "hello@example.com" } },
  { label: "News", to: { kind: "url", href: "https://example.com/news" } },
  { label: "Menu", to: { kind: "url", href: "https://example.com/Menu/Cakes?Size=L&x=1#Top" } },
  { label: "Books", to: { kind: "url", href: "https://bücher.de/Menü" } },
  { label: "Shout", to: { kind: "url", href: "HTTP://EXAMPLE.COM/A" } },
  { label: "Plus", to: { kind: "phone", number: "+44 (0)113 496-0000" } },
  { label: "Story", to: { kind: "section", sectionId: "sec_story" } },
];
const images = [
  { alt: "" },
  { alt: " The shop front ", assetId: "ast_shopfront" },
  { alt: "Loaves", wanted: "Loaves cooling on a rack" },
  { alt: "", decorative: true },
  { alt: "", assetId: "ast_border", decorative: true, wanted: "A pattern of wheat" },
];
const webAddresses = [
  "https://example.com",
  "HTTPS://Example.com/Book?When=Friday#Times",
  "http://bücher.de/Menü",
];
const emailAddresses = ["hello@example.com", "First.Last+orders@Example.co.uk"];
const characters = ["a", "B", "z", " ", "é", "-", "Ω", "\n", "7", "."];

function valueFor(field: FieldDescription, random: RandomSource): unknown {
  const pick = <T>(items: readonly T[]): T => {
    const item = items[Math.floor(random() * items.length)];
    if (item === undefined) throw new Error("Nothing to pick from");
    return item;
  };
  const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  switch (field.kind) {
    case "text":
    case "longText":
    case "richText": {
      const length = between(field.minLength ?? 0, Math.min(field.maxLength ?? 40, 40));
      let text = Array.from({ length }, () => pick(characters)).join("");
      if (field.kind === "text") text = text.replace(/\n/gu, " ");
      // A non-empty minimum needs something visible.
      if ((field.minLength ?? 0) > 0 && text.trim() === "") text = `x${text.slice(1)}`;
      return text;
    }
    case "number": {
      const low = field.min ?? -1000;
      const high = field.max ?? 1000;
      return field.integer ? between(low, high) : low + random() * (high - low);
    }
    case "toggle":
      return random() < 0.5;
    case "choice":
      return pick(field.options ?? []).value;
    case "link":
      return structuredCopy(pick(links));
    case "image":
      return structuredCopy(pick(images));
    case "webAddress":
      return pick(webAddresses);
    case "emailAddress":
      return pick(emailAddresses);
    case "group":
      return objectFor(field.fields ?? [], random);
    case "list": {
      const item = field.item;
      if (!item) throw new Error("A list without an item");
      const count = between(field.minItems ?? 0, Math.min(field.maxItems ?? 3, 3));
      return Array.from({ length: count }, () => valueFor(item, random));
    }
    case "unsupported":
      throw new Error(`Unsupported field at ${field.path.join(".")}`);
  }
}

function objectFor(fields: readonly FieldDescription[], random: RandomSource) {
  const value: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.key === null) continue;
    if (field.optional && random() < 0.4) continue;
    value[field.key] = valueFor(field, random);
  }
  return value;
}

const structuredCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const layouts = testBlocks.flatMap((block) =>
  block.layouts.map((layout) => ({ name: `${block.type}/${layout.id}`, block, layout })),
);

describe("a valid value parses to exactly itself", () => {
  it.each(layouts)("in $name, for 300 generated values and the defaults", ({ block, layout }) => {
    const random = seededRandom(layout.id.length * 7919 + block.type.length);
    const fields = describeFields(layout.schema);
    const values = [
      block.defaults(layout.id),
      ...Array.from({ length: 300 }, () => objectFor(fields, random)),
    ];
    for (const value of values) {
      const input = structuredCopy(value);
      const parsed = layout.schema.safeParse(input);
      expect(parsed.success, JSON.stringify(input)).toBe(true);
      expect(parsed.data).toStrictEqual(value);
      // Parsing does not change its input either.
      expect(input).toStrictEqual(value);
      // And the backstop in validateSection never fires on a toy block.
      const section = { id: "sec_generated", block: block.type, layout: layout.id, props: input };
      const validated = validateSection(section, testRegistry, { placement: block.placement });
      expect(validated.ok, JSON.stringify(validated)).toBe(true);
      if (validated.ok) expect(validated.value).toStrictEqual(section);
    }
  });

  it("generates values with spaces at the ends, capitals and optional fields left out", () => {
    const showcase = layouts.find((entry) => entry.name === "test-showcase/stacked");
    if (!showcase) throw new Error("No showcase");
    const random = seededRandom(1);
    const fields = describeFields(showcase.layout.schema);
    const values = Array.from({ length: 100 }, () => objectFor(fields, random));
    const headings = values.map((value) => String(value.heading));
    expect(headings.some((heading) => heading !== heading.trim())).toBe(true);
    expect(headings.some((heading) => heading !== heading.toLowerCase())).toBe(true);
    expect(values.some((value) => !("action" in value))).toBe(true);
    expect(values.some((value) => "action" in value)).toBe(true);
  });
});
