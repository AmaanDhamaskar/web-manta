import { describe, expect, it } from "vitest";

import { bakerySite, makeBakerySite, testRegistry } from "../fixtures";
import type { Path } from "../schema/path";
import type { Site, UnconfirmedFact } from "../schema/site";
import { applyOp } from "./apply";
import { factsClearedBy } from "./clears";
import { opTypes } from "./schema";
import { applyAll, freezeDeep, strayFacts } from "./test-support";

/** A plain deep copy, as JSON gives. */
const jsonCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const fact = (id: string, sectionId: string, path: Path) =>
  ({ id, sectionId, path, reason: "The AI guessed this." }) as UnconfirmedFact;

/**
 * The bakery with details to check in the bread section: the first loaf's price
 * (the fixture's own), the whole list, the croissant's second tag, the heading,
 * and the same heading place in another section.
 */
const site: Site = freezeDeep({
  ...makeBakerySite(),
  unconfirmed: [
    ...makeBakerySite().unconfirmed,
    fact("fact_list", "sec_menubread", ["items"]),
    fact("fact_warm", "sec_menubread", ["items", 1, "tags", 1]),
    fact("fact_head", "sec_menubread", ["heading"]),
    fact("fact_otherhead", "sec_homebaked", ["heading"]),
  ],
});

/** What `factsClearedBy` lists for `op`, as fact ids. */
function cleared(op: unknown, at: Site = site): string[] {
  const result = factsClearedBy(op, at, testRegistry);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.map((confirm) => confirm.factId);
}

/**
 * Applies `op`, then the confirmations `factsClearedBy` lists, then all the
 * inverses in reverse: the site comes back strictly, and after each step every
 * detail points somewhere.
 */
function expectEditThenUndo(op: unknown, at: Site = site): void {
  const confirms = factsClearedBy(op, at, testRegistry);
  if (!confirms.ok) throw new Error(confirms.error.message);
  const steps: unknown[][] = [];
  let current = at;
  for (const next of [op, ...confirms.value]) {
    const applied = applyOp(current, next, testRegistry, "owner");
    if (!applied.ok) throw new Error(applied.error.message);
    current = applied.value.site;
    expect(strayFacts(current)).toEqual([]);
    steps.push(JSON.parse(JSON.stringify(applied.value.inverse)) as unknown[]);
  }
  for (const id of confirms.value.map((confirm) => confirm.factId)) {
    expect(current.unconfirmed.some((entry) => entry.id === id)).toBe(false);
  }
  const undone = applyAll(current, steps.reverse().flat(), testRegistry);
  if (!undone.ok) throw new Error(undone.error.message);
  expect(undone.value).toStrictEqual(at);
}

describe("factsClearedBy", () => {
  it("an edit at a detail's place clears it", () => {
    const op = {
      type: "setProp",
      sectionId: "sec_menubread",
      path: ["items", 0, "price"],
      value: 4,
    };
    expect(factsClearedBy(op, site, testRegistry)).toStrictEqual({
      ok: true,
      value: [{ type: "confirmFact", factId: "fact_loafprice" }],
    });
    expectEditThenUndo(op);
  });

  it("an edit above a detail (the entry, the list, the whole content) clears the details under it that stay", () => {
    const entry = {
      type: "setProp",
      sectionId: "sec_menubread",
      path: ["items", 0],
      value: { title: "Loaf", detail: "", price: 4, tags: [] },
    };
    expect(cleared(entry)).toEqual(["fact_loafprice"]);
    expectEditThenUndo(entry);
    const list = {
      type: "setProp",
      sectionId: "sec_menubread",
      path: ["items"],
      value: [
        { title: "Loaf", detail: "", price: 4, tags: [] },
        { title: "Bun", detail: "", tags: ["a", "b"] },
      ],
    };
    expect(cleared(list)).toEqual(["fact_loafprice", "fact_list", "fact_warm"]);
    expectEditThenUndo(list);
    const whole = {
      type: "setProp",
      sectionId: "sec_menubread",
      path: [],
      value: { ...(site.pages[1]?.sections[0]?.props as object), heading: "Loaves" },
    };
    expect(cleared(whole)).toEqual(["fact_loafprice", "fact_list", "fact_warm", "fact_head"]);
    expectEditThenUndo(whole);
  });

  it("a detail the edit removes is not listed: it is already gone", () => {
    const entry = {
      type: "setProp",
      sectionId: "sec_menubread",
      path: ["items", 0],
      value: { title: "Loaf", detail: "", tags: [] },
    };
    expect(cleared(entry)).toEqual([]);
    expectEditThenUndo(entry);
    const off = {
      type: "setProp",
      sectionId: "sec_menubread",
      path: ["items", 0, "price"],
      value: null,
    };
    expect(cleared(off)).toEqual([]);
    expectEditThenUndo(off);
    const start = { type: "setProp", sectionId: "sec_menubread", path: ["items", 1] };
    expect(cleared(start)).toEqual([]);
    expectEditThenUndo(start);
  });

  it("an owner's starting value equal to the value there keeps its details through the edit, and clears them", () => {
    // The croissant is exactly the list's starting entry, its name flagged (its
    // tags, and the detail on one of them, are gone).
    const base = jsonCopy(site);
    (base.pages[1]?.sections[0]?.props as { items: unknown[] }).items[1] = {
      title: "New item",
      detail: "",
      tags: [],
    };
    const flagged = freezeDeep({
      ...base,
      unconfirmed: [
        ...base.unconfirmed.filter((one) => one.id !== "fact_warm"),
        fact("fact_new", "sec_menubread", ["items", 1, "title"]),
      ],
    });
    const entry = { type: "setProp", sectionId: "sec_menubread", path: ["items", 1] };
    // The edit itself keeps the detail, whoever sends it...
    const kept = applyOp(flagged, entry, testRegistry, "ai");
    expect(kept.ok && kept.value.site.unconfirmed).toStrictEqual(flagged.unconfirmed);
    // ...and the owner's clearing lists it, so the owner's change still clears it.
    expect(cleared(entry, flagged)).toEqual(["fact_new"]);
    expectEditThenUndo(entry, flagged);
  });

  it("an edit inside a detail's value (one entry of a list flagged as a whole) clears nothing", () => {
    const op = {
      type: "setProp",
      sectionId: "sec_menubread",
      path: ["items", 2, "title"],
      value: "Bun",
    };
    expect(cleared(op)).toEqual([]);
    expectEditThenUndo(op);
  });

  it("an edit beside a detail clears nothing, nor one at the same place in another section", () => {
    for (const op of [
      { type: "setProp", sectionId: "sec_menubread", path: ["body"], value: "Fresh." },
      { type: "setProp", sectionId: "sec_menubread", path: ["items", 1, "tags", 0], value: "Hot" },
      { type: "setProp", sectionId: "sec_menubread", path: ["items", 1, "title"], value: "Pain" },
    ]) {
      expect(cleared(op)).toEqual([]);
      expectEditThenUndo(op);
    }
    const other = {
      type: "setProp",
      sectionId: "sec_homebaked",
      path: ["heading"],
      value: "Today",
    };
    expect(cleared(other)).toEqual(["fact_otherhead"]);
    expectEditThenUndo(other);
  });

  it("adding, removing or moving entries clears nothing, beside a flagged entry or in a flagged list", () => {
    for (const op of [
      { type: "insertItem", sectionId: "sec_menubread", path: ["items"], index: 1 },
      {
        type: "insertItem",
        sectionId: "sec_menubread",
        path: ["items", 1, "tags"],
        index: 0,
        value: "Hot",
      },
      { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 2 },
      { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 0 },
      { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: 0, to: 2 },
    ]) {
      expect(cleared(op)).toEqual([]);
      expectEditThenUndo(op);
    }
  });

  it("a layout change that keeps what the layouts share clears nothing; one with new content clears what stays", () => {
    const keep = { type: "setLayout", sectionId: "sec_menubread", layout: "split" };
    expect(cleared(keep)).toEqual([]);
    expectEditThenUndo(keep);
    const props = {
      heading: "Bread",
      body: "",
      picture: { alt: "" },
      style: { spacing: "normal", highlight: false },
      side: "left",
    };
    const given = { type: "setLayout", sectionId: "sec_menubread", layout: "split", props };
    expect(cleared(given)).toEqual(["fact_head"]);
    expectEditThenUndo(given);
  });

  it("an edit in a shared section clears the details there", () => {
    const at = freezeDeep({
      ...makeBakerySite(),
      unconfirmed: [fact("fact_title", "sec_header", ["siteTitle"])],
    });
    const op = { type: "setProp", sectionId: "sec_header", path: ["siteTitle"], value: "Crumb" };
    expect(cleared(op, at)).toEqual(["fact_title"]);
    expectEditThenUndo(op, at);
  });

  it("every operation outside a section clears nothing", () => {
    const ops: unknown[] = [
      { type: "setSiteName", name: "Crumb" },
      { type: "setSiteLanguage", language: "cy" },
      { type: "setBrief", patch: { tone: "Calm" } },
      { type: "setBrand", patch: { radius: "none" } },
      { type: "movePage", pageId: "pg_menu", index: 0 },
      { type: "updatePage", pageId: "pg_menu", patch: { title: "Bread" } },
      { type: "setHidden", sectionId: "sec_menubread", hidden: true },
      { type: "moveSection", sectionId: "sec_menubread", toPageId: "pg_home", index: 0 },
      { type: "removeSection", sectionId: "sec_menubread" },
      { type: "removePage", pageId: "pg_menu" },
      { type: "confirmFact", factId: "fact_head" },
      {
        type: "flagUnconfirmed",
        fact: fact("fact_new", "sec_menubread", ["body"]),
      },
    ];
    for (const op of ops) expect(cleared(op)).toEqual([]);
    expect(opTypes.length).toBe(23);
  });

  it("gives the error applying would give, and never throws", () => {
    const refused = { type: "setProp", sectionId: "sec_menubread", path: ["heading"], value: "" };
    const result = factsClearedBy(refused, site, testRegistry);
    expect(result).toStrictEqual(applyOp(site, refused, testRegistry, "owner"));
    expect(result).toMatchObject({ ok: false, error: { code: "invalid-section" } });
    // An operation that clears nothing when accepted is still applied first, so
    // one that applying refuses gives applying's error: a list operation, and
    // one outside a section.
    for (const [op, code] of [
      [
        { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 9 },
        "out-of-range",
      ],
      [
        { type: "moveItem", sectionId: "sec_menubread", path: ["heading"], from: 0, to: 0 },
        "unknown-node",
      ],
      [{ type: "removePage", pageId: "pg_gone" }, "unknown-node"],
    ] as const) {
      const refusal = factsClearedBy(op, site, testRegistry);
      expect(refusal).toStrictEqual(applyOp(site, op, testRegistry, "owner"));
      expect(refusal).toMatchObject({ ok: false, error: { code } });
    }
    expect(factsClearedBy({ type: "nothing" }, site, testRegistry)).toMatchObject({
      ok: false,
      error: { code: "invalid-op" },
    });
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error("boom");
        },
      },
    );
    expect(() => factsClearedBy(hostile, site, testRegistry)).not.toThrow();
    expect(factsClearedBy(hostile, site, testRegistry)).toMatchObject({ ok: false });
    const brokenSite = new Proxy(makeBakerySite(), {
      get() {
        throw new Error("boom");
      },
    });
    expect(
      factsClearedBy(
        { type: "setProp", sectionId: "sec_menubread", path: ["heading"], value: "A" },
        brokenSite,
        testRegistry,
      ),
    ).toMatchObject({ ok: false, error: { code: "fault" } });
  });

  it("is pure: the site is not changed, and the same answer comes twice", () => {
    const op = { type: "setProp", sectionId: "sec_menubread", path: ["items"], value: [] };
    const first = factsClearedBy(op, site, testRegistry);
    expect(factsClearedBy(op, jsonCopy(site), testRegistry)).toStrictEqual(first);
    expect(site.unconfirmed).toHaveLength(5);
    expect(bakerySite.unconfirmed).toHaveLength(1);
  });
});
