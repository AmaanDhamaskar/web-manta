import { describe, expect, it } from "vitest";

import { bakerySite, makeBakerySite, testRegistry } from "../fixtures";
import type { Section, Site, UnconfirmedFact } from "../schema/site";
import { applyOp } from "./apply";
import type { Op } from "./schema";
import { freezeDeep, plainSentenceProblems, roundTrip } from "./test-support";

const frozen = () => freezeDeep(makeBakerySite());

const showcase = (id: string, heading = "Our cakes") =>
  ({
    id,
    block: "test-showcase",
    layout: "split",
    props: {
      heading,
      body: "",
      picture: { alt: "" },
      style: { spacing: "normal", highlight: false },
      side: "left",
    },
  }) as Section;

const fact = (id: string, sectionId: string, path: (string | number)[] = ["heading"]) =>
  ({ id, sectionId, path, reason: "The AI guessed this." }) as UnconfirmedFact;

/** The bakery with more details to check: two in the menu's bread section around one elsewhere. */
function bakeryWithFacts(): Site {
  const site = makeBakerySite();
  return freezeDeep({
    ...site,
    unconfirmed: [
      ...site.unconfirmed,
      fact("fact_aboutyear", "sec_aboutstory", ["body"]),
      fact("fact_breadhead", "sec_menubread"),
      fact("fact_toptitle", "sec_header", ["siteTitle"]),
    ],
  });
}

/** The bakery with page `pageIndex` filled to forty sections. */
function fullPage(pageIndex: number): Site {
  const site = makeBakerySite();
  const page = site.pages[pageIndex];
  if (!page) throw new Error("no page");
  const sections = [...page.sections];
  for (let index = sections.length; index < 40; index += 1)
    sections.push(showcase(`sec_fill${index}`));
  const pages = site.pages.slice();
  pages[pageIndex] = { ...page, sections };
  return freezeDeep({ ...site, pages });
}

function expectRefused(site: Site, op: unknown, code: string, path?: unknown[]): string {
  const result = applyOp(site, op, testRegistry, "owner");
  expect(result.ok).toBe(false);
  if (result.ok) return "";
  expect(result.error.code).toBe(code);
  if (path) expect(result.error.path).toEqual(path);
  expect(plainSentenceProblems(result.error.message)).toEqual([]);
  return result.error.message;
}

const sectionIds = (site: Site, pageIndex: number) =>
  site.pages[pageIndex]?.sections.map((section) => section.id);

describe("addSection", () => {
  it("adds a section at its place on a page, and the inverse removes it strictly", () => {
    const op = {
      type: "addSection",
      pageId: "pg_home",
      section: showcase("sec_new"),
      index: 1,
    };
    const result = roundTrip(bakerySite, op, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    expect(sectionIds(result.value.applied.site, 0)).toEqual([
      "sec_homehero",
      "sec_new",
      "sec_homebaked",
      "sec_homexmas",
    ]);
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "removeSection", sectionId: "sec_new" },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("stores the section exactly as written, sharing nothing with the operation", () => {
    const section = showcase("sec_new");
    const result = applyOp(
      frozen(),
      { type: "addSection", pageId: "pg_home", section, index: 0 },
      testRegistry,
      "owner",
    );
    if (!result.ok) throw new Error(result.error.message);
    const stored = result.value.site.pages[0]?.sections[0];
    expect(stored).toStrictEqual(section);
    expect(stored).not.toBe(section);
    expect(stored?.props).not.toBe(section.props);
  });

  it.each([
    ["at the top of every page", "sec_header"],
    ["at the bottom of every page", "sec_footer"],
    ["on another page", "sec_cakesorder"],
  ])("refuses a section id that a section %s already has", (_, id) => {
    const result = applyOp(
      frozen(),
      { type: "addSection", pageId: "pg_home", section: showcase(id), index: 0 },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "id-taken", path: ["section", "id"], node: { kind: "section", id } },
    });
    expectRefused(
      frozen(),
      { type: "addSection", pageId: "pg_home", section: showcase(id), index: 0 },
      "id-taken",
    );
  });

  it("refuses a place past the bottom of the page", () => {
    const message = expectRefused(
      frozen(),
      { type: "addSection", pageId: "pg_menu", section: showcase("sec_new"), index: 2 },
      "out-of-range",
      ["index"],
    );
    expect(message).toBe(
      "The page “Menu” has 1 section, so there's no such place on it. Choose a place from the top of the page to the bottom.",
    );
  });

  it("refuses a section on a page that is full", () => {
    const message = expectRefused(
      fullPage(1),
      { type: "addSection", pageId: "pg_menu", section: showcase("sec_new"), index: 0 },
      "limit-reached",
    );
    expect(message).toBe(
      "The page “Menu” already has 40 sections, the most a page can hold. Remove one, or put this section on another page.",
    );
  });

  it("refuses a page the site does not have, and takes only a page: the shared sections are replaced", () => {
    expectRefused(
      frozen(),
      { type: "addSection", pageId: "pg_gone", section: showcase("sec_new"), index: 0 },
      "unknown-node",
      ["pageId"],
    );
    const message = expectRefused(
      frozen(),
      { type: "addSection", pageId: "header", section: showcase("sec_new"), index: 0 },
      "invalid-op",
      ["pageId"],
    );
    expect(message).toBe("“Page” isn't filled in correctly. Change it and try again.");
  });

  it("refuses content that doesn't fit the block, with the field's path inside the section", () => {
    const section = showcase("sec_new", "x".repeat(81));
    const result = applyOp(
      frozen(),
      { type: "addSection", pageId: "pg_home", section, index: 0 },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "invalid-section",
        path: ["section", "props", "heading"],
        field: ["heading"],
        message: "“Heading” is too long. Shorten it to 80 characters or fewer.",
        problems: [{ path: ["section", "props", "heading"] }],
      },
    });
  });

  it("refuses a section made for the bottom of every page, a block that doesn't exist and a layout it doesn't have", () => {
    const footer = { id: "sec_new", block: "test-baseboard", layout: "plain", props: { note: "" } };
    expect(
      expectRefused(
        frozen(),
        { type: "addSection", pageId: "pg_home", section: footer, index: 0 },
        "invalid-section",
        ["section"],
      ),
    ).toBe("“Test baseboard” can't go on a page. Choose a section made for that place.");
    expectRefused(
      frozen(),
      {
        type: "addSection",
        pageId: "pg_home",
        section: { ...showcase("sec_new"), block: "test-nothing" },
        index: 0,
      },
      "invalid-section",
    );
    expectRefused(
      frozen(),
      {
        type: "addSection",
        pageId: "pg_home",
        section: { ...showcase("sec_new"), layout: "wide" },
        index: 0,
      },
      "invalid-section",
    );
  });

  it("refuses -0 in the content as an ordinary problem, named by the field's label", () => {
    const stacked = {
      id: "sec_new",
      block: "test-showcase",
      layout: "stacked",
      props: {
        heading: "Prices",
        body: "",
        picture: { alt: "" },
        style: { spacing: "normal", highlight: false },
        items: [{ title: "Loaf", detail: "", price: -0, tags: [] }],
      },
    };
    const result = applyOp(
      frozen(),
      { type: "addSection", pageId: "pg_home", section: stacked, index: 0 },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "invalid-section",
        path: ["section", "props", "items", 0, "price"],
        field: ["items", 0, "price"],
        message: "“Price” isn't filled in correctly. Change it and try again.",
      },
    });
  });
});

describe("removeSection", () => {
  it("removes a section and the details to check in it, and the inverse brings both back strictly", () => {
    const site = bakeryWithFacts();
    const result = roundTrip(
      site,
      { type: "removeSection", sectionId: "sec_menubread" },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    const { site: after, inverse } = result.value.applied;
    expect(sectionIds(after, 1)).toEqual([]);
    expect(after.unconfirmed.map((entry) => entry.id)).toEqual(["fact_aboutyear", "fact_toptitle"]);
    expect(inverse).toStrictEqual([
      { type: "addSection", pageId: "pg_menu", section: site.pages[1]?.sections[0], index: 0 },
      { type: "flagUnconfirmed", fact: site.unconfirmed[0], index: 0 },
      { type: "flagUnconfirmed", fact: site.unconfirmed[2], index: 2 },
    ]);
    expect(result.value.restored).toStrictEqual(site);
  });

  it.each([
    [
      "sec_header",
      "The section at the top of every page can't be removed, because every site has one. You can change what's in it, choose another kind of section for it, or hide it.",
    ],
    [
      "sec_footer",
      "The section at the bottom of every page can't be removed, because every site has one. You can change what's in it, choose another kind of section for it, or hide it.",
    ],
  ])("refuses to remove the shared section %s", (sectionId, words) => {
    expect(
      expectRefused(frozen(), { type: "removeSection", sectionId }, "shared-section", [
        "sectionId",
      ]),
    ).toBe(words);
  });

  it("refuses a section the site does not have", () => {
    const message = expectRefused(
      frozen(),
      { type: "removeSection", sectionId: "sec_gone" },
      "unknown-node",
      ["sectionId"],
    );
    expect(message).toBe(
      "That section isn't in your site. It may have been removed. Choose another section and try again.",
    );
  });
});

describe("moveSection", () => {
  it("moves a section on its page, and the inverse moves it back strictly", () => {
    const result = roundTrip(
      bakerySite,
      { type: "moveSection", sectionId: "sec_homehero", toPageId: "pg_home", index: 2 },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(sectionIds(result.value.applied.site, 0)).toEqual([
      "sec_homebaked",
      "sec_homexmas",
      "sec_homehero",
    ]);
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "moveSection", sectionId: "sec_homehero", toPageId: "pg_home", index: 0 },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("moves a section to another page, keeping its details to check, and the inverse moves it back strictly", () => {
    const site = bakeryWithFacts();
    const result = roundTrip(
      site,
      { type: "moveSection", sectionId: "sec_menubread", toPageId: "pg_home", index: 3 },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    const after = result.value.applied.site;
    expect(sectionIds(after, 0)).toEqual([
      "sec_homehero",
      "sec_homebaked",
      "sec_homexmas",
      "sec_menubread",
    ]);
    expect(sectionIds(after, 1)).toEqual([]);
    expect(after.unconfirmed).toBe(site.unconfirmed);
    expect(result.value.restored).toStrictEqual(site);
  });

  it("moves a section to where it already is, with an inverse that does the same", () => {
    const result = roundTrip(
      bakerySite,
      { type: "moveSection", sectionId: "sec_homebaked", toPageId: "pg_home", index: 1 },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site).toStrictEqual(makeBakerySite());
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("refuses a place past the bottom, on the same page and on another", () => {
    expectRefused(
      frozen(),
      { type: "moveSection", sectionId: "sec_homehero", toPageId: "pg_home", index: 3 },
      "out-of-range",
      ["index"],
    );
    expectRefused(
      frozen(),
      { type: "moveSection", sectionId: "sec_homehero", toPageId: "pg_menu", index: 2 },
      "out-of-range",
      ["index"],
    );
    expect(
      applyOp(
        frozen(),
        { type: "moveSection", sectionId: "sec_homehero", toPageId: "pg_menu", index: 1 },
        testRegistry,
        "owner",
      ).ok,
    ).toBe(true);
  });

  it("refuses a move to a page that is full, but not a move on that page", () => {
    expectRefused(
      fullPage(1),
      { type: "moveSection", sectionId: "sec_homehero", toPageId: "pg_menu", index: 0 },
      "limit-reached",
      ["toPageId"],
    );
    expect(
      applyOp(
        fullPage(1),
        { type: "moveSection", sectionId: "sec_menubread", toPageId: "pg_menu", index: 39 },
        testRegistry,
        "owner",
      ).ok,
    ).toBe(true);
  });

  it("refuses to move a shared section", () => {
    const message = expectRefused(
      frozen(),
      { type: "moveSection", sectionId: "sec_header", toPageId: "pg_home", index: 0 },
      "shared-section",
    );
    expect(message).toBe(
      "The section at the top of every page can't be moved, because it is shown on every page. You can change what's in it, or hide it.",
    );
  });

  it("refuses a section or a page the site does not have", () => {
    expectRefused(
      frozen(),
      { type: "moveSection", sectionId: "sec_gone", toPageId: "pg_home", index: 0 },
      "unknown-node",
      ["sectionId"],
    );
    expectRefused(
      frozen(),
      { type: "moveSection", sectionId: "sec_homehero", toPageId: "pg_gone", index: 0 },
      "unknown-node",
      ["toPageId"],
    );
  });
});

describe("duplicateSection", () => {
  it("copies a section to just below it, and the inverse removes the copy strictly", () => {
    const op = {
      type: "duplicateSection",
      sectionId: "sec_homehero",
      newSectionId: "sec_copy",
      newFactIds: [],
    };
    const result = roundTrip(bakerySite, op, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    const after = result.value.applied.site;
    expect(sectionIds(after, 0)).toEqual([
      "sec_homehero",
      "sec_copy",
      "sec_homebaked",
      "sec_homexmas",
    ]);
    const [original, copy] = after.pages[0]?.sections ?? [];
    expect(copy).toStrictEqual({ ...original, id: "sec_copy" });
    expect(copy?.props).not.toBe(original?.props);
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "removeSection", sectionId: "sec_copy" },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("copies the details to check in the section under the new ids, and the inverse removes those copies", () => {
    const site = bakeryWithFacts();
    const op = {
      type: "duplicateSection",
      sectionId: "sec_menubread",
      newSectionId: "sec_breadcopy",
      newFactIds: ["fact_c1", "fact_c2"],
    };
    const result = roundTrip(site, op, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    const added = result.value.applied.site.unconfirmed.slice(site.unconfirmed.length);
    expect(added).toStrictEqual([
      { ...site.unconfirmed[0], id: "fact_c1", sectionId: "sec_breadcopy" },
      { ...site.unconfirmed[2], id: "fact_c2", sectionId: "sec_breadcopy" },
    ]);
    expect(result.value.applied.site.unconfirmed.slice(0, site.unconfirmed.length)).toStrictEqual(
      site.unconfirmed,
    );
    expect(result.value.restored).toStrictEqual(site);
  });

  it("refuses new ids for the details that don't match the details in the section", () => {
    const site = bakeryWithFacts();
    const base = {
      type: "duplicateSection",
      sectionId: "sec_menubread",
      newSectionId: "sec_breadcopy",
    };
    expectRefused(site, { ...base, newFactIds: ["fact_c1"] }, "invalid-op", ["newFactIds"]);
    expectRefused(site, { ...base, newFactIds: ["fact_c1", "fact_c2", "fact_c3"] }, "invalid-op", [
      "newFactIds",
    ]);
  });

  it("refuses a new id for a detail already in use, or given twice", () => {
    const site = bakeryWithFacts();
    const base = {
      type: "duplicateSection",
      sectionId: "sec_menubread",
      newSectionId: "sec_breadcopy",
    };
    const taken = applyOp(
      site,
      { ...base, newFactIds: ["fact_c1", "fact_toptitle"] },
      testRegistry,
      "owner",
    );
    expect(taken).toMatchObject({
      ok: false,
      error: {
        code: "id-taken",
        path: ["newFactIds", 1],
        node: { kind: "fact", id: "fact_toptitle" },
      },
    });
    expectRefused(site, { ...base, newFactIds: ["fact_c1", "fact_c1"] }, "id-taken", [
      "newFactIds",
      1,
    ]);
  });

  it.each(["sec_header", "sec_footer", "sec_cakesorder", "sec_homehero"])(
    "refuses a new section id that %s already has",
    (newSectionId) => {
      expectRefused(
        frozen(),
        { type: "duplicateSection", sectionId: "sec_homehero", newSectionId, newFactIds: [] },
        "id-taken",
        ["newSectionId"],
      );
    },
  );

  it("refuses to copy a shared section", () => {
    const message = expectRefused(
      frozen(),
      {
        type: "duplicateSection",
        sectionId: "sec_footer",
        newSectionId: "sec_copy",
        newFactIds: [],
      },
      "shared-section",
    );
    expect(message).toBe(
      "The section at the bottom of every page can't be copied, because a site has only one. Add a new section to a page instead.",
    );
  });

  it("refuses a copy on a page that is full", () => {
    expectRefused(
      fullPage(1),
      {
        type: "duplicateSection",
        sectionId: "sec_menubread",
        newSectionId: "sec_copy",
        newFactIds: [],
      },
      "limit-reached",
    );
  });

  it("refuses a copy that would take the details to check over their limit", () => {
    const site = makeBakerySite();
    const many = Array.from({ length: 499 }, (_, index) =>
      fact(`fact_n${index}`, "sec_aboutstory"),
    );
    const crowded = freezeDeep({ ...site, unconfirmed: [...site.unconfirmed, ...many] });
    expectRefused(
      crowded,
      {
        type: "duplicateSection",
        sectionId: "sec_menubread",
        newSectionId: "sec_copy",
        newFactIds: ["fact_c1"],
      },
      "limit-reached",
    );
  });

  it("accepts a copy that brings the details to check to exactly their limit", () => {
    const site = makeBakerySite();
    const many = Array.from({ length: 498 }, (_, index) =>
      fact(`fact_n${index}`, "sec_aboutstory"),
    );
    const crowded = freezeDeep({ ...site, unconfirmed: [...site.unconfirmed, ...many] });
    const result = roundTrip(
      crowded,
      {
        type: "duplicateSection",
        sectionId: "sec_menubread",
        newSectionId: "sec_copy",
        newFactIds: ["fact_c1"],
      },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.unconfirmed).toHaveLength(500);
    expect(result.value.restored).toStrictEqual(crowded);
  });

  it("refuses a section the site does not have", () => {
    expectRefused(
      frozen(),
      { type: "duplicateSection", sectionId: "sec_gone", newSectionId: "sec_copy", newFactIds: [] },
      "unknown-node",
    );
  });
});

describe("setHidden", () => {
  it("hides a shown section, writing true, and the inverse leaves the key out again", () => {
    const result = roundTrip(
      bakerySite,
      { type: "setHidden", sectionId: "sec_homehero", hidden: true },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.pages[0]?.sections[0]?.hidden).toBe(true);
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "setHidden", sectionId: "sec_homehero", hidden: null },
    ]);
    expect(Object.hasOwn(result.value.restored.pages[0]?.sections[0] ?? {}, "hidden")).toBe(false);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("shows a hidden section by leaving the key out with null, and the inverse hides it again", () => {
    const result = roundTrip(
      bakerySite,
      { type: "setHidden", sectionId: "sec_homexmas", hidden: null },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(Object.hasOwn(result.value.applied.site.pages[0]?.sections[2] ?? {}, "hidden")).toBe(
      false,
    );
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "setHidden", sectionId: "sec_homexmas", hidden: true },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("writes false as given, and the inverse puts back exactly what was there", () => {
    const result = roundTrip(
      bakerySite,
      { type: "setHidden", sectionId: "sec_homexmas", hidden: false },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.pages[0]?.sections[2]?.hidden).toBe(false);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
    const back = roundTrip(
      result.value.applied.site,
      { type: "setHidden", sectionId: "sec_homexmas", hidden: true },
      testRegistry,
    );
    if (!back.ok) throw new Error(back.error.message);
    expect(back.value.applied.inverse).toStrictEqual([
      { type: "setHidden", sectionId: "sec_homexmas", hidden: false },
    ]);
    expect(back.value.restored).toStrictEqual(result.value.applied.site);
  });

  it.each(["sec_header", "sec_footer"])(
    "hides the shared section %s on every page",
    (sectionId) => {
      const result = roundTrip(
        bakerySite,
        { type: "setHidden", sectionId, hidden: true },
        testRegistry,
      );
      if (!result.ok) throw new Error(result.error.message);
      const shared = result.value.applied.site.shared;
      expect((sectionId === "sec_header" ? shared.header : shared.footer).hidden).toBe(true);
      expect(result.value.restored).toStrictEqual(makeBakerySite());
    },
  );

  it("refuses a section the site does not have", () => {
    expectRefused(
      frozen(),
      { type: "setHidden", sectionId: "sec_gone", hidden: true },
      "unknown-node",
      ["sectionId"],
    );
  });
});

describe("replaceShared", () => {
  const masthead = (id: string) => ({
    id,
    block: "test-masthead",
    layout: "bar",
    props: { siteTitle: "Crumb", menu: [] },
  });

  it("replaces the section at the top of every page, removing its details, and the inverse brings back both strictly", () => {
    const site = bakeryWithFacts();
    const op = { type: "replaceShared", slot: "header", section: masthead("sec_newtop") } as Op;
    const result = roundTrip(site, op, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    const after = result.value.applied.site;
    expect(after.shared.header.id).toBe("sec_newtop");
    expect(after.shared.footer).toBe(site.shared.footer);
    expect(after.unconfirmed.map((entry) => entry.id)).toEqual([
      "fact_loafprice",
      "fact_aboutyear",
      "fact_breadhead",
    ]);
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "replaceShared", slot: "header", section: site.shared.header },
      { type: "flagUnconfirmed", fact: site.unconfirmed[3], index: 3 },
    ]);
    expect(result.value.restored).toStrictEqual(site);
  });

  it("replaces the section at the bottom of every page", () => {
    const section = {
      id: "sec_newbottom",
      block: "test-baseboard",
      layout: "plain",
      props: { note: "Hello" },
    };
    const result = roundTrip(
      bakerySite,
      { type: "replaceShared", slot: "footer", section },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.shared.footer).toStrictEqual(section);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("refuses a section not made for that place, with the block's own words", () => {
    const message = expectRefused(
      frozen(),
      { type: "replaceShared", slot: "footer", section: masthead("sec_newtop") },
      "invalid-section",
      ["section"],
    );
    expect(message).toBe(
      "“Test masthead” can't go at the bottom of every page. Choose a section made for that place.",
    );
    expectRefused(
      frozen(),
      { type: "replaceShared", slot: "header", section: showcase("sec_newtop") },
      "invalid-section",
    );
  });

  it("refuses content that doesn't fit the block, with the field's path", () => {
    const section = { ...masthead("sec_newtop"), props: { siteTitle: "", menu: [] } };
    const result = applyOp(
      frozen(),
      { type: "replaceShared", slot: "header", section },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "invalid-section",
        field: ["siteTitle"],
        path: ["section", "props", "siteTitle"],
      },
    });
  });

  it.each(["sec_header", "sec_footer", "sec_menubread"])(
    "refuses a new id that %s already has",
    (id) => {
      expectRefused(
        frozen(),
        { type: "replaceShared", slot: "header", section: masthead(id) },
        "id-taken",
        ["section", "id"],
      );
    },
  );

  it("refuses a place that is neither the top nor the bottom", () => {
    expectRefused(
      frozen(),
      { type: "replaceShared", slot: "middle", section: masthead("sec_newtop") },
      "invalid-op",
      ["slot"],
    );
  });
});
