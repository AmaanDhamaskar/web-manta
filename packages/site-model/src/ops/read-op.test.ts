import { describe, expect, it } from "vitest";

import { bakerySite, testRegistry } from "../fixtures";
import type { PageId, SectionId } from "../ids";
import type { Site } from "../schema/site";
import { isWithinScope } from "../scope";
import { applyOp } from "./apply";
import { factsClearedBy } from "./clears";
import { contentCarried, readOp, readOperation } from "./read-op";
import { opTypes, type Op, type OpType } from "./schema";
import { freezeDeep } from "./test-support";
import { touches } from "./touches";

const structuredCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const section = {
  id: "sec_new",
  block: "test-masthead",
  layout: "bar",
  props: { siteTitle: "A", menu: [] },
};

describe("contentCarried", () => {
  it.each<[string, Op, (string | number)[][]]>([
    [
      "addSection",
      { type: "addSection", pageId: "pg_home", section, index: 0 } as Op,
      [["section", "props"]],
    ],
    [
      "replaceShared",
      { type: "replaceShared", slot: "header", section } as Op,
      [["section", "props"]],
    ],
    [
      "addPage",
      {
        type: "addPage",
        page: {
          id: "pg_new",
          slug: "new",
          title: "New",
          description: "",
          sections: [section, { ...section, id: "sec_two" }],
        },
        index: 0,
      } as Op,
      [
        ["page", "sections", 0, "props"],
        ["page", "sections", 1, "props"],
      ],
    ],
    [
      "setProp",
      { type: "setProp", sectionId: "sec_header", path: ["siteTitle"], value: "A" } as Op,
      [["value"]],
    ],
    [
      "setProp with no value",
      { type: "setProp", sectionId: "sec_header", path: ["siteTitle"] } as Op,
      [],
    ],
    [
      "insertItem",
      { type: "insertItem", sectionId: "sec_header", path: ["menu"], index: 0, value: {} } as Op,
      [["value"]],
    ],
    [
      "insertItem with no value",
      { type: "insertItem", sectionId: "sec_header", path: ["menu"], index: 0 } as Op,
      [],
    ],
    [
      "setLayout",
      { type: "setLayout", sectionId: "sec_header", layout: "bar", props: {} } as Op,
      [["props"]],
    ],
    [
      "setLayout with no content",
      { type: "setLayout", sectionId: "sec_header", layout: "bar" } as Op,
      [],
    ],
    ["setSiteName", { type: "setSiteName", name: "A" }, []],
  ])("%s: gives the paths of the content itself", (_, op, paths) => {
    expect(contentCarried(op)).toStrictEqual(paths);
  });
});

describe("readOp", () => {
  it("leaves a -0 in the content an operation writes to its block, and refuses one anywhere else", () => {
    expect(
      readOp({
        type: "setProp",
        sectionId: "sec_menubread",
        path: ["items", 0, "price"],
        value: -0,
      }),
    ).toMatchObject({ ok: true });
    expect(
      readOp({
        type: "setLayout",
        sectionId: "sec_menubread",
        layout: "split",
        props: { price: -0 },
      }),
    ).toMatchObject({ ok: true });
    for (const op of [
      { type: "setProp", sectionId: "sec_menubread", path: ["items", -0, "price"], value: 1 },
      { type: "insertItem", sectionId: "sec_menubread", path: ["items"], index: -0 },
      { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: 0, to: -0 },
    ]) {
      const result = applyOp(bakerySite, op, testRegistry, "owner");
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-op" } });
      if (!result.ok) {
        expect(result.error.message).toMatch(
          /isn't filled in correctly\. Change it and try again\.$/u,
        );
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Reading an operation once (readOperation), for a scope check and for applying
// ---------------------------------------------------------------------------

const stacked = {
  id: "sec_new",
  block: "test-showcase",
  layout: "split",
  props: {
    heading: "Our cakes",
    body: "",
    picture: { alt: "" },
    style: { spacing: "normal", highlight: false },
    side: "left",
  },
};

/** One operation of every type, valid against the bakery, each with the actor that may send it. */
const everyType: { [T in OpType]: { op: unknown; actor: "owner" | "ai" } } = {
  setSiteName: { op: { type: "setSiteName", name: "Crumb" }, actor: "ai" },
  setSiteLanguage: { op: { type: "setSiteLanguage", language: "cy" }, actor: "ai" },
  setBrief: { op: { type: "setBrief", patch: { location: null } }, actor: "owner" },
  setBrand: { op: { type: "setBrand", patch: { radius: "large" } }, actor: "ai" },
  addPage: {
    op: {
      type: "addPage",
      page: { id: "pg_new", slug: "new", title: "New", description: "", sections: [stacked] },
      index: 1,
    },
    actor: "owner",
  },
  removePage: { op: { type: "removePage", pageId: "pg_about" }, actor: "owner" },
  movePage: { op: { type: "movePage", pageId: "pg_home", index: 2 }, actor: "owner" },
  updatePage: {
    op: { type: "updatePage", pageId: "pg_about", patch: { title: "Our story" } },
    actor: "ai",
  },
  addSection: {
    op: { type: "addSection", pageId: "pg_about", section: stacked, index: 0 },
    actor: "ai",
  },
  removeSection: { op: { type: "removeSection", sectionId: "sec_homexmas" }, actor: "owner" },
  moveSection: {
    op: { type: "moveSection", sectionId: "sec_menubread", toPageId: "pg_cakes", index: 1 },
    actor: "owner",
  },
  duplicateSection: {
    op: {
      type: "duplicateSection",
      sectionId: "sec_menubread",
      newSectionId: "sec_copy",
      newFactIds: ["fact_copy"],
    },
    actor: "owner",
  },
  setHidden: { op: { type: "setHidden", sectionId: "sec_header", hidden: true }, actor: "ai" },
  replaceShared: {
    op: {
      type: "replaceShared",
      slot: "footer",
      section: { id: "sec_foot", block: "test-baseboard", layout: "plain", props: { note: "Hi" } },
    },
    actor: "owner",
  },
  addAsset: {
    op: {
      type: "addAsset",
      asset: {
        id: "ast_new",
        hash: "b".repeat(64),
        type: "image/gif",
        width: 1,
        height: 1,
        bytes: 1,
        name: "a.gif",
      },
    },
    actor: "owner",
  },
  removeAsset: { op: { type: "removeAsset", assetId: "ast_shopfront" }, actor: "owner" },
  flagUnconfirmed: {
    op: {
      type: "flagUnconfirmed",
      fact: { id: "fact_new", sectionId: "sec_header", path: ["siteTitle"], reason: "A guess." },
    },
    actor: "ai",
  },
  confirmFact: { op: { type: "confirmFact", factId: "fact_loafprice" }, actor: "owner" },
  setProp: {
    op: {
      type: "setProp",
      sectionId: "sec_menubread",
      path: ["items", 0, "price"],
      value: 5,
    },
    actor: "owner",
  },
  insertItem: {
    op: { type: "insertItem", sectionId: "sec_menubread", path: ["items"], index: 0 },
    actor: "ai",
  },
  removeItem: {
    op: { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 1 },
    actor: "owner",
  },
  moveItem: {
    op: { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: 0, to: 2 },
    actor: "owner",
  },
  setLayout: {
    op: { type: "setLayout", sectionId: "sec_homebaked", layout: "split" },
    actor: "ai",
  },
};

describe("readOperation", () => {
  it("gives what applyOp, touches, factsClearedBy and isWithinScope give for the unread operation, for every type", () => {
    expect(Object.keys(everyType).sort()).toEqual([...opTypes].sort());
    for (const type of opTypes) {
      const { op, actor } = everyType[type];
      const read = readOperation(freezeDeep(structuredCopy(op)));
      expect(read.ok, type).toBe(true);
      if (!read.ok) continue;
      expect(read.value.type).toBe(type);
      const direct = applyOp(bakerySite, op, testRegistry, actor);
      expect(direct.ok, type).toBe(true);
      expect(applyOp(bakerySite, read.value, testRegistry, actor), type).toStrictEqual(direct);
      expect(touches(read.value, bakerySite)).toStrictEqual(touches(op, bakerySite));
      expect(factsClearedBy(read.value, bakerySite, testRegistry)).toStrictEqual(
        factsClearedBy(op, bakerySite, testRegistry),
      );
      const scope = { kind: "page" as const, pageId: "pg_home" as PageId };
      expect(isWithinScope(read.value, scope, bakerySite)).toStrictEqual(
        isWithinScope(op, scope, bakerySite),
      );
    }
  });

  it("gives the errors applyOp gives for an operation that cannot be read", () => {
    for (const op of [
      { type: "nonsense" },
      { type: "setSiteName", name: "x".repeat(81) },
      { type: "setSiteName", name: "A", extra: true },
      null,
      42,
    ]) {
      const read = readOperation(op);
      const applied = applyOp(bakerySite, op, testRegistry, "owner");
      expect(read.ok).toBe(false);
      expect(applied.ok).toBe(false);
      if (!read.ok && !applied.ok) expect(read.error).toStrictEqual(applied.error);
    }
  });

  it("reads a value once: one that reads differently the second time is checked and applied as the first", () => {
    let reads = 0;
    const op = {
      type: "setProp",
      sectionId: "sec_homehero",
      path: ["heading"],
      get value() {
        reads += 1;
        // The first read is the copy and the second the comparison; later reads
        // would see another section's content entirely.
        return reads <= 2 ? "Bread" : { not: "a heading" };
      },
    };
    const read = readOperation(op);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(reads).toBe(2);
    const scope = { kind: "section" as const, sectionId: "sec_homehero" as SectionId };
    expect(isWithinScope(read.value, scope, bakerySite)).toMatchObject({
      ok: true,
      value: { within: true },
    });
    const applied = applyOp(bakerySite, read.value, testRegistry, "ai");
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.value.site.pages[0]?.sections[0]?.props).toMatchObject({ heading: "Bread" });
    }
    expect(reads).toBe(2);
  });

  it("cannot be forged: a lookalike, a proxy, an object made from its prototype or its constructor", () => {
    const read = readOperation({ type: "setSiteName", name: "Crumb" });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const handle = read.value;
    // A plain object that looks like one is read as an ordinary operation.
    const lookalike = { type: "setSiteName" };
    expect(applyOp(bakerySite, lookalike, testRegistry, "owner")).toMatchObject({
      ok: false,
      error: { code: "invalid-op" },
    });
    // A proxy of one has no private field: it is read, and refused as not plain data.
    const proxy = new Proxy(handle, {});
    expect(applyOp(bakerySite, proxy, testRegistry, "owner")).toMatchObject({ ok: false });
    // An object made from its prototype has no private field either.
    const made: unknown = Object.create(Object.getPrototypeOf(handle) as object);
    expect(applyOp(bakerySite, made, testRegistry, "owner")).toMatchObject({ ok: false });
    // Its constructor, reached from an instance, refuses to make one.
    const Make = (handle as unknown as { constructor: new (...args: unknown[]) => unknown })
      .constructor;
    expect(
      () =>
        new Make(Symbol("making a read operation"), { type: "setSiteName", name: "x".repeat(200) }),
    ).toThrow(TypeError);
    // It cannot be changed after it was read.
    expect(Object.isFrozen(handle)).toBe(true);
    expect(() => {
      (handle as unknown as { type: string }).type = "removePage";
    }).toThrow(TypeError);
  });

  it("is returned as it is when read again, and writes the operation as JSON", () => {
    const op = { type: "setHidden", sectionId: "sec_header", hidden: null };
    const read = readOperation(op);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(readOperation(read.value)).toStrictEqual({ ok: true, value: read.value });
    expect(JSON.parse(JSON.stringify(read.value))).toStrictEqual(op);
  });

  it("gives two sites that share nothing through it when applied twice", () => {
    const read = readOperation(everyType.addSection.op);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const one = applyOp(bakerySite, read.value, testRegistry, "owner");
    const two = applyOp(bakerySite, read.value, testRegistry, "owner");
    expect(one.ok && two.ok).toBe(true);
    if (!one.ok || !two.ok) return;
    const added = (site: Site) => site.pages.find((page) => page.id === "pg_about")?.sections[0];
    expect(added(one.value.site)).toStrictEqual(added(two.value.site));
    expect(added(one.value.site)).not.toBe(added(two.value.site));
    expect(Object.isFrozen(added(one.value.site))).toBe(false);
  });

  it("never throws, whatever it is given", () => {
    const throwing = new Proxy(
      {},
      {
        get() {
          throw new Error("no");
        },
        ownKeys() {
          throw new Error("no");
        },
      },
    );
    const read = readOperation(throwing);
    expect(read.ok).toBe(false);
    expect(read).toStrictEqual(applyOp(bakerySite, throwing, testRegistry, "owner"));
    const revocable = Proxy.revocable({}, {});
    revocable.revoke();
    expect(() => readOperation(revocable.proxy)).not.toThrow();
  });
});
