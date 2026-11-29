import { describe, expect, it } from "vitest";

import { layoutOf, validateSection, type Placement } from "../registry";
import { emailAddressSchema, isSafeLinkAddress, webAddressSchema } from "../schema/addresses";
import { startingValueAt } from "../schema/fields";
import { getAtPath } from "../schema/path";
import { siteSchema, type Section, type Site } from "../schema/site";
import {
  bakerySite,
  makeBakerySite,
  makeMinimalSite,
  minimalSite,
  testFonts,
  testRegistry,
} from "./index";

const sites: [string, Site, () => Site][] = [
  ["bakery", bakerySite, makeBakerySite],
  ["minimal", minimalSite, makeMinimalSite],
];

const placedSections = (site: Site): [Placement, Section][] => [
  ["header", site.shared.header],
  ["footer", site.shared.footer],
  ...site.pages.flatMap((page) =>
    page.sections.map((section): [Placement, Section] => ["page", section]),
  ),
];

/** Every value inside `root` that satisfies `test`, with its path. */
function collect(
  root: unknown,
  test: (value: Record<string, unknown>) => boolean,
  path: (string | number)[] = [],
): { path: (string | number)[]; value: Record<string, unknown> }[] {
  if (Array.isArray(root))
    return root.flatMap((item, index) => collect(item, test, [...path, index]));
  if (typeof root !== "object" || root === null) return [];
  const record = root as Record<string, unknown>;
  const here = test(record) ? [{ path, value: record }] : [];
  return [
    ...here,
    ...Object.entries(record).flatMap(([key, value]) => collect(value, test, [...path, key])),
  ];
}

const isLinkTarget = (value: Record<string, unknown>) =>
  typeof value.kind === "string" && ("pageId" in value || "sectionId" in value);
const isImage = (value: Record<string, unknown>) => typeof value.alt === "string";

describe.each(sites)("the %s fixture", (_name, site, make) => {
  it("parses with the site schema", () => {
    expect(siteSchema.safeParse(site).success).toBe(true);
  });

  it("names a block and layout in the test registry for every section, whose props pass that block's schema", () => {
    for (const [placement, section] of placedSections(site)) {
      const block = testRegistry.get(section.block);
      expect(block, section.id).toBeDefined();
      if (!block) continue;
      const layout = layoutOf(block, section.layout);
      expect(layout, section.id).toBeDefined();
      expect(layout?.schema.safeParse(section.props).success, section.id).toBe(true);
      expect(validateSection(section, testRegistry, { placement }).ok, section.id).toBe(true);
    }
  });

  // A test helper standing in for the invariants (M1-T03), not a product function.
  it("holds every invariant the document lists", () => {
    const sectionIds = placedSections(site).map(([, section]) => section.id);
    const pageIds = site.pages.map((page) => page.id);
    const factIds = site.unconfirmed.map((fact) => fact.id);
    const ids = [site.id, ...pageIds, ...sectionIds, ...Object.keys(site.assets), ...factIds];
    expect(new Set(ids).size).toBe(ids.length);

    const slugs = site.pages.map((page) => page.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs.filter((slug) => slug === "")).toHaveLength(1);

    for (const { path, value } of collect(site, isLinkTarget)) {
      if (value.kind === "page") expect(pageIds, path.join(".")).toContain(value.pageId);
      if (value.kind === "section") expect(sectionIds, path.join(".")).toContain(value.sectionId);
    }
    for (const { path, value } of collect(site, isImage)) {
      if (value.assetId !== undefined) {
        expect(Object.keys(site.assets), path.join(".")).toContain(value.assetId);
      }
    }
    for (const fact of site.unconfirmed) {
      const section = placedSections(site).find(([, candidate]) => candidate.id === fact.sectionId);
      expect(section, fact.id).toBeDefined();
      expect(getAtPath(section?.[1].props, fact.path).found, fact.id).toBe(true);
    }
    const fonts = testFonts.map((font) => font.id);
    expect(fonts).toContain(site.brand.type.heading);
    expect(fonts).toContain(site.brand.type.body);
  });

  it("uses what M1-T06 added: a decorative picture, safe addresses, bare addresses and starting values", () => {
    const images = collect(site, isImage).map(({ value }) => value);
    expect(images.some((image) => image.decorative === true && image.alt === "")).toBe(true);
    // Every address a link leads to, and every address in formatted text, is on the allow-list.
    const targets = collect(site, (value) => typeof value.kind === "string" && !("to" in value));
    for (const { path, value } of targets) {
      if (value.kind === "url") expect(isSafeLinkAddress(value.href), path.join(".")).toBe(true);
      if (value.kind === "phone") {
        expect(isSafeLinkAddress(`tel:${String(value.number)}`), path.join(".")).toBe(true);
      }
      if (value.kind === "email") {
        expect(isSafeLinkAddress(`mailto:${String(value.address)}`), path.join(".")).toBe(true);
      }
    }
    for (const [, section] of placedSections(site)) {
      for (const [, address] of JSON.stringify(section.props).matchAll(/\]\(([^)]*)\)/gu)) {
        expect(isSafeLinkAddress(address), address).toBe(true);
      }
    }
    const footer = site.shared.footer.props as { messagesTo?: string; bookingPage?: string };
    expect(emailAddressSchema.safeParse(footer.messagesTo).success).toBe(true);
    expect(webAddressSchema.safeParse(footer.bookingPage).success).toBe(true);
    // A new item for the first page's first list, and the section still validates.
    const copy = make();
    const section = copy.pages[0]?.sections.find((entry) => entry.layout === "stacked");
    const schema =
      section &&
      testRegistry.get(section.block)?.layouts.find((layout) => layout.id === "stacked")?.schema;
    if (!section || !schema) throw new Error("No stacked section");
    const item = startingValueAt(schema, ["items", 0]);
    expect(item.found).toBe(true);
    (section.props as { items: unknown[] }).items.unshift(item.found ? item.value : undefined);
    expect(validateSection(section, testRegistry, { placement: "page" }).ok).toBe(true);
  });

  it("gives a fresh copy each time, and keeps the shared value frozen", () => {
    const first = make();
    const second = make();
    expect(first).toEqual(site);
    expect(first).not.toBe(second);
    first.name = "Changed";
    first.pages[0]?.sections.splice(0);
    const props = second.shared.header.props as { siteTitle: string };
    props.siteTitle = "Also changed";
    expect(make()).toEqual(site);
    expect(Object.isFrozen(site.pages[0])).toBe(true);
    expect(Object.isFrozen(site.shared.header.props)).toBe(true);
    expect(() => {
      (site as { name: string }).name = "No";
    }).toThrow(TypeError);
  });
});

describe("the bakery fixture", () => {
  const site = bakerySite;

  it("is the five-page bakery in Leeds from scenario S1", () => {
    expect(site.brief.description).toBe(
      "A neighbourhood bakery in Leeds that takes cake orders by phone",
    );
    expect(site.pages.map((page) => page.slug)).toEqual([
      "",
      "menu",
      "cake-orders",
      "about",
      "contact",
    ]);
  });

  it("has what tests downstream need: links to pages and to a section, pictures with and without a file, a hidden section and a fact", () => {
    const targets = collect(site, isLinkTarget).map(({ value }) => value.kind);
    expect(targets).toContain("page");
    expect(targets).toContain("section");
    const linkKinds = collect(site, (value) => typeof value.kind === "string").map(
      ({ value }) => value.kind,
    );
    for (const kind of ["page", "section", "url", "phone", "email"])
      expect(linkKinds).toContain(kind);
    const images = collect(site, isImage).map(({ value }) => value);
    expect(images.some((image) => image.assetId !== undefined)).toBe(true);
    expect(images.some((image) => image.assetId === undefined)).toBe(true);
    expect(site.pages.flatMap((page) => page.sections).some((section) => section.hidden)).toBe(
      true,
    );
    expect(site.unconfirmed).toHaveLength(1);
    const layouts = new Set(
      site.pages.flatMap((page) => page.sections.map((section) => section.layout)),
    );
    expect(layouts).toEqual(new Set(["stacked", "split"]));
  });
});

describe("the minimal fixture", () => {
  it("has one page with one section", () => {
    expect(minimalSite.pages).toHaveLength(1);
    expect(minimalSite.pages[0]?.sections).toHaveLength(1);
    expect(minimalSite.assets).toEqual({});
    expect(minimalSite.unconfirmed).toEqual([]);
  });
});
