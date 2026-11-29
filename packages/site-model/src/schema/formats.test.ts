// Every required format, accepted and rejected, and every object in a site strict.

import { describe, expect, it } from "vitest";
import * as z from "zod";

import { assetSchema, assetTypeSchema } from "./asset";
import { brandSchema, colorSchema, fontIdSchema } from "./brand";
import { briefSchema } from "./brief";
import { languageSchema, pageSchema, siteSchema, slugSchema } from "./site";
import { imageSchema, linkSchema } from "./values";

const accepts = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success;

const link = (to: Record<string, unknown>, label = "Go") => ({ label, to });

const tables: {
  name: string;
  schema: z.ZodType;
  wrap?: (value: string) => unknown;
  good: string[];
  bad: string[];
}[] = [
  {
    name: "colour",
    schema: colorSchema,
    good: ["#1f6f5c", "#000000", "#ffffff", "#a0b1c2"],
    bad: [
      "#FFFFFF",
      "#1F6F5C",
      "#fff",
      "#ffff",
      "#1f6f5c80",
      "1f6f5c",
      "red",
      "rgb(0,0,0)",
      "#gggggg",
      " #ffffff",
      "",
    ],
  },
  {
    name: "slug",
    schema: slugSchema,
    good: ["", "menu", "cake-orders", "a", "2024", "about-us-2"],
    bad: [
      "Cake",
      "cake orders",
      "-cake",
      "cake-",
      "cake--orders",
      "cake_orders",
      "café",
      "/menu",
      "menu/",
      " menu",
      "a".repeat(61),
    ],
  },
  {
    name: "language",
    schema: languageSchema,
    good: ["en", "en-GB", "cy", "zh-Hant-TW", "fil", "es-419", "en-gb"],
    bad: [
      "",
      "English",
      "EN",
      "e",
      "engl",
      "en_GB",
      "en-",
      "en-G",
      "en-toolongsub",
      "-en",
      "en GB",
    ],
  },
  {
    name: "font id",
    schema: fontIdSchema,
    good: ["inter", "source-serif-4", "test-sans"],
    bad: ["Inter", "source serif", "-inter", "inter-", "source--serif", ""],
  },
  {
    name: "phone number",
    schema: linkSchema,
    wrap: (number) => link({ kind: "phone", number }),
    good: [
      "(0113) 496 0000",
      "0113 496 0000",
      "+44 113 496 0000",
      "+44 (0)113 496 0000",
      "0113-496-0000",
      "01134960000",
      "1234567",
      "123456789012345",
    ],
    bad: [
      "12",
      "123456",
      "1234567890123456",
      "0113 496 000O",
      "call 0113 496 0000",
      "+",
      "++44 113 496 0000",
      "0113 496 0000 ",
      " 0113 496 0000",
      "-0113 496 0000",
      "0113 496 0000-",
      "(0113) 496 0000 ext 2",
      "",
    ],
  },
  {
    name: "web address",
    schema: linkSchema,
    wrap: (href) => link({ kind: "url", href }),
    good: [
      "https://example.com",
      "http://example.com/menu?day=1#cakes",
      "https://shop.example.co.uk/a",
      "https://example.com/Menu/Cakes?Size=Large&flavour=lemon#Order",
      "https://bücher.de/Menü",
      "https://xn--bcher-kva.de/",
      "HTTPS://EXAMPLE.COM/Path",
    ],
    bad: [
      "example.com",
      "ftp://example.com",
      "mailto:hello@example.com",
      "javascript:alert(1)",
      "https://localhost",
      " https://example.com",
      "https://example.com ",
      "https://exa\tmple.com",
      "https://example.com/\n",
      "https://example.com/a b",
      "https://example.com/\u0000",
      "https://",
      "/menu",
      "",
    ],
  },
  {
    name: "email address",
    schema: linkSchema,
    wrap: (address) => link({ kind: "email", address }),
    good: ["hello@example.com", "first.last+cakes@example.co.uk"],
    bad: [
      "hello",
      "hello@",
      "@example.com",
      "hello@example",
      "hello @example.com",
      "mailto:hello@example.com",
      "",
    ],
  },
  {
    name: "link text",
    schema: linkSchema,
    wrap: (label) => link({ kind: "page", pageId: "pg_menu" }, label),
    good: ["Menu", " Order a cake ", "£"],
    bad: ["", " ", "   ", "\n\t", "x".repeat(81)],
  },
];

describe.each(tables)("the $name format", ({ schema, wrap, good, bad }) => {
  it.each(good)("accepts %j, and reads it back exactly as written", (value) => {
    const input = wrap ? wrap(value) : value;
    const parsed = schema.safeParse(input);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toStrictEqual(input);
  });
  it.each(bad)("rejects %j", (value) => {
    expect(accepts(schema, wrap ? wrap(value) : value)).toBe(false);
  });
});

describe("links", () => {
  it.each([
    ["an unknown kind", { kind: "fax", number: "0113 496 0000" }],
    ["a page link to a section id", { kind: "page", pageId: "sec_menu" }],
    ["a section link to a page id", { kind: "section", sectionId: "pg_menu" }],
    ["an extra key on a target", { kind: "url", href: "https://example.com", target: "_blank" }],
    ["a temporary reference left in place", { kind: "page", pageId: "ref:menu" }],
  ])("reject %s", (_name, to) => {
    expect(accepts(linkSchema, link(to))).toBe(false);
  });
});

describe("pictures", () => {
  it("accept the formats a site can hold, and not SVG", () => {
    expect(assetTypeSchema.options).toEqual(["image/jpeg", "image/png", "image/webp", "image/gif"]);
    expect(accepts(assetTypeSchema, "image/svg+xml")).toBe(false);
    expect(accepts(assetTypeSchema, "image/heic")).toBe(false);
  });

  const asset = (change: Record<string, unknown>) => ({
    id: "ast_a",
    hash: "0123456789abcdef".repeat(4),
    type: "image/png",
    width: 10,
    height: 10,
    bytes: 100,
    name: "a.png",
    ...change,
  });

  it.each([
    ["a hash with capitals", { hash: "0123456789ABCDEF".repeat(4) }],
    ["a hash one digit short", { hash: "a".repeat(63) }],
    ["a width that is not whole", { width: 10.5 }],
    ["a height that is not whole", { height: 2.25 }],
    ["a size in bytes that is not whole", { bytes: 1.5 }],
    ["a zero width", { width: 0 }],
  ])("reject an asset with %s", (_name, change) => {
    expect(accepts(assetSchema, asset({}))).toBe(true);
    expect(accepts(assetSchema, asset(change))).toBe(false);
  });

  it("reject an asset id of another kind, and keys they do not name", () => {
    expect(accepts(imageSchema, { alt: "", assetId: "pg_shop" })).toBe(false);
    expect(accepts(imageSchema, { alt: "", caption: "Hi" })).toBe(false);
  });
});

/** The leaf kinds a site is made of; the walk below knows nothing else. */
const leafKinds = new Set(["string", "number", "boolean", "enum", "literal", "unknown"]);

/**
 * Every object schema reachable from `schema`, with where it was found, and every
 * place where the walk met a wrapper or kind it does not know (which would let a
 * loose object hide behind it): those are collected in `unknown`, never skipped.
 */
function objectsIn(
  schema: z.ZodType,
  where: string,
  unknown: string[],
  seen = new Set<z.ZodType>(),
): [string, z.ZodObject][] {
  if (seen.has(schema)) return [];
  seen.add(schema);
  const found: [string, z.ZodObject][] = [];
  const visit = (child: z.ZodType, at: string) =>
    found.push(...objectsIn(child, at, unknown, seen));
  if (schema instanceof z.ZodObject) {
    found.push([where, schema]);
    for (const key of Object.keys(schema.shape)) {
      visit(schema.shape[key] as z.ZodType, `${where}.${key}`);
    }
  } else if (schema instanceof z.ZodArray) {
    visit(schema.element as z.ZodType, `${where}[]`);
  } else if (schema instanceof z.ZodRecord) {
    visit(schema.valueType as z.ZodType, `${where}{}`);
  } else if (schema instanceof z.ZodUnion) {
    for (const [index, option] of (schema.options as readonly z.ZodType[]).entries()) {
      visit(option, `${where}|${index}`);
    }
  } else if (schema instanceof z.ZodExactOptional) {
    visit(schema.unwrap() as z.ZodType, where);
  } else if (!leafKinds.has(schema.def.type)) {
    unknown.push(`${where} (${schema.def.type})`);
  }
  return found;
}

describe("strictness", () => {
  const unknown: string[] = [];
  const objects = [
    ...objectsIn(siteSchema, "site", unknown),
    ...objectsIn(linkSchema, "link", unknown),
    ...objectsIn(imageSchema, "image", unknown),
  ];

  it("knows every kind of schema it meets, so it cannot skip past a loose object", () => {
    expect(unknown).toEqual([]);
  });

  it("would notice an unknown wrapper rather than skip it", () => {
    const found: string[] = [];
    objectsIn(z.strictObject({ a: z.object({}).nullable() }), "probe", found);
    expect(found).toEqual(["probe.a (nullable)"]);
  });

  it("reaches every object in a site, the shared value types included", () => {
    const places = objects.map(([where]) => where);
    for (const place of [
      "site",
      "site.brief",
      "site.brand.color",
      "site.brand.type",
      "site.brand.voice",
      "site.shared",
      "site.shared.header",
      "site.pages[]",
      "site.pages[].sections[]",
      "site.assets{}",
      "site.unconfirmed[]",
      "link",
      "link.to|2",
      "image",
    ]) {
      expect(places).toContain(place);
    }
  });

  it("rejects unknown keys on every one of them", () => {
    const loose = objects
      .filter(([, schema]) => !(schema.def.catchall instanceof z.ZodNever))
      .map(([where]) => where);
    expect(loose).toEqual([]);
  });
});

describe("text that must not be empty", () => {
  const page = { id: "pg_a", slug: "a", title: "A", description: "", sections: [] };
  it.each([
    ["a page title", pageSchema, page, { ...page, title: "" }],
    [
      "a word to avoid",
      brandSchema.shape.voice,
      { tone: "", avoid: ["cheap"] },
      { tone: "", avoid: [""] },
    ],
    [
      "a goal in the brief",
      briefSchema,
      { description: "A bakery", goals: ["calls"] },
      { description: "A bakery", goals: [""] },
    ],
    [
      "the brief's description",
      briefSchema,
      { description: "A", goals: [] },
      { description: "", goals: [] },
    ],
  ])("is refused for %s", (_name, schema, good, bad) => {
    expect(accepts(schema as z.ZodType, good)).toBe(true);
    expect(accepts(schema as z.ZodType, bad)).toBe(false);
  });
});
