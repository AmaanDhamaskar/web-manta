// One row for every entry in `limits`: a value at the limit is accepted and one
// past it is rejected, so loosening or removing any limit fails a test.

import { describe, expect, it } from "vitest";
import * as z from "zod";

import { makeBakerySite } from "../fixtures";
import { createRefMapper, maxResolveDepth, seededRandom } from "../ids";
import { assetSchema } from "./asset";
import { findFieldProblems } from "./fields";
import { field } from "./labels";
import { limits } from "./limits";
import { pathSchema } from "./path";
import { blockTypeSchema, layoutIdSchema, siteSchema } from "./site";
import { imageSchema, linkSchema, richTextSchema } from "./values";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** The bakery site with one value replaced. */
function siteWith(path: (string | number)[], value: Json): unknown {
  const site = JSON.parse(JSON.stringify(makeBakerySite())) as Json;
  let current = site;
  for (const segment of path.slice(0, -1)) {
    current = (current as Record<string, Json>)[segment] as Json;
  }
  (current as Record<string, Json>)[path[path.length - 1] as string] = value;
  return site;
}

const text = (length: number) => "a".repeat(length);
const list = <T>(length: number, make: (index: number) => T) =>
  Array.from({ length }, (_, i) => make(i));

const asset = (id: string) => ({
  id,
  hash: "a".repeat(64),
  type: "image/png",
  width: 10,
  height: 10,
  bytes: 100,
  name: "a.png",
});

const page = (index: number) => ({
  id: `pg_p${index}`,
  slug: index === 0 ? "" : `p${index}`,
  title: "Page",
  description: "",
  sections: [],
});

const section = (index: number) => ({
  id: `sec_s${index}`,
  block: "test-showcase",
  layout: "stacked",
  props: {},
});

const fact = (index: number) => ({
  id: `fact_f${index}`,
  sectionId: "sec_menubread",
  path: ["items", 0, "price"],
  reason: "Check it.",
});

/** A phone number of `length` characters with 15 digits. */
const phone = (length: number) => `+1${" ".repeat(length - 30)} 2 3 4 5 6 7 8 9 0 1 2 3 4 5`;

/** A valid language tag of exactly `length` characters: "en" and subtags of 2–8 letters. */
function languageTag(length: number): string {
  let rest = length - 2;
  const subtags: string[] = [];
  while (rest > 9 && rest - 9 >= 3) {
    subtags.push("abcdefgh");
    rest -= 9;
  }
  if (rest > 0) subtags.push("abcdefgh".slice(0, rest - 1));
  return ["en", ...subtags].join("-");
}

interface Row {
  /** A schema the values are parsed with; or `accepts`, for a limit that is not a schema's. */
  schema?: z.ZodType;
  accepts?: (value: unknown) => boolean;
  at: (limit: number) => unknown;
  over: (limit: number) => unknown;
}

/** A block schema of `count` labelled fields. */
const wideSchema = (count: number) =>
  z.strictObject(
    Object.fromEntries(
      list(count, (index) => [`f${index}`, field(z.boolean(), { label: "F", help: "F." })]),
    ),
  );
const notTooLarge = (schema: unknown) =>
  !findFieldProblems(schema as z.ZodType).some((problem) =>
    problem.problem.startsWith("is too large"),
  );

const site = (path: (string | number)[], make: (n: number) => Json): Row => ({
  schema: siteSchema,
  at: (limit) => siteWith(path, make(limit)),
  over: (limit) => siteWith(path, make(limit + 1)),
});

const rows: Record<keyof typeof limits, Row> = {
  siteName: site(["name"], text),
  language: site(["language"], languageTag),
  briefDescription: site(["brief", "description"], text),
  briefField: site(["brief", "location"], text),
  briefGoals: site(["brief", "goals"], (n) => list(n, () => "calls")),
  briefGoal: site(["brief", "goals"], (n) => [text(n)]),
  voiceTone: site(["brand", "voice", "tone"], text),
  voiceAvoid: site(["brand", "voice", "avoid"], (n) => list(n, () => "artisanal")),
  voiceAvoidItem: site(["brand", "voice", "avoid"], (n) => [text(n)]),
  pages: site(["pages"], (n) => list(n, page)),
  slug: site(["pages", 1, "slug"], text),
  pageTitle: site(["pages", 1, "title"], text),
  pageDescription: site(["pages", 1, "description"], text),
  sectionsPerPage: site(["pages", 1, "sections"], (n) => list(n, section)),
  blockType: { schema: blockTypeSchema, at: text, over: (n) => text(n + 1) },
  layoutId: { schema: layoutIdSchema, at: text, over: (n) => text(n + 1) },
  assets: site(["assets"], (n) =>
    Object.fromEntries(list(n, (i) => [`ast_a${i}`, asset(`ast_a${i}`)])),
  ),
  assetName: {
    schema: assetSchema,
    at: (n) => ({ ...asset("ast_a"), name: text(n) }),
    over: (n) => ({ ...asset("ast_a"), name: text(n + 1) }),
  },
  assetDimension: {
    schema: assetSchema,
    at: (n) => ({ ...asset("ast_a"), width: n, height: n }),
    over: (n) => ({ ...asset("ast_a"), height: n + 1 }),
  },
  assetBytes: {
    schema: assetSchema,
    at: (n) => ({ ...asset("ast_a"), bytes: n }),
    over: (n) => ({ ...asset("ast_a"), bytes: n + 1 }),
  },
  unconfirmed: site(["unconfirmed"], (n) => list(n, fact)),
  factReason: site(["unconfirmed", 0, "reason"], text),
  linkLabel: {
    schema: linkSchema,
    at: (n) => ({ label: text(n), to: { kind: "page", pageId: "pg_a" } }),
    over: (n) => ({ label: text(n + 1), to: { kind: "page", pageId: "pg_a" } }),
  },
  url: {
    schema: linkSchema,
    at: (n) => ({ label: "a", to: { kind: "url", href: `https://example.com/${text(n - 20)}` } }),
    over: (n) => ({ label: "a", to: { kind: "url", href: `https://example.com/${text(n - 19)}` } }),
  },
  phone: {
    schema: linkSchema,
    at: (n) => ({ label: "a", to: { kind: "phone", number: phone(n) } }),
    over: (n) => ({ label: "a", to: { kind: "phone", number: phone(n + 1) } }),
  },
  email: {
    schema: linkSchema,
    at: (n) => ({ label: "a", to: { kind: "email", address: `${text(n - 12)}@example.com` } }),
    over: (n) => ({ label: "a", to: { kind: "email", address: `${text(n - 11)}@example.com` } }),
  },
  imageAlt: {
    schema: imageSchema,
    at: (n) => ({ alt: text(n) }),
    over: (n) => ({ alt: text(n + 1) }),
  },
  imageWanted: {
    schema: imageSchema,
    at: (n) => ({ alt: "", wanted: text(n) }),
    over: (n) => ({ alt: "", wanted: text(n + 1) }),
  },
  richText: { schema: richTextSchema, at: text, over: (n) => text(n + 1) },
  listItems: { schema: pathSchema, at: (n) => ["items", n], over: (n) => ["items", n + 1] },
  schemaFields: { accepts: notTooLarge, at: wideSchema, over: (n) => wideSchema(n + 1) },
  pathDepth: {
    schema: pathSchema,
    at: (n) => list(n, () => "a"),
    over: (n) => list(n + 1, () => "a"),
  },
};

describe("limits", () => {
  it("has a row for every limit", () => {
    expect(Object.keys(rows).sort()).toEqual(Object.keys(limits).sort());
  });

  it.each(Object.entries(rows))("%s: accepts the limit and rejects one past it", (key, row) => {
    const limit = limits[key as keyof typeof limits];
    const { schema } = row;
    const accepts =
      row.accepts ?? ((value: unknown) => schema !== undefined && schema.safeParse(value).success);
    expect(accepts(row.at(limit))).toBe(true);
    expect(accepts(row.over(limit))).toBe(false);
  });

  it("builds language tags and phone numbers of exactly the length asked", () => {
    expect(languageTag(35)).toHaveLength(35);
    expect(languageTag(36)).toHaveLength(36);
    expect(phone(30)).toHaveLength(30);
    expect(phone(31)).toHaveLength(31);
  });
});

describe("nesting", () => {
  it("is refused by the reference mapper past its depth, without exhausting the stack", () => {
    let deep: unknown = "ref:x";
    for (let index = 0; index < 20_000; index += 1) deep = [deep];
    const result = createRefMapper(seededRandom(1), new Set()).resolve(deep);
    expect(result).toMatchObject({ ok: false, error: { code: "too-deep", ref: "" } });
    if (result.ok) return;
    expect(result.error.path).toHaveLength(maxResolveDepth);

    let shallow: unknown = "text";
    for (let index = 0; index < maxResolveDepth; index += 1) shallow = { inner: shallow };
    expect(createRefMapper(seededRandom(1), new Set()).resolve(shallow).ok).toBe(true);
  });
});
