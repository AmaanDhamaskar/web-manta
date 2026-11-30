import { describe, expect, it } from "vitest";

import { bakerySite, makeBakerySite, testRegistry } from "../fixtures";
import type { Section, Site, UnconfirmedFact } from "../schema/site";
import { applyOp } from "./apply";
import { opTypes, type Op, type OpType } from "./schema";
import { freezeDeep, plainSentenceProblems } from "./test-support";
import { touches, type NodeRef } from "./touches";

const showcase = (id: string) =>
  ({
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
  }) as Section;

const fact = (id: string, sectionId: string, path: (string | number)[] = ["heading"]) =>
  ({ id, sectionId, path, reason: "A guess." }) as UnconfirmedFact;

/** The bakery with a detail to check in the header and one more in the bread section. */
const site: Site = freezeDeep({
  ...makeBakerySite(),
  unconfirmed: [
    ...makeBakerySite().unconfirmed,
    fact("fact_toptitle", "sec_header", ["siteTitle"]),
    fact("fact_breadhead", "sec_menubread"),
  ],
});

const page = (pageId: string): NodeRef => ({ kind: "page", pageId }) as NodeRef;
const section = (sectionId: string, place: string): NodeRef =>
  ({ kind: "section", sectionId, place }) as NodeRef;
const factRef = (factId: string, sectionId: string, place: string): NodeRef =>
  ({ kind: "fact", factId, sectionId, place }) as NodeRef;

/** For every operation type, an operation on `site` and exactly what it touches. */
const expected: { [T in OpType]: [Op, NodeRef[]][] } = {
  setSiteName: [[{ type: "setSiteName", name: "Crumb" }, [{ kind: "site" }]]],
  setSiteLanguage: [[{ type: "setSiteLanguage", language: "cy" }, [{ kind: "site" }]]],
  setBrief: [[{ type: "setBrief", patch: { tone: "Calm" } }, [{ kind: "brief" }]]],
  setBrand: [[{ type: "setBrand", patch: { radius: "none" } }, [{ kind: "brand" }]]],
  addPage: [
    [
      {
        type: "addPage",
        page: {
          id: "pg_new",
          slug: "new",
          title: "New",
          description: "",
          sections: [showcase("sec_new")],
        },
        index: 0,
      } as Op,
      [{ kind: "site" }, page("pg_new"), section("sec_new", "pg_new")],
    ],
  ],
  removePage: [
    [
      { type: "removePage", pageId: "pg_menu" } as Op,
      [
        { kind: "site" },
        page("pg_menu"),
        section("sec_menubread", "pg_menu"),
        factRef("fact_loafprice", "sec_menubread", "pg_menu"),
        factRef("fact_breadhead", "sec_menubread", "pg_menu"),
      ],
    ],
  ],
  movePage: [
    [
      { type: "movePage", pageId: "pg_about", index: 0 } as Op,
      [{ kind: "site" }, page("pg_about")],
    ],
  ],
  updatePage: [
    [
      { type: "updatePage", pageId: "pg_about", patch: { title: "Story" } } as Op,
      [page("pg_about")],
    ],
  ],
  addSection: [
    [
      { type: "addSection", pageId: "pg_about", section: showcase("sec_new"), index: 1 } as Op,
      [page("pg_about"), section("sec_new", "pg_about")],
    ],
  ],
  removeSection: [
    [
      { type: "removeSection", sectionId: "sec_menubread" } as Op,
      [
        page("pg_menu"),
        section("sec_menubread", "pg_menu"),
        factRef("fact_loafprice", "sec_menubread", "pg_menu"),
        factRef("fact_breadhead", "sec_menubread", "pg_menu"),
      ],
    ],
  ],
  moveSection: [
    [
      { type: "moveSection", sectionId: "sec_menubread", toPageId: "pg_about", index: 0 } as Op,
      [
        page("pg_menu"),
        page("pg_about"),
        section("sec_menubread", "pg_menu"),
        section("sec_menubread", "pg_about"),
      ],
    ],
    [
      { type: "moveSection", sectionId: "sec_homexmas", toPageId: "pg_home", index: 0 } as Op,
      [page("pg_home"), section("sec_homexmas", "pg_home")],
    ],
  ],
  duplicateSection: [
    [
      {
        type: "duplicateSection",
        sectionId: "sec_menubread",
        newSectionId: "sec_copy",
        newFactIds: ["fact_c1", "fact_c2"],
      } as Op,
      [
        page("pg_menu"),
        section("sec_copy", "pg_menu"),
        factRef("fact_c1", "sec_copy", "pg_menu"),
        factRef("fact_c2", "sec_copy", "pg_menu"),
      ],
    ],
  ],
  setHidden: [
    [
      { type: "setHidden", sectionId: "sec_homehero", hidden: true } as Op,
      [section("sec_homehero", "pg_home")],
    ],
    [
      { type: "setHidden", sectionId: "sec_footer", hidden: true } as Op,
      [section("sec_footer", "footer")],
    ],
  ],
  replaceShared: [
    [
      {
        type: "replaceShared",
        slot: "header",
        section: {
          id: "sec_newtop",
          block: "test-masthead",
          layout: "bar",
          props: { siteTitle: "A", menu: [] },
        },
      } as Op,
      [
        section("sec_header", "header"),
        section("sec_newtop", "header"),
        factRef("fact_toptitle", "sec_header", "header"),
      ],
    ],
  ],
  addAsset: [
    [
      {
        type: "addAsset",
        asset: {
          id: "ast_new",
          hash: "c".repeat(64),
          type: "image/png",
          width: 1,
          height: 1,
          bytes: 1,
          name: "a.png",
        },
      } as Op,
      [{ kind: "asset", assetId: "ast_new" } as NodeRef],
    ],
  ],
  removeAsset: [
    [
      { type: "removeAsset", assetId: "ast_shopfront" } as Op,
      [{ kind: "asset", assetId: "ast_shopfront" } as NodeRef],
    ],
  ],
  flagUnconfirmed: [
    [
      { type: "flagUnconfirmed", fact: fact("fact_new", "sec_footer", ["note"]) },
      [factRef("fact_new", "sec_footer", "footer")],
    ],
  ],
  confirmFact: [
    [
      { type: "confirmFact", factId: "fact_loafprice" } as Op,
      [factRef("fact_loafprice", "sec_menubread", "pg_menu")],
    ],
    [
      { type: "confirmFact", factId: "fact_toptitle" } as Op,
      [factRef("fact_toptitle", "sec_header", "header")],
    ],
  ],
  setProp: [
    [
      { type: "setProp", sectionId: "sec_menubread", path: ["heading"], value: "Loaves" } as Op,
      [section("sec_menubread", "pg_menu")],
    ],
    [
      {
        type: "setProp",
        sectionId: "sec_menubread",
        path: ["items", 0],
        value: { title: "Rye", detail: "", tags: [] },
      } as Op,
      [section("sec_menubread", "pg_menu"), factRef("fact_loafprice", "sec_menubread", "pg_menu")],
    ],
    [
      { type: "setProp", sectionId: "sec_menubread", path: ["items", 0, "price"], value: 5 } as Op,
      [section("sec_menubread", "pg_menu")],
    ],
    [
      { type: "setProp", sectionId: "sec_menubread", path: ["items", 0, "price"] } as Op,
      [section("sec_menubread", "pg_menu"), factRef("fact_loafprice", "sec_menubread", "pg_menu")],
    ],
    [
      { type: "setProp", sectionId: "sec_footer", path: ["contact"], value: null } as Op,
      [section("sec_footer", "footer")],
    ],
  ],
  insertItem: [
    [
      { type: "insertItem", sectionId: "sec_menubread", path: ["items"], index: 0 } as Op,
      [section("sec_menubread", "pg_menu"), factRef("fact_loafprice", "sec_menubread", "pg_menu")],
    ],
    [
      { type: "insertItem", sectionId: "sec_menubread", path: ["items"], index: 1 } as Op,
      [section("sec_menubread", "pg_menu")],
    ],
    [
      { type: "insertItem", sectionId: "sec_header", path: ["menu"], index: 5 } as Op,
      [section("sec_header", "header")],
    ],
  ],
  removeItem: [
    [
      { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 0 } as Op,
      [section("sec_menubread", "pg_menu"), factRef("fact_loafprice", "sec_menubread", "pg_menu")],
    ],
    [
      { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 2 } as Op,
      [section("sec_menubread", "pg_menu")],
    ],
  ],
  moveItem: [
    [
      { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: 2, to: 0 } as Op,
      [section("sec_menubread", "pg_menu"), factRef("fact_loafprice", "sec_menubread", "pg_menu")],
    ],
    [
      { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: 1, to: 2 } as Op,
      [section("sec_menubread", "pg_menu")],
    ],
  ],
  setLayout: [
    [
      { type: "setLayout", sectionId: "sec_menubread", layout: "split" } as Op,
      [
        section("sec_menubread", "pg_menu"),
        factRef("fact_loafprice", "sec_menubread", "pg_menu"),
        factRef("fact_breadhead", "sec_menubread", "pg_menu"),
      ],
    ],
    [
      { type: "setLayout", sectionId: "sec_menubread", layout: "stacked" } as Op,
      [section("sec_menubread", "pg_menu")],
    ],
    [
      {
        type: "setLayout",
        sectionId: "sec_homehero",
        layout: "split",
        props: {
          heading: "Fresh bread",
          body: "",
          picture: { alt: "" },
          style: { spacing: "normal", highlight: false },
          side: "left",
        },
      } as Op,
      [section("sec_homehero", "pg_home")],
    ],
  ],
};

const cases = opTypes.flatMap((type) =>
  expected[type].map(([op, refs]) => [type, op, refs] as const),
);

describe("touches", () => {
  it.each(cases)("%s touches exactly the nodes it changes", (_, op, refs) => {
    expect(applyOp(site, op, testRegistry, "owner").ok).toBe(true);
    expect(touches(freezeDeep(op), site)).toStrictEqual({ ok: true, value: refs });
  });

  it("lists every node once", () => {
    for (const [, op] of cases) {
      const result = touches(op, site);
      if (!result.ok) throw new Error(result.error.message);
      const keys = result.value.map((ref) => JSON.stringify(ref));
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it.each<[string, Op, unknown[]]>([
    ["page", { type: "removePage", pageId: "pg_gone" } as Op, ["pageId"]],
    ["page", { type: "movePage", pageId: "pg_gone", index: 0 } as Op, ["pageId"]],
    ["page", { type: "updatePage", pageId: "pg_gone", patch: {} } as Op, ["pageId"]],
    [
      "page",
      { type: "addSection", pageId: "pg_gone", section: showcase("sec_new"), index: 0 } as Op,
      ["pageId"],
    ],
    ["section", { type: "removeSection", sectionId: "sec_gone" } as Op, ["sectionId"]],
    [
      "section",
      { type: "moveSection", sectionId: "sec_gone", toPageId: "pg_home", index: 0 } as Op,
      ["sectionId"],
    ],
    [
      "page",
      { type: "moveSection", sectionId: "sec_homehero", toPageId: "pg_gone", index: 0 } as Op,
      ["toPageId"],
    ],
    [
      "section",
      {
        type: "duplicateSection",
        sectionId: "sec_gone",
        newSectionId: "sec_x",
        newFactIds: [] as string[],
      } as unknown as Op,
      ["sectionId"],
    ],
    ["section", { type: "setHidden", sectionId: "sec_gone", hidden: true } as Op, ["sectionId"]],
    [
      "section",
      { type: "flagUnconfirmed", fact: fact("fact_new", "sec_gone") },
      ["fact", "sectionId"],
    ],
    ["fact", { type: "confirmFact", factId: "fact_gone" } as Op, ["factId"]],
    ["asset", { type: "removeAsset", assetId: "ast_gone" } as Op, ["assetId"]],
    [
      "section",
      { type: "setProp", sectionId: "sec_gone", path: ["heading"], value: "A" } as Op,
      ["sectionId"],
    ],
    [
      "section",
      { type: "insertItem", sectionId: "sec_gone", path: ["items"], index: 0 } as Op,
      ["sectionId"],
    ],
    [
      "section",
      { type: "removeItem", sectionId: "sec_gone", path: ["items"], index: 0 } as Op,
      ["sectionId"],
    ],
    [
      "section",
      { type: "moveItem", sectionId: "sec_gone", path: ["items"], from: 0, to: 1 } as Op,
      ["sectionId"],
    ],
    ["section", { type: "setLayout", sectionId: "sec_gone", layout: "split" } as Op, ["sectionId"]],
  ])("answers unknown-node, never throwing, for a %s the site does not have", (kind, op, path) => {
    const result = touches(op, site);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "unknown-node", path, node: { kind } },
    });
    if (!result.ok) expect(plainSentenceProblems(result.error.message)).toEqual([]);
  });

  it("reads the operation as applying does", () => {
    expect(touches({ type: "setSiteName", name: "" }, site)).toMatchObject({
      ok: false,
      error: { code: "invalid-op" },
    });
    expect(touches({ type: "nothing" }, site)).toMatchObject({
      ok: false,
      error: { code: "invalid-op" },
    });
    expect(touches(null, site)).toMatchObject({ ok: false, error: { code: "invalid-op" } });
  });

  it("does not change the site", () => {
    const fresh = freezeDeep(makeBakerySite());
    for (const [, op] of cases) touches(op, fresh);
    expect(fresh).toStrictEqual(bakerySite);
  });
});
