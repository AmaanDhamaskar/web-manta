// isWithinScope: for every operation type, in which scopes it is allowed (the
// table in docs/site-model.md, "Scope and locality"); the shared header and
// footer by place; the look, the brief, the site's own settings and the pictures
// outside every scope but the site; and plain errors, never a throw.

import { describe, expect, it } from "vitest";

import { makeBakerySite, testRegistry } from "./fixtures";
import { applyOp } from "./ops/apply";
import type { Op, OpType } from "./ops/schema";
import { freezeDeep, plainSentenceProblems } from "./ops/test-support";
import { touches } from "./ops/touches";
import type { Section, Site, UnconfirmedFact } from "./schema/site";
import { isWithinScope, scopeSchema, type Scope } from "./scope";

const fact = (id: string, sectionId: string, path: (string | number)[]) =>
  ({ id, sectionId, path, reason: "A guess." }) as UnconfirmedFact;

/** The bakery with a detail to check in the header and another in the bread section. */
const site: Site = freezeDeep({
  ...makeBakerySite(),
  unconfirmed: [
    ...makeBakerySite().unconfirmed,
    fact("fact_toptitle", "sec_header", ["siteTitle"]),
    fact("fact_breadhead", "sec_menubread", ["heading"]),
  ],
});

const scopes = {
  site: { kind: "site" },
  menu: { kind: "page", pageId: "pg_menu" },
  about: { kind: "page", pageId: "pg_about" },
  bread: { kind: "section", sectionId: "sec_menubread" },
  cakes: { kind: "section", sectionId: "sec_cakesorder" },
  header: { kind: "shared", slot: "header" },
  headerById: { kind: "section", sectionId: "sec_header" },
  footer: { kind: "shared", slot: "footer" },
} as unknown as Record<string, Scope>;
type ScopeName = keyof typeof scopes;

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

const masthead = (id: string) =>
  ({ id, block: "test-masthead", layout: "bar", props: { siteTitle: "New", menu: [] } }) as Section;

/** For every operation type, operations on `site` and the scopes each is inside. */
const table: { [T in OpType]: [Op, ScopeName[]][] } = {
  setSiteName: [[{ type: "setSiteName", name: "Crumb" }, ["site"]]],
  setSiteLanguage: [[{ type: "setSiteLanguage", language: "cy" }, ["site"]]],
  setBrief: [[{ type: "setBrief", patch: { tone: "Calm" } }, ["site"]]],
  setBrand: [[{ type: "setBrand", patch: { radius: "none" } }, ["site"]]],
  addPage: [
    [
      {
        type: "addPage",
        page: {
          id: "pg_new",
          slug: "new",
          title: "New",
          description: "",
          sections: [] as Section[],
        },
        index: 1,
      } as Op,
      ["site"],
    ],
  ],
  removePage: [[{ type: "removePage", pageId: "pg_menu" } as Op, ["site"]]],
  movePage: [[{ type: "movePage", pageId: "pg_menu", index: 0 } as Op, ["site"]]],
  updatePage: [
    [{ type: "updatePage", pageId: "pg_menu", patch: { title: "Bread" } } as Op, ["site", "menu"]],
    [
      {
        type: "updatePage",
        pageId: "pg_menu",
        patch: { slug: "bread", description: "All of it." },
      } as Op,
      ["site", "menu"],
    ],
  ],
  addSection: [
    [
      { type: "addSection", pageId: "pg_menu", section: showcase("sec_new"), index: 1 } as Op,
      ["site", "menu"],
    ],
  ],
  removeSection: [[{ type: "removeSection", sectionId: "sec_menubread" } as Op, ["site", "menu"]]],
  moveSection: [
    [
      { type: "moveSection", sectionId: "sec_menubread", toPageId: "pg_menu", index: 0 } as Op,
      ["site", "menu"],
    ],
    [
      { type: "moveSection", sectionId: "sec_menubread", toPageId: "pg_about", index: 0 } as Op,
      ["site"],
    ],
  ],
  duplicateSection: [
    [
      {
        type: "duplicateSection",
        sectionId: "sec_menubread",
        newSectionId: "sec_copy",
        newFactIds: ["fact_copya", "fact_copyb"],
      } as Op,
      ["site", "menu"],
    ],
  ],
  setHidden: [
    [
      { type: "setHidden", sectionId: "sec_menubread", hidden: true } as Op,
      ["site", "menu", "bread"],
    ],
    [
      { type: "setHidden", sectionId: "sec_header", hidden: true } as Op,
      ["site", "header", "headerById"],
    ],
  ],
  replaceShared: [
    [
      { type: "replaceShared", slot: "header", section: masthead("sec_newtop") },
      ["site", "header", "headerById"],
    ],
    [
      {
        type: "replaceShared",
        slot: "footer",
        section: {
          id: "sec_newbottom",
          block: "test-baseboard",
          layout: "plain",
          props: { note: "" },
        },
      } as Op,
      ["site", "footer"],
    ],
  ],
  addAsset: [
    [
      {
        type: "addAsset",
        asset: {
          id: "ast_new",
          hash: "b".repeat(64),
          type: "image/png",
          width: 1,
          height: 1,
          bytes: 1,
          name: "a.png",
        },
      } as Op,
      ["site"],
    ],
  ],
  removeAsset: [[{ type: "removeAsset", assetId: "ast_shopfront" } as Op, ["site"]]],
  flagUnconfirmed: [
    [
      { type: "flagUnconfirmed", fact: fact("fact_new", "sec_menubread", ["body"]) },
      ["site", "menu", "bread"],
    ],
    [
      { type: "flagUnconfirmed", fact: fact("fact_new", "sec_header", ["menu", 0]) },
      ["site", "header", "headerById"],
    ],
  ],
  confirmFact: [
    [{ type: "confirmFact", factId: "fact_loafprice" } as Op, ["site", "menu", "bread"]],
    [{ type: "confirmFact", factId: "fact_toptitle" } as Op, ["site", "header", "headerById"]],
  ],
  setProp: [
    [
      { type: "setProp", sectionId: "sec_menubread", path: ["heading"], value: "Loaves" } as Op,
      ["site", "menu", "bread"],
    ],
    [
      { type: "setProp", sectionId: "sec_header", path: ["siteTitle"], value: "Crumb" } as Op,
      ["site", "header", "headerById"],
    ],
    [
      { type: "setProp", sectionId: "sec_footer", path: ["note"], value: "Hi" } as Op,
      ["site", "footer"],
    ],
  ],
  insertItem: [
    [
      { type: "insertItem", sectionId: "sec_menubread", path: ["items"], index: 0 } as Op,
      ["site", "menu", "bread"],
    ],
  ],
  removeItem: [
    [
      { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 0 } as Op,
      ["site", "menu", "bread"],
    ],
  ],
  moveItem: [
    [
      { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: 0, to: 2 } as Op,
      ["site", "menu", "bread"],
    ],
  ],
  setLayout: [
    [
      { type: "setLayout", sectionId: "sec_menubread", layout: "split" } as Op,
      ["site", "menu", "bread"],
    ],
  ],
};

const cases = (Object.entries(table) as [OpType, [Op, ScopeName[]][]][]).flatMap(
  ([type, samples]) =>
    samples.map(([op, within], index) => [`${type} ${index + 1}`, op, within] as const),
);

describe("isWithinScope for every operation type and every kind of scope", () => {
  it.each(cases)("%s is inside exactly the scopes in the table", (_name, op, within) => {
    // Each sample is an operation the owner could make.
    expect(applyOp(site, op, testRegistry, "owner").ok).toBe(true);
    const touched = touches(op, site);
    if (!touched.ok) throw new Error(touched.error.message);
    for (const [name, scope] of Object.entries(scopes)) {
      const answer = isWithinScope(op, scope, site);
      if (!answer.ok) throw new Error(`${name}: ${answer.error.message}`);
      expect([name, answer.value.within]).toEqual([name, within.includes(name)]);
      if (!answer.value.within) {
        expect(answer.value.outside.length).toBeGreaterThan(0);
        for (const ref of answer.value.outside) expect(touched.value).toContainEqual(ref);
        expect(plainSentenceProblems(answer.value.message)).toEqual([]);
      }
    }
  });

  it("names what was selected when a change reaches beyond it", () => {
    const answer = isWithinScope(
      { type: "setBrand", patch: { radius: "none" } },
      scopes.menu as Scope,
      site,
    );
    expect(answer).toEqual({
      ok: true,
      value: {
        within: false,
        outside: [{ kind: "brand" }],
        message:
          "This change reaches beyond the page “Menu”, so it wasn't made. Change only the page “Menu”, or ask for a change to the whole site.",
      },
    });
    const header = isWithinScope({ type: "setSiteName", name: "A" }, scopes.header as Scope, site);
    expect(header.ok && !header.value.within && header.value.message).toMatch(
      /^This change reaches beyond the section at the top of every page/u,
    );
  });
});

describe("the shared header and footer, by place", () => {
  it("still covers the header after it is replaced, under its new id", () => {
    const replaced = applyOp(site, table.replaceShared[0]?.[0], testRegistry, "owner");
    if (!replaced.ok) throw new Error(replaced.error.message);
    const after = replaced.value.site;
    const edit = { type: "setProp", sectionId: "sec_newtop", path: ["siteTitle"], value: "Crumb" };
    expect(isWithinScope(edit, { kind: "shared", slot: "header" }, after)).toEqual({
      ok: true,
      value: { within: true },
    });
    expect(
      isWithinScope(edit, { kind: "section", sectionId: "sec_newtop" } as Scope, after),
    ).toEqual({
      ok: true,
      value: { within: true },
    });
    expect(isWithinScope(edit, { kind: "shared", slot: "footer" }, after)).toMatchObject({
      ok: true,
      value: { within: false },
    });
    // A scope that named the old header by its id names a section that is gone.
    expect(
      isWithinScope(edit, { kind: "section", sectionId: "sec_header" } as Scope, after),
    ).toMatchObject({
      ok: false,
      error: { code: "unknown-node", node: { kind: "section", id: "sec_header" } },
    });
  });

  it("keeps a page section's scope off the header, even for the same kind of change", () => {
    const edit = { type: "setHidden", sectionId: "sec_header", hidden: true };
    expect(isWithinScope(edit, scopes.bread as Scope, site)).toMatchObject({
      ok: true,
      value: { within: false },
    });
    expect(isWithinScope(edit, scopes.menu as Scope, site)).toMatchObject({
      ok: true,
      value: { within: false },
    });
  });
});

describe("errors, never a throw", () => {
  it("gives a plain error for a scope naming a page or a section the site does not have", () => {
    const op = { type: "setSiteName", name: "A" };
    const page = isWithinScope(op, { kind: "page", pageId: "pg_gone" } as Scope, site);
    expect(page).toMatchObject({
      ok: false,
      error: { code: "unknown-node", node: { kind: "page", id: "pg_gone" } },
    });
    const section = isWithinScope(op, { kind: "section", sectionId: "sec_gone" } as Scope, site);
    expect(section).toMatchObject({
      ok: false,
      error: { code: "unknown-node", node: { kind: "section", id: "sec_gone" } },
    });
    for (const answer of [page, section]) {
      if (!answer.ok) expect(plainSentenceProblems(answer.error.message)).toEqual([]);
    }
  });

  const throwing = Object.defineProperty({}, "kind", {
    enumerable: true,
    get() {
      throw new Error("read");
    },
  });
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();

  it.each([
    ["an unknown kind", { kind: "everything" }],
    ["a page scope without a page", { kind: "page" }],
    ["a page scope naming a section", { kind: "page", pageId: "sec_menubread" }],
    ["an extra key", { kind: "site", also: true }],
    ["a getter that throws", throwing],
    ["a revoked proxy", revoked],
    ["nothing", undefined],
  ])("gives a fault for a scope that is not one: %s", (_name, scope) => {
    const answer = isWithinScope({ type: "setSiteName", name: "A" }, scope as Scope, site);
    expect(answer).toMatchObject({
      ok: false,
      error: {
        code: "fault",
        message:
          "What you selected couldn't be read because of a fault in the builder, not anything you did, so nothing was changed. Select what you want changed and ask again.",
      },
    });
    if (!answer.ok) expect(plainSentenceProblems(answer.error.message)).toEqual([]);
  });

  it.each([
    ["an unknown type", { type: "everything" }],
    ["a malformed operation", { type: "setSiteName", name: "" }],
    ["a node the site does not have", { type: "removeSection", sectionId: "sec_gone" }],
    [
      "a getter that throws",
      Object.defineProperty({ type: "setSiteName" }, "name", {
        enumerable: true,
        get() {
          throw new Error("read");
        },
      }),
    ],
    ["a revoked proxy", revoked],
  ])("gives the error touches gives for an operation with %s", (_name, op) => {
    const touched = touches(op, site);
    expect(touched.ok).toBe(false);
    expect(isWithinScope(op, { kind: "site" }, site)).toStrictEqual(touched);
  });

  it("gives a fault, never a throw, for a site that throws", () => {
    const broken = Object.defineProperty<Site>({ ...site }, "pages", {
      get() {
        throw new Error("read");
      },
    });
    expect(
      isWithinScope({ type: "setSiteName", name: "A" }, scopes.menu as Scope, broken),
    ).toMatchObject({
      ok: false,
      error: { code: "fault" },
    });
  });

  it("changes nothing it is given and answers the same every time", () => {
    const op = freezeDeep({
      type: "setProp",
      sectionId: "sec_menubread",
      path: ["heading"],
      value: "A",
    });
    const scope = freezeDeep({ kind: "page", pageId: "pg_menu" } as Scope);
    const first = isWithinScope(op, scope, site);
    expect(isWithinScope(op, scope, site)).toStrictEqual(first);
    expect(first).toEqual({ ok: true, value: { within: true } });
  });

  it("offers the scope's schema for a caller that reads a scope from a request", () => {
    expect(scopeSchema.safeParse({ kind: "shared", slot: "header" }).success).toBe(true);
    expect(scopeSchema.safeParse({ kind: "shared", slot: "middle" }).success).toBe(false);
  });
});
