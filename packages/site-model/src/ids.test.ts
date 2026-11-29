import { describe, expect, it } from "vitest";

import {
  createRefMapper,
  generatedIdLength,
  idPrefixes,
  isAssetId,
  isFactId,
  isIdOf,
  isPageId,
  isSectionId,
  isSiteId,
  isTempRef,
  kindOfId,
  newId,
  seededRandom,
  systemRandom,
  type IdKind,
} from "./ids";

const kinds = Object.keys(idPrefixes) as IdKind[];

describe("newId", () => {
  it.each(kinds)("makes a %s id with its prefix and a ten-character random part", (kind) => {
    const id = newId(kind, seededRandom(1));
    expect(id).toMatch(new RegExp(`^${idPrefixes[kind]}_[a-z0-9]{10}$`, "u"));
    expect(isIdOf(kind, id)).toBe(true);
    expect(kindOfId(id)).toBe(kind);
  });

  it("uses the prefixes the document names", () => {
    expect(idPrefixes).toEqual({
      site: "site",
      page: "pg",
      section: "sec",
      asset: "ast",
      fact: "fact",
      transaction: "tx",
      version: "ver",
    });
  });

  it("gives the same ids for the same seed, and different ones for another seed", () => {
    const run = (seed: number) => {
      const random = seededRandom(seed);
      return Array.from({ length: 5 }, () => newId("section", random));
    };
    expect(run(42)).toEqual(run(42));
    expect(run(42)).not.toEqual(run(43));
  });

  it("makes 20,000 distinct ids from one seeded source", () => {
    const random = seededRandom(7);
    const ids = new Set(Array.from({ length: 20_000 }, () => newId("page", random)));
    expect(ids.size).toBe(20_000);
  });

  it("works with the system source", () => {
    expect(isSectionId(newId("section", systemRandom))).toBe(true);
  });

  it("skips ids that are taken", () => {
    const first = newId("page", seededRandom(3));
    const second = newId("page", seededRandom(3), new Set([first]));
    expect(second).not.toBe(first);
    expect(isPageId(second)).toBe(true);
  });

  it("refuses a source that repeats forever, or returns numbers outside [0, 1)", () => {
    const stuck = () => 0.5;
    const taken = new Set([newId("asset", stuck)]);
    expect(() => newId("asset", stuck, taken)).toThrow(/keeps repeating/u);
    expect(() => newId("asset", () => 1)).toThrow(RangeError);
    expect(() => newId("asset", () => Number.NaN)).toThrow(RangeError);
    expect(() => newId("asset", () => -0.1)).toThrow(RangeError);
  });
});

describe("id guards", () => {
  it.each([
    ["pg_menu", "page"],
    ["sec_homehero", "section"],
    ["ast_shopfront", "asset"],
    ["fact_loafprice", "fact"],
    ["site_bakery", "site"],
    ["tx_k3x9q2m7ab", "transaction"],
    ["ver_k3x9q2m7ab", "version"],
  ] as const)("knows %s is a %s id", (id, kind) => {
    expect(kindOfId(id)).toBe(kind);
    for (const other of kinds) expect(isIdOf(other, id)).toBe(other === kind);
  });

  it.each([
    "pg_",
    "pg-menu",
    "PG_menu",
    "pg_Menu",
    "pg_me nu",
    "pg_menu_extra",
    `pg_${"a".repeat(33)}`,
    "page_menu",
    "ref:menu",
    "",
    42,
    null,
    undefined,
    { id: "pg_menu" },
  ])("rejects %j", (value) => {
    expect(kindOfId(value)).toBeUndefined();
  });

  it("has a guard for each kind of node id", () => {
    expect(isSiteId("site_bakery")).toBe(true);
    expect(isPageId("sec_hero")).toBe(false);
    expect(isSectionId("sec_hero")).toBe(true);
    expect(isAssetId("ast_shopfront")).toBe(true);
    expect(isFactId("fact_price")).toBe(true);
    expect(isFactId("ast_shopfront")).toBe(false);
  });
});

describe("temporary references", () => {
  it("are spelled so they can never be ids", () => {
    expect(isTempRef("ref:about-page")).toBe(true);
    expect(isTempRef("ref:p2")).toBe(true);
    expect(kindOfId("ref:about-page")).toBeUndefined();
    for (const kind of kinds) expect(isTempRef(newId(kind, seededRandom(9)))).toBe(false);
    for (const bad of ["ref:", "ref:About", "ref:-x", "ref:a b", "about", "ref:a_b", 3]) {
      expect(isTempRef(bad)).toBe(false);
    }
  });
});

describe("createRefMapper", () => {
  const setup = (taken: Iterable<string> = []) => createRefMapper(seededRandom(11), new Set(taken));

  it("defines a reference as a new id of the asked kind", () => {
    const mapper = setup();
    const result = mapper.define("ref:about", "page");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(isPageId(result.value)).toBe(true);
    expect(mapper.idFor("ref:about")).toBe(result.value);
    expect(mapper.entries()).toEqual([["ref:about", result.value]]);
  });

  it("resolves references nested deep inside a value, and leaves real ids and other text alone", () => {
    const mapper = setup();
    const page = mapper.define("ref:about", "page");
    const section = mapper.define("ref:story", "section");
    if (!page.ok || !section.ok) throw new Error("define failed");
    const op = {
      type: "addSection",
      where: "ref:about",
      index: 0,
      section: {
        id: "ref:story",
        block: "hero",
        layout: "split",
        props: {
          heading: "ref is a word, and so is pg_menu in a sentence",
          links: [
            { label: "Back home", to: { kind: "page", pageId: "pg_home" } },
            { label: "Our story", to: { kind: "section", sectionId: "ref:story" } },
            { label: "About", to: { kind: "page", pageId: "ref:about" } },
          ],
          count: 3,
          shown: true,
          nothing: null,
        },
      },
    };
    const frozen = JSON.parse(JSON.stringify(op)) as typeof op;
    const result = mapper.resolve(op);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({
      ...op,
      where: page.value,
      section: {
        ...op.section,
        id: section.value,
        props: {
          ...op.section.props,
          links: [
            { label: "Back home", to: { kind: "page", pageId: "pg_home" } },
            { label: "Our story", to: { kind: "section", sectionId: section.value } },
            { label: "About", to: { kind: "page", pageId: page.value } },
          ],
        },
      },
    });
    // The input is not changed.
    expect(op).toEqual(frozen);
  });

  it("fails on an unknown reference, naming where it was", () => {
    const result = setup().resolve({ props: { links: [{ to: { pageId: "ref:nowhere" } }] } });
    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "unknown-ref",
        ref: "ref:nowhere",
        path: ["props", "links", 0, "to", "pageId"],
      }) as unknown,
    });
  });

  it("fails on a malformed reference rather than passing it through as text", () => {
    const result = setup().resolve({ pageId: "ref:AboutUs" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("malformed-ref");
    expect(result.error.path).toEqual(["pageId"]);
    expect(setup().define("about", "page")).toMatchObject({
      ok: false,
      error: { code: "malformed-ref" },
    });
  });

  it.each(["ref:", "ref: a", "ref:a b", "ref:a\n", "ref:About", "ref:a_b", "ref:-a"])(
    "reads %j as a badly written reference, not as text",
    (written) => {
      expect(setup().resolve({ heading: written })).toMatchObject({
        ok: false,
        error: { code: "malformed-ref", ref: written, path: ["heading"] },
      });
    },
  );

  it.each(["see ref:a", "Ref:a", " ref:a", "reference", "re:f"])("leaves %j as text", (written) => {
    expect(setup().resolve({ heading: written })).toEqual({
      ok: true,
      value: { heading: written },
    });
  });

  it("refuses to define the same reference twice", () => {
    const mapper = setup();
    const first = mapper.define("ref:about", "page");
    const second = mapper.define("ref:about", "section");
    expect(first.ok).toBe(true);
    expect(second).toMatchObject({ ok: false, error: { code: "duplicate-ref", ref: "ref:about" } });
    expect(mapper.entries()).toHaveLength(1);
  });

  /** A source that gives `value` for the first `count` calls, then counts upwards. */
  const repeatingThen = (value: number, count: number) => {
    let calls = 0;
    return () => {
      calls += 1;
      return calls <= count ? value : ((calls % 36) + 0.5) / 36;
    };
  };

  it("never issues an id that is taken", () => {
    const taken = newId("page", () => 0.1);
    // The first ten numbers would make exactly the taken id.
    const mapper = createRefMapper(repeatingThen(0.1, generatedIdLength), new Set([taken]));
    const result = mapper.define("ref:a", "page");
    if (!result.ok) throw new Error("define failed");
    expect(result.value).not.toBe(taken);
  });

  it("never issues an id it issued before, even when the source repeats across two definitions", () => {
    // Twenty identical numbers: the second definition's first try repeats the first id.
    const mapper = createRefMapper(repeatingThen(0.1, 2 * generatedIdLength), new Set());
    const a = mapper.define("ref:a", "page");
    const b = mapper.define("ref:b", "page");
    if (!a.ok || !b.ok) throw new Error("define failed");
    expect(a.value).toBe(newId("page", () => 0.1));
    expect(b.value).not.toBe(a.value);
  });

  it("passes class instances through as they are, without copying them", () => {
    class Holder {
      inner = "ref:x";
    }
    const holder = new Holder();
    const when = new Date(0);
    const result = setup().resolve({ holder, when });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const value = result.value as { holder: unknown; when: unknown };
    expect(value.holder).toBe(holder);
    expect(value.when).toBe(when);
  });

  it("keeps a key named __proto__ as data, not as a prototype", () => {
    const value = JSON.parse('{"__proto__": {"polluted": "ref:x"}}') as unknown;
    const mapper = setup();
    mapper.define("ref:x", "section");
    const result = mapper.resolve(value);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.getPrototypeOf(result.value)).toBe(Object.prototype);
    expect(Object.hasOwn(result.value as object, "__proto__")).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
