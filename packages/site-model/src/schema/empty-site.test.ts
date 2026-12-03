import { describe, expect, it } from "vitest";

import { makeBakeryBrief, makeTestBrand, testRegistry } from "../fixtures";
import { seededRandom } from "../ids";
import { createRegistry, validateSection } from "../registry";
import { createEmptySite, type EmptySiteOptions } from "./empty-site";
import { siteSchema } from "./site";

const options = (change: Partial<EmptySiteOptions> = {}): EmptySiteOptions => ({
  name: "Kirkstall Crumb",
  language: "en-GB",
  brand: makeTestBrand(),
  registry: testRegistry,
  random: seededRandom(5),
  ...change,
});

describe("createEmptySite", () => {
  it("makes a site that parses, with one home page and a header and footer from the registry", () => {
    const result = createEmptySite(makeBakeryBrief(), options());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const site = result.value;
    expect(siteSchema.safeParse(site).success).toBe(true);
    expect(site.pages).toHaveLength(1);
    expect(site.pages.filter((page) => page.slug === "")).toHaveLength(1);
    expect(site.pages[0]).toMatchObject({ title: "Home", description: "", sections: [] });
    expect(site.shared.header).toMatchObject({
      block: "test-masthead",
      layout: "bar",
      props: { siteTitle: "Your business", menu: [] },
    });
    expect(site.shared.footer).toMatchObject({ block: "test-baseboard", layout: "plain" });
    expect(site).toMatchObject({
      schemaVersion: 1,
      name: "Kirkstall Crumb",
      language: "en-GB",
      brief: makeBakeryBrief(),
      brand: makeTestBrand(),
      assets: {},
      unconfirmed: [],
    });
  });

  it("makes sections that validate in their places", () => {
    const result = createEmptySite(makeBakeryBrief(), options());
    if (!result.ok) throw new Error(result.error.message);
    const { header, footer } = result.value.shared;
    expect(validateSection(header, testRegistry, { placement: "header" }).ok).toBe(true);
    expect(validateSection(footer, testRegistry, { placement: "footer" }).ok).toBe(true);
  });

  it("takes every id from the random source, so the same seed gives the same site", () => {
    const first = createEmptySite(makeBakeryBrief(), options({ random: seededRandom(9) }));
    const again = createEmptySite(makeBakeryBrief(), options({ random: seededRandom(9) }));
    const other = createEmptySite(makeBakeryBrief(), options({ random: seededRandom(10) }));
    expect(first).toEqual(again);
    expect(first).not.toEqual(other);
    if (!first.ok) return;
    const ids = [
      first.value.id,
      first.value.shared.header.id,
      first.value.shared.footer.id,
      first.value.pages[0]?.id,
    ];
    expect(new Set(ids).size).toBe(4);
  });

  it("uses the header, footer, layout and home page name asked for", () => {
    const result = createEmptySite(
      makeBakeryBrief(),
      options({
        header: { block: "test-masthead", layout: "bar" },
        footer: { block: "test-baseboard" },
        homeTitle: "Welcome",
      }),
    );
    expect(result).toMatchObject({ ok: true, value: { pages: [{ title: "Welcome" }] } });
  });

  it("fails with a plain message when the registry has no header block", () => {
    const registry = createRegistry({
      blocks: testRegistry.list().filter((block) => block.placement !== "header"),
      fonts: testRegistry.fonts(),
    });
    expect(createEmptySite(makeBakeryBrief(), options({ registry }))).toEqual({
      ok: false,
      error: {
        code: "no-block",
        message:
          "There's no section available for the top of every page, so the site can't be started yet. Reload the page and try again.",
        problems: [],
      },
    });
  });

  it("fails when the block asked for cannot go there, or has no such layout", () => {
    expect(
      createEmptySite(makeBakeryBrief(), options({ footer: { block: "test-showcase" } })),
    ).toMatchObject({ ok: false, error: { code: "no-block" } });
    expect(
      createEmptySite(
        makeBakeryBrief(),
        options({ header: { block: "test-masthead", layout: "tall" } }),
      ),
    ).toMatchObject({
      ok: false,
      error: {
        code: "no-layout",
        message:
          "“Test masthead” doesn't have that layout, so the site can't be started yet. Reload the page and try again.",
      },
    });
  });

  it("fails when a registry's starting properties for the header do not pass its schema", () => {
    // createRegistry would refuse this block; a registry made another way might not.
    const masthead = testRegistry.get("test-masthead");
    if (!masthead) throw new Error("No masthead");
    const registry = {
      ...testRegistry,
      get: (type: string) =>
        type === "test-masthead"
          ? { ...masthead, defaults: () => ({ siteTitle: "", menu: [] }) }
          : testRegistry.get(type),
      list: () => testRegistry.list(),
      fonts: () => testRegistry.fonts(),
    };
    expect(
      createEmptySite(makeBakeryBrief(), options({ registry, header: { block: "test-masthead" } })),
    ).toMatchObject({
      ok: false,
      error: {
        code: "invalid-section",
        message:
          "The section for the top of every page isn't filled in correctly, so the site can't be started yet. Reload the page and try again.",
        problems: [
          { path: ["siteTitle"], message: "“Business name” is empty. Write something in it." },
        ],
      },
    });
  });

  it.each([
    ["heading", "headings"],
    ["body", "text"],
  ] as const)(
    "fails with a plain message when the %s font is not one the registry offers",
    (role, words) => {
      const brand = makeTestBrand();
      brand.type[role] = "comic-sans";
      expect(createEmptySite(makeBakeryBrief(), options({ brand }))).toEqual({
        ok: false,
        error: {
          code: "unknown-font",
          message: `The font chosen for ${words} isn't available. Choose another font.`,
          problems: [],
        },
      });
    },
  );

  it("fails with the site's own problems when what it was given is not valid", () => {
    expect(createEmptySite(makeBakeryBrief(), options({ language: "English" }))).toMatchObject({
      ok: false,
      error: {
        code: "invalid-site",
        problems: [{ path: ["language"], field: "Site language" }],
      },
    });
  });
});

describe("createEmptySite's private copies", () => {
  /** Every object and array inside a value. */
  const objectsIn = (value: unknown, found = new Set<object>()): Set<object> => {
    if (typeof value === "object" && value !== null && !found.has(value)) {
      found.add(value);
      for (const inner of Object.values(value)) objectsIn(inner, found);
    }
    return found;
  };
  const constantDefaults = { siteTitle: "Your business", menu: [] };
  const masthead = testRegistry.get("test-masthead");
  if (!masthead) throw new Error("No masthead");
  const constantRegistry = createRegistry({
    blocks: testRegistry
      .list()
      .map((block) =>
        block.type === "test-masthead" ? { ...masthead, defaults: () => constantDefaults } : block,
      ),
    fonts: testRegistry.fonts(),
  });

  it("shares no object with the brief, the brand or a block's defaults, and equals them", () => {
    const brief = makeBakeryBrief();
    const brand = makeTestBrand();
    const result = createEmptySite(brief, options({ brand, registry: constantRegistry }));
    if (!result.ok) throw new Error(result.error.message);
    const site = result.value;
    expect(site.brief).not.toBe(brief);
    expect(site.brief).toStrictEqual(brief);
    expect(site.brand).not.toBe(brand);
    expect(site.brand).toStrictEqual(brand);
    expect(site.shared.header.props).not.toBe(constantDefaults);
    expect(site.shared.header.props).toStrictEqual(constantDefaults);
    const inputs = objectsIn({ brief, brand, constantDefaults });
    for (const inside of objectsIn(site)) expect(inputs.has(inside)).toBe(false);
  });

  it("makes two sites from the same inputs that share no object", () => {
    const brief = makeBakeryBrief();
    const brand = makeTestBrand();
    const make = () => {
      const result = createEmptySite(
        brief,
        options({ brand, registry: constantRegistry, random: seededRandom(3) }),
      );
      if (!result.ok) throw new Error(result.error.message);
      return result.value;
    };
    const first = make();
    const second = make();
    expect(first).toStrictEqual(second);
    const inFirst = objectsIn(first);
    for (const inside of objectsIn(second)) expect(inFirst.has(inside)).toBe(false);
  });
});

describe("createEmptySite and input that throws", () => {
  it("returns a plain error, not an exception, for a brand whose getter throws", () => {
    const brand = makeTestBrand();
    Object.defineProperty(brand, "type", {
      enumerable: true,
      get() {
        throw new Error("A getter in the brand went wrong.");
      },
    });
    expect(createEmptySite(makeBakeryBrief(), options({ brand }))).toMatchObject({
      ok: false,
      error: { code: "invalid-site", problems: [{ code: "reading-failed" }] },
    });
  });
});

describe("createEmptySite reads what it is given once", () => {
  /** A copy of `value` whose `key` answers as given for `reads` reads, then `after`. */
  const changingAfter = <T extends object>(
    value: T,
    key: keyof T,
    reads: number,
    after: unknown,
  ) => {
    const good = value[key];
    let count = 0;
    Object.defineProperty(value, key, {
      enumerable: true,
      get() {
        count += 1;
        return count > reads ? after : good;
      },
    });
    return value;
  };

  it.each([1, 2, 3])(
    "builds the site from the brief as first read, when it reads differently after %i reads",
    (reads) => {
      const brief = changingAfter(makeBakeryBrief(), "description", reads, "");
      const result = createEmptySite(brief, options());
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.brief.description).toBe(makeBakeryBrief().description);
      expect(siteSchema.safeParse(result.value).success).toBe(true);
    },
  );

  it.each([1, 2, 3])(
    "puts into the site the header it checked, when its defaults read differently after %i reads",
    (reads) => {
      const masthead = testRegistry.get("test-masthead");
      if (!masthead) throw new Error("No masthead");
      // createRegistry would refuse defaults that change when read; a registry made
      // another way might not.
      const changing = {
        ...masthead,
        defaults: () =>
          changingAfter({ siteTitle: "Your business", menu: [] }, "siteTitle", reads, ""),
      };
      const registry = {
        get: (type: string) => (type === "test-masthead" ? changing : testRegistry.get(type)),
        list: () => testRegistry.list(),
        fonts: () => testRegistry.fonts(),
      };
      const result = createEmptySite(
        makeBakeryBrief(),
        options({ registry, header: { block: "test-masthead" } }),
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.shared.header.props).toEqual({ siteTitle: "Your business", menu: [] });
      expect(validateSection(result.value.shared.header, testRegistry).ok).toBe(true);
    },
  );

  it("checks the fonts of the brand as first read, when it reads differently or throws the second time", () => {
    for (const after of [
      { heading: "not-offered", body: "not-offered", scale: "default" },
      () => {
        throw new Error("A brand that answers once went wrong the second time.");
      },
    ]) {
      const brand = makeTestBrand();
      const first = brand.type;
      let reads = 0;
      Object.defineProperty(brand, "type", {
        enumerable: true,
        get() {
          reads += 1;
          if (reads === 1) return first;
          return typeof after === "function" ? after() : after;
        },
      });
      const result = createEmptySite(makeBakeryBrief(), options({ brand }));
      expect(result).toMatchObject({ ok: true });
      if (result.ok) expect(result.value.brand.type).toEqual(first);
      expect(reads).toBe(1);
    }
  });

  it("gives a brand with no fonts its ordinary problem, not a fault", () => {
    const { type: _type, ...brand } = makeTestBrand();
    expect(
      createEmptySite(makeBakeryBrief(), options({ brand: brand as EmptySiteOptions["brand"] })),
    ).toMatchObject({
      ok: false,
      error: {
        code: "invalid-site",
        problems: [{ code: "missing", path: ["brand", "type"] }],
      },
    });
  });

  it("refuses a brief that is not plain data as an ordinary problem with its path", () => {
    const brief = { ...makeBakeryBrief(), goals: new Set(["calls"]) as unknown as string[] };
    expect(createEmptySite(brief, options())).toMatchObject({
      ok: false,
      error: {
        code: "invalid-site",
        problems: [{ code: "not-allowed", path: ["brief", "goals"] }],
      },
    });
  });

  it("refuses starting properties that are not plain data as an ordinary problem with their path", () => {
    const masthead = testRegistry.get("test-masthead");
    if (!masthead) throw new Error("No masthead");
    const registry = {
      get: (type: string) =>
        type === "test-masthead"
          ? { ...masthead, defaults: () => ({ siteTitle: new Date(0), menu: [] }) }
          : testRegistry.get(type),
      list: () => testRegistry.list(),
      fonts: () => testRegistry.fonts(),
    };
    expect(
      createEmptySite(makeBakeryBrief(), options({ registry, header: { block: "test-masthead" } })),
    ).toMatchObject({
      ok: false,
      error: {
        code: "invalid-section",
        problems: [
          {
            code: "not-allowed",
            path: ["siteTitle"],
            message: "“Business name” isn't filled in correctly. Change it and try again.",
          },
        ],
      },
    });
  });
});
