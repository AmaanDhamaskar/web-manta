import { describe, expect, it } from "vitest";

import { bakerySite, makeBakerySite, makeMinimalSite, testRegistry } from "../fixtures";
import type { Page, Site } from "../schema/site";
import { applyOp } from "./apply";
import type { Op } from "./schema";
import { freezeDeep, plainSentenceProblems, roundTrip } from "./test-support";

const frozen = () => freezeDeep(makeBakerySite());

const newPage = (overrides: Partial<Page> = {}): Page =>
  ({
    id: "pg_new",
    slug: "gallery",
    title: "Gallery",
    description: "",
    sections: [],
    ...overrides,
  }) as Page;

const showcase = (id: string) => ({
  id,
  block: "test-showcase",
  layout: "split",
  props: {
    heading: "Our cakes",
    body: "",
    picture: { alt: "" },
    style: { spacing: "normal", highlight: false },
    side: "left",
  },
});

/** The bakery with extra pages up to `count`. */
function siteWithPages(count: number): Site {
  const site = makeBakerySite();
  const pages = [...site.pages];
  for (let index = pages.length; index < count; index += 1) {
    pages.push(
      newPage({ id: `pg_p${index}` as Page["id"], slug: `p${index}`, title: `Page ${index}` }),
    );
  }
  return freezeDeep({ ...site, pages });
}

function expectRefused(site: Site, op: unknown, code: string, path?: unknown[]) {
  const result = applyOp(site, op, testRegistry, "owner");
  expect(result.ok).toBe(false);
  if (result.ok) return "";
  expect(result.error.code).toBe(code);
  if (path) expect(result.error.path).toEqual(path);
  expect(plainSentenceProblems(result.error.message)).toEqual([]);
  return result.error.message;
}

describe("addPage", () => {
  it("adds a page at its place in the menu, and the inverse removes it strictly", () => {
    const op = { type: "addPage", page: newPage(), index: 2 };
    const result = roundTrip(bakerySite, op, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    const ids = result.value.applied.site.pages.map((page) => page.id);
    expect(ids).toEqual(["pg_home", "pg_menu", "pg_new", "pg_cakes", "pg_about", "pg_contact"]);
    expect(result.value.applied.inverse).toStrictEqual([{ type: "removePage", pageId: "pg_new" }]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("adds a page with sections, each checked against its block", () => {
    const op = {
      type: "addPage",
      page: newPage({ sections: [showcase("sec_a"), showcase("sec_b")] as Page["sections"] }),
      index: 5,
    } as Op;
    const result = roundTrip(bakerySite, op, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.pages[5]?.sections.map((section) => section.id)).toEqual([
      "sec_a",
      "sec_b",
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("refuses a page when the site already has the most pages it can hold", () => {
    const message = expectRefused(
      siteWithPages(30),
      { type: "addPage", page: newPage(), index: 0 },
      "limit-reached",
    );
    expect(message).toBe(
      "Your site already has 30 pages, the most it can hold. Remove a page before adding another.",
    );
  });

  it("refuses a place past the end of the menu", () => {
    const message = expectRefused(
      frozen(),
      { type: "addPage", page: newPage(), index: 6 },
      "out-of-range",
      ["index"],
    );
    expect(message).toBe(
      "Your site has 5 pages, so there's no such place in the menu. Choose a place from the first page to the last.",
    );
    expect(
      applyOp(frozen(), { type: "addPage", page: newPage(), index: 5 }, testRegistry, "owner").ok,
    ).toBe(true);
  });

  it("refuses a page id already in use", () => {
    const result = applyOp(
      frozen(),
      { type: "addPage", page: newPage({ id: "pg_menu" as Page["id"] }), index: 0 },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "id-taken", path: ["page", "id"], node: { kind: "page", id: "pg_menu" } },
    });
    expectRefused(
      frozen(),
      { type: "addPage", page: newPage({ id: "pg_menu" as Page["id"] }), index: 0 },
      "id-taken",
    );
  });

  it("refuses an address another page has, naming that page", () => {
    const message = expectRefused(
      frozen(),
      { type: "addPage", page: newPage({ slug: "about" }), index: 0 },
      "slug-taken",
      ["page", "slug"],
    );
    expect(message).toBe(
      "The page “About us” already has that address. Choose a different address for this page.",
    );
  });

  it("refuses a second page with no address, which would be a second home page", () => {
    const message = expectRefused(
      frozen(),
      { type: "addPage", page: newPage({ slug: "" }), index: 0 },
      "slug-taken",
    );
    expect(message).toBe(
      "The page “Home” is already your home page, and a site has only one. Give this page an address, or give the page “Home” one first.",
    );
  });

  it.each([
    ["on another page", "sec_menubread"],
    ["at the top of every page", "sec_header"],
    ["at the bottom of every page", "sec_footer"],
  ])("refuses a section whose id a section %s already has", (_, id) => {
    const page = newPage({ sections: [showcase(id)] as Page["sections"] });
    const result = applyOp(frozen(), { type: "addPage", page, index: 0 }, testRegistry, "owner");
    expect(result).toMatchObject({
      ok: false,
      error: { code: "id-taken", path: ["page", "sections", 0, "id"] },
    });
  });

  it("refuses two sections with the same id on the page being added", () => {
    const page = newPage({
      sections: [showcase("sec_twin"), showcase("sec_twin")] as Page["sections"],
    });
    expectRefused(frozen(), { type: "addPage", page, index: 0 }, "id-taken", [
      "page",
      "sections",
      1,
      "id",
    ]);
  });

  it("refuses a section whose content doesn't fit its block, with the field's path", () => {
    const bad = showcase("sec_bad");
    const page = newPage({
      sections: [{ ...bad, props: { ...bad.props, heading: "" } }] as Page["sections"],
    });
    const result = applyOp(frozen(), { type: "addPage", page, index: 0 }, testRegistry, "owner");
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "invalid-section",
        path: ["page", "sections", 0, "props", "heading"],
        field: ["heading"],
        message: "“Heading” is empty. Write something in it.",
      },
    });
  });

  it("refuses a section made for the top of every page", () => {
    const page = newPage({
      sections: [
        {
          id: "sec_top2",
          block: "test-masthead",
          layout: "bar",
          props: { siteTitle: "A", menu: [] },
        },
      ] as Page["sections"],
    });
    const message = expectRefused(
      frozen(),
      { type: "addPage", page, index: 0 },
      "invalid-section",
      ["page", "sections", 0],
    );
    expect(message).toBe(
      "“Test masthead” can't go on a page. Choose a section made for that place.",
    );
  });
});

describe("removePage", () => {
  it("removes a page with its sections and their details to check, and the inverse brings all back strictly", () => {
    const result = roundTrip(bakerySite, { type: "removePage", pageId: "pg_menu" }, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    const { site, inverse } = result.value.applied;
    expect(site.pages.map((page) => page.id)).not.toContain("pg_menu");
    expect(site.unconfirmed).toStrictEqual([]);
    expect(inverse).toStrictEqual([
      { type: "addPage", page: makeBakerySite().pages[1], index: 1 },
      { type: "flagUnconfirmed", fact: makeBakerySite().unconfirmed[0], index: 0 },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("puts back details from several sections at the places they had among others", () => {
    const base = makeBakerySite();
    const fact = (id: string, sectionId: string) => ({
      id,
      sectionId,
      path: ["heading"],
      reason: "A guess.",
    });
    const site = freezeDeep({
      ...base,
      unconfirmed: [
        fact("fact_a", "sec_homehero"),
        ...base.unconfirmed,
        fact("fact_b", "sec_aboutstory"),
        fact("fact_c", "sec_homebaked"),
      ],
    } as Site);
    const result = roundTrip(site, { type: "removePage", pageId: "pg_home" }, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.unconfirmed.map((entry) => entry.id)).toEqual([
      "fact_loafprice",
      "fact_b",
    ]);
    expect(result.value.restored).toStrictEqual(site);
  });

  it("removes the home page: one home page is a rule across pages, which the same change may restore", () => {
    const result = roundTrip(bakerySite, { type: "removePage", pageId: "pg_home" }, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.pages.some((page) => page.slug === "")).toBe(false);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("refuses to remove the only page", () => {
    const message = expectRefused(
      freezeDeep(makeMinimalSite()),
      { type: "removePage", pageId: "pg_only" },
      "limit-reached",
      ["pageId"],
    );
    expect(message).toBe(
      "The page “Home” is the only page in your site, and a site needs at least one. Add another page before removing this one.",
    );
  });

  it("refuses a page the site does not have", () => {
    const message = expectRefused(
      frozen(),
      { type: "removePage", pageId: "pg_gone" },
      "unknown-node",
      ["pageId"],
    );
    expect(message).toBe(
      "That page isn't in your site. It may have been removed. Choose another page and try again.",
    );
  });
});

describe("movePage", () => {
  it("moves a page in the menu, and the inverse moves it back strictly", () => {
    const result = roundTrip(
      bakerySite,
      { type: "movePage", pageId: "pg_contact", index: 1 },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.pages.map((page) => page.id)).toEqual([
      "pg_home",
      "pg_contact",
      "pg_menu",
      "pg_cakes",
      "pg_about",
    ]);
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "movePage", pageId: "pg_contact", index: 4 },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("moves a page to where it already is, with an inverse that does the same", () => {
    const result = roundTrip(
      bakerySite,
      { type: "movePage", pageId: "pg_cakes", index: 2 },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site).toStrictEqual(makeBakerySite());
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "movePage", pageId: "pg_cakes", index: 2 },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("refuses a place past the last page", () => {
    expectRefused(frozen(), { type: "movePage", pageId: "pg_menu", index: 5 }, "out-of-range", [
      "index",
    ]);
  });

  it("refuses a page the site does not have", () => {
    expectRefused(frozen(), { type: "movePage", pageId: "pg_gone", index: 0 }, "unknown-node", [
      "pageId",
    ]);
  });
});

describe("updatePage", () => {
  it("changes a page's name, address and description, and the inverse gives back the original strictly", () => {
    const op = {
      type: "updatePage",
      pageId: "pg_cakes",
      patch: { title: "Cakes", slug: "cakes", description: "" },
    };
    const result = roundTrip(bakerySite, op, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.pages[2]).toMatchObject({
      title: "Cakes",
      slug: "cakes",
      description: "",
    });
    expect(result.value.applied.inverse).toStrictEqual([
      {
        type: "updatePage",
        pageId: "pg_cakes",
        patch: {
          title: "Cake orders",
          slug: "cake-orders",
          description: makeBakerySite().pages[2]?.description,
        },
      },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("keeps a page's own address", () => {
    const result = roundTrip(
      bakerySite,
      { type: "updatePage", pageId: "pg_about", patch: { slug: "about" } },
      testRegistry,
    );
    expect(result.ok).toBe(true);
  });

  it("refuses an address another page has", () => {
    expectRefused(
      frozen(),
      { type: "updatePage", pageId: "pg_about", patch: { slug: "menu" } },
      "slug-taken",
      ["patch", "slug"],
    );
  });

  it("refuses to make a second home page, and allows it once the home page has an address", () => {
    expectRefused(
      frozen(),
      { type: "updatePage", pageId: "pg_about", patch: { slug: "" } },
      "slug-taken",
    );
    const result = roundTrip(
      bakerySite,
      { type: "updatePage", pageId: "pg_home", patch: { slug: "welcome" } },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    const next = applyOp(
      result.value.applied.site,
      { type: "updatePage", pageId: "pg_about", patch: { slug: "" } },
      testRegistry,
      "owner",
    );
    expect(next.ok).toBe(true);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("refuses an empty page name and an address written another way", () => {
    expectRefused(
      frozen(),
      { type: "updatePage", pageId: "pg_about", patch: { title: "" } },
      "invalid-op",
      ["patch", "title"],
    );
    const message = expectRefused(
      frozen(),
      { type: "updatePage", pageId: "pg_about", patch: { slug: "About Us" } },
      "invalid-op",
      ["patch", "slug"],
    );
    expect(message).toBe("“Page address” isn't filled in correctly. Change it and try again.");
  });

  it("refuses a page the site does not have", () => {
    expectRefused(
      frozen(),
      { type: "updatePage", pageId: "pg_gone", patch: { title: "A" } },
      "unknown-node",
      ["pageId"],
    );
  });
});
