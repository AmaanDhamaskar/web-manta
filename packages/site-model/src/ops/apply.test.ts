import { describe, expect, it } from "vitest";
import * as z from "zod";

import { bakerySite, makeBakerySite, testRegistry } from "../fixtures";
import type { BlockRegistry } from "../registry";
import { parseSite } from "../schema/parse-site";
import type { Section, Site } from "../schema/site";
import { applyOp } from "./apply";
import type { OpErrorCode } from "./errors";
import { opSchema, opTypes, opVariants, type Actor, type Op, type OpType } from "./schema";
import { touches } from "./touches";
import { freezeDeep, plainSentenceProblems, roundTrip } from "./test-support";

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

/** One operation of every type, each valid against the bakery. */
const samples: { [T in OpType]: { op: Extract<Op, { type: T }>; actor?: Actor } } = {
  setSiteName: { op: { type: "setSiteName", name: "Crumb" } },
  setSiteLanguage: { op: { type: "setSiteLanguage", language: "cy-GB" } },
  setBrief: { op: { type: "setBrief", patch: { location: null, tone: "Calm" } } },
  setBrand: { op: { type: "setBrand", patch: { color: { accent: "#000000" } } }, actor: "ai" },
  addPage: {
    op: {
      type: "addPage",
      page: {
        id: "pg_new",
        slug: "new",
        title: "New",
        description: "",
        sections: [showcase("sec_new")],
      },
      index: 1,
    } as Extract<Op, { type: "addPage" }>,
  },
  removePage: {
    op: { type: "removePage", pageId: "pg_menu" } as Extract<Op, { type: "removePage" }>,
  },
  movePage: {
    op: { type: "movePage", pageId: "pg_home", index: 4 } as Extract<Op, { type: "movePage" }>,
  },
  updatePage: {
    op: { type: "updatePage", pageId: "pg_about", patch: { title: "Our story" } } as Extract<
      Op,
      { type: "updatePage" }
    >,
  },
  addSection: {
    op: {
      type: "addSection",
      pageId: "pg_about",
      section: showcase("sec_new"),
      index: 0,
    } as Extract<Op, { type: "addSection" }>,
  },
  removeSection: {
    op: { type: "removeSection", sectionId: "sec_menubread" } as Extract<
      Op,
      { type: "removeSection" }
    >,
  },
  moveSection: {
    op: {
      type: "moveSection",
      sectionId: "sec_menubread",
      toPageId: "pg_cakes",
      index: 1,
    } as Extract<Op, { type: "moveSection" }>,
  },
  duplicateSection: {
    op: {
      type: "duplicateSection",
      sectionId: "sec_menubread",
      newSectionId: "sec_copy",
      newFactIds: ["fact_copy"],
    } as Extract<Op, { type: "duplicateSection" }>,
  },
  setHidden: {
    op: { type: "setHidden", sectionId: "sec_header", hidden: true } as Extract<
      Op,
      { type: "setHidden" }
    >,
  },
  replaceShared: {
    op: {
      type: "replaceShared",
      slot: "footer",
      section: {
        id: "sec_newfoot",
        block: "test-baseboard",
        layout: "plain",
        props: { note: "Hi" },
      },
    } as Extract<Op, { type: "replaceShared" }>,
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
    } as Extract<Op, { type: "addAsset" }>,
  },
  removeAsset: {
    op: { type: "removeAsset", assetId: "ast_shopfront" } as Extract<Op, { type: "removeAsset" }>,
  },
  flagUnconfirmed: {
    op: {
      type: "flagUnconfirmed",
      fact: { id: "fact_new", sectionId: "sec_header", path: ["siteTitle"], reason: "A guess." },
    } as Extract<Op, { type: "flagUnconfirmed" }>,
  },
  confirmFact: {
    op: { type: "confirmFact", factId: "fact_loafprice" } as Extract<Op, { type: "confirmFact" }>,
  },
  setProp: {
    op: {
      type: "setProp",
      sectionId: "sec_homehero",
      path: ["heading"],
      value: "Bread and cakes",
    } as Extract<Op, { type: "setProp" }>,
    actor: "ai",
  },
  insertItem: {
    op: { type: "insertItem", sectionId: "sec_menubread", path: ["items"], index: 0 } as Extract<
      Op,
      { type: "insertItem" }
    >,
  },
  removeItem: {
    op: { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 0 } as Extract<
      Op,
      { type: "removeItem" }
    >,
  },
  moveItem: {
    op: {
      type: "moveItem",
      sectionId: "sec_menubread",
      path: ["items"],
      from: 0,
      to: 2,
    } as Extract<Op, { type: "moveItem" }>,
  },
  setLayout: {
    op: { type: "setLayout", sectionId: "sec_homebaked", layout: "split" } as Extract<
      Op,
      { type: "setLayout" }
    >,
  },
};

/** The sections whose content applying each sample reads: the ones it changes, copies or flags. */
const reads: { [T in OpType]?: string[] } = {
  duplicateSection: ["sec_menubread"],
  flagUnconfirmed: ["sec_header"],
  setProp: ["sec_homehero"],
  insertItem: ["sec_menubread"],
  removeItem: ["sec_menubread"],
  moveItem: ["sec_menubread"],
  setLayout: ["sec_homebaked"],
};

const cases = opTypes.map((type) => [type, samples[type]] as const);

describe("every operation", () => {
  it("has one schema, one sample and one place in the union", () => {
    expect(Object.keys(samples).sort()).toEqual([...opTypes].sort());
    expect(opSchema.options.map((option) => option.shape.type.value)).toEqual(opTypes);
    expect(Object.keys(opVariants)).toEqual(opTypes);
  });

  it.each(cases)(
    "%s: applying, then the inverse, gives back the original strictly",
    (_, { op, actor }) => {
      const result = roundTrip(bakerySite, op, testRegistry, actor);
      if (!result.ok) throw new Error(result.error.message);
      expect(result.value.applied.site).not.toStrictEqual(makeBakerySite());
      expect(result.value.restored).toStrictEqual(makeBakerySite());
    },
  );

  it.each(cases)(
    "%s: never changes the site or the operation given (both frozen)",
    (_, { op, actor }) => {
      const site = freezeDeep(makeBakerySite());
      const given = freezeDeep(structuredCopy(op));
      const result = applyOp(site, given, testRegistry, actor ?? "owner");
      expect(result.ok).toBe(true);
      expect(site).toStrictEqual(makeBakerySite());
      expect(given).toStrictEqual(op);
    },
  );

  it.each(cases)(
    "%s: the same operation on equal sites gives strictly equal results",
    (_, { op, actor }) => {
      const first = applyOp(makeBakerySite(), structuredCopy(op), testRegistry, actor ?? "owner");
      const second = applyOp(makeBakerySite(), structuredCopy(op), testRegistry, actor ?? "owner");
      expect(first).toStrictEqual(second);
      expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    },
  );

  it.each(cases)(
    "%s: gives a site shaped like a site, and an inverse made of operations",
    (_, { op, actor }) => {
      const result = applyOp(bakerySite, op, testRegistry, actor ?? "owner");
      if (!result.ok) throw new Error(result.error.message);
      expect(parseSite(result.value.site)).toMatchObject({ ok: true });
      for (const inverse of result.value.inverse)
        expect(opSchema.safeParse(inverse).success).toBe(true);
    },
  );

  it.each(cases)("%s: shares no object with the operation given", (_, { op, actor }) => {
    const given = structuredCopy(op);
    const result = applyOp(bakerySite, given, testRegistry, actor ?? "owner");
    if (!result.ok) throw new Error(result.error.message);
    const objects = new Set<unknown>();
    collectObjects(given, objects);
    expect(containsAny(result.value, objects)).toBe(false);
  });
});

/** A plain deep copy, as JSON would give. */
const structuredCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function collectObjects(value: unknown, into: Set<unknown>): void {
  if (typeof value !== "object" || value === null) return;
  into.add(value);
  for (const inner of Object.values(value)) collectObjects(inner, into);
}

function containsAny(value: unknown, objects: Set<unknown>): boolean {
  if (typeof value !== "object" || value === null) return false;
  if (objects.has(value)) return true;
  return Object.values(value).some((inner) => containsAny(inner, objects));
}

describe("absent means absent", () => {
  it("a key holding undefined fails strict equality, so the round trips above would catch one", () => {
    const site = makeBakerySite();
    const { location: _, ...withoutLocation } = site.brief;
    const absent = { ...site, brief: withoutLocation };
    const holdingUndefined = { ...site, brief: { ...withoutLocation, location: undefined } };
    expect(holdingUndefined).toEqual(absent);
    expect(holdingUndefined).not.toStrictEqual(absent);
  });
});

describe("reading an operation", () => {
  const throwing = () => {
    const value = { type: "setSiteName" } as Record<string, unknown>;
    Object.defineProperty(value, "name", {
      enumerable: true,
      get() {
        throw new Error("boom");
      },
    });
    return value;
  };

  const throwingInProps = () => {
    const section = showcase("sec_new");
    const props = { ...(section.props as Record<string, unknown>) };
    Object.defineProperty(props, "heading", {
      enumerable: true,
      get() {
        throw new Error("boom");
      },
    });
    return { type: "addSection", pageId: "pg_home", index: 0, section: { ...section, props } };
  };

  const hostileProxy = () =>
    new Proxy(
      {},
      {
        get() {
          throw new Error("boom");
        },
        ownKeys() {
          throw new Error("boom");
        },
        getPrototypeOf() {
          throw new Error("boom");
        },
      },
    );

  const revoked = () => {
    const { proxy, revoke } = Proxy.revocable({ type: "setSiteName", name: "A" }, {});
    revoke();
    return proxy;
  };

  const changing = () => {
    let reads = 0;
    const value = { type: "setSiteName" } as Record<string, unknown>;
    Object.defineProperty(value, "name", {
      enumerable: true,
      get() {
        reads += 1;
        return reads === 1 ? "First" : "Second";
      },
    });
    return value;
  };

  it.each([
    ["a getter that throws", throwing],
    ["a getter that throws inside a section's content", throwingInProps],
    ["a proxy that throws", hostileProxy],
    ["a revoked proxy", revoked],
    ["a getter that answers differently each time", changing],
  ])("gives a plain error, never an exception, for %s", (_, make) => {
    let applied: unknown;
    let touched: unknown;
    expect(() => {
      applied = applyOp(bakerySite, make(), testRegistry, "owner");
      touched = touches(make(), bakerySite);
    }).not.toThrow();
    for (const result of [applied, touched] as {
      ok: boolean;
      error?: { code: string; message: string };
    }[]) {
      expect(result.ok).toBe(false);
      expect(["fault", "invalid-op"]).toContain(result.error?.code);
      expect(plainSentenceProblems(result.error?.message ?? "")).toEqual([]);
    }
  });

  it("calls a fault in the builder by that name", () => {
    const result = applyOp(bakerySite, throwing(), testRegistry, "owner");
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "fault",
        message:
          "This change couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.",
      },
    });
    expect(applyOp(bakerySite, changing(), testRegistry, "owner")).toMatchObject({
      ok: false,
      error: { code: "fault" },
    });
  });

  it.each([
    null,
    undefined,
    5,
    "setSiteName",
    [],
    {},
    { type: "explode" },
    { type: "toString" },
    { type: "__proto__" },
    { type: ["setSiteName"] },
  ])("refuses %j as a change it doesn't know", (value) => {
    const result = applyOp(bakerySite, value, testRegistry, "owner");
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "invalid-op",
        path: ["type"],
        message:
          "This change isn't one the builder knows how to make, so nothing was changed. Try again.",
      },
    });
  });

  it("refuses a key the operation doesn't have", () => {
    const result = applyOp(
      bakerySite,
      { type: "setSiteName", name: "A", colour: "red" },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({ ok: false, error: { code: "invalid-op", path: ["colour"] } });
  });

  it("refuses data that isn't plain, wherever it is", () => {
    const op = { ...samples.addSection.op, section: { ...showcase("sec_new"), props: new Map() } };
    expect(applyOp(bakerySite, op, testRegistry, "owner")).toMatchObject({
      ok: false,
      error: { code: "invalid-op", path: ["section", "props"] },
    });
    class Name {
      toString() {
        return "A";
      }
    }
    expect(
      applyOp(bakerySite, { type: "setSiteName", name: new Name() }, testRegistry, "owner"),
    ).toMatchObject({
      ok: false,
      error: { code: "invalid-op", path: ["name"] },
    });
  });

  it("refuses -0 outside a section's content as an ordinary problem, without changing it to 0", () => {
    const moved = applyOp(
      bakerySite,
      { type: "movePage", pageId: "pg_menu", index: -0 },
      testRegistry,
      "owner",
    );
    expect(moved).toMatchObject({
      ok: false,
      error: {
        code: "invalid-op",
        path: ["index"],
        message: "“Position” isn't filled in correctly. Change it and try again.",
      },
    });
    const flagged = applyOp(
      bakerySite,
      {
        type: "flagUnconfirmed",
        fact: {
          id: "fact_new",
          sectionId: "sec_menubread",
          path: ["items", -0],
          reason: "A guess.",
        },
      },
      testRegistry,
      "owner",
    );
    expect(flagged).toMatchObject({
      ok: false,
      error: { code: "invalid-op", path: ["fact", "path", 1] },
    });
    expect(
      applyOp(bakerySite, { type: "movePage", pageId: "pg_menu", index: 0 }, testRegistry, "owner")
        .ok,
    ).toBe(true);
  });

  it("refuses -0 in the content of a page's sections, named by the field", () => {
    const stacked = {
      id: "sec_two",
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
    const page = { ...samples.addPage.op.page, sections: [showcase("sec_one"), stacked] };
    const result = applyOp(bakerySite, { ...samples.addPage.op, page }, testRegistry, "owner");
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "invalid-section",
        path: ["page", "sections", 1, "props", "items", 0, "price"],
        field: ["items", 0, "price"],
        message: "“Price” isn't filled in correctly. Change it and try again.",
      },
    });
  });

  it("gives a fault, never an exception, when the site or the registry throws", () => {
    const brokenSite = new Proxy(makeBakerySite(), {
      get() {
        throw new Error("boom");
      },
    });
    expect(applyOp(brokenSite, samples.setHidden.op, testRegistry, "owner")).toMatchObject({
      ok: false,
      error: { code: "fault" },
    });
    expect(touches(samples.setHidden.op, brokenSite)).toMatchObject({
      ok: false,
      error: { code: "fault" },
    });
    const brokenRegistry: BlockRegistry = {
      get() {
        throw new Error("boom");
      },
      list: () => [],
      fonts: () => [],
    };
    expect(applyOp(bakerySite, samples.addSection.op, brokenRegistry, "owner")).toMatchObject({
      ok: false,
      error: { code: "fault", path: ["section"] },
    });
  });
});

describe("the operations' schema", () => {
  it("can be given to a model as JSON Schema, listing every operation", () => {
    const json = z.toJSONSchema(opSchema) as unknown as {
      oneOf?: { properties: { type: { const: string } } }[];
    };
    expect(json.oneOf?.map((option) => option.properties.type.const)).toEqual(opTypes);
    expect(() => JSON.stringify(json)).not.toThrow();
  });
});

describe("cost", () => {
  /** The bakery, with the content of every section but `except` replaced by values that throw when read. */
  function poisoned(except: readonly string[]): Site {
    const site = makeBakerySite();
    const poison = (section: Section): Section => {
      if (except.includes(section.id)) return section;
      const props = {};
      Object.defineProperty(props, "heading", {
        enumerable: true,
        get() {
          throw new Error("read");
        },
      });
      return { ...section, props };
    };
    return {
      ...site,
      shared: { header: poison(site.shared.header), footer: poison(site.shared.footer) },
      pages: site.pages.map((page) => ({ ...page, sections: page.sections.map(poison) })),
    };
  }

  it.each(cases)(
    "%s never reads the content of sections other than the one it changes, copies or flags",
    (type, { op, actor }) => {
      const except = reads[type] ?? [];
      const result = applyOp(poisoned(except), op, testRegistry, actor ?? "owner");
      expect(result.ok).toBe(true);
      expect(touches(op, poisoned(except)).ok).toBe(true);
    },
  );

  it.each(["setProp", "insertItem", "removeItem", "moveItem", "setLayout"] as const)(
    "%s reads the content of the section it changes: if that throws, it is a fault, never an exception",
    (type) => {
      const site = makeBakerySite();
      const hostile = new Proxy(
        {},
        {
          get() {
            throw new Error("read");
          },
          ownKeys() {
            throw new Error("read");
          },
          getPrototypeOf() {
            throw new Error("read");
          },
          has() {
            throw new Error("read");
          },
          getOwnPropertyDescriptor() {
            throw new Error("read");
          },
        },
      );
      const poison = (section: Section): Section => ({ ...section, props: hostile });
      const broken: Site = {
        ...site,
        pages: site.pages.map((page) => ({ ...page, sections: page.sections.map(poison) })),
      };
      let result: unknown;
      expect(() => {
        result = applyOp(broken, samples[type].op, testRegistry, "owner");
      }).not.toThrow();
      expect(result).toMatchObject({ ok: false, error: { code: "fault" } });
    },
  );
});

describe("every error", () => {
  const minimal = () => {
    const site = makeBakerySite();
    return { ...site, pages: site.pages.slice(0, 1) };
  };
  const locked = () => {
    const site = makeBakerySite();
    return { ...site, brand: { ...site.brand, locked: true } };
  };
  const errorCases: { [C in OpErrorCode]: { site: Site; op: unknown; actor?: Actor } } = {
    "invalid-op": { site: bakerySite, op: { type: "setSiteName", name: "" } },
    "unknown-node": {
      site: bakerySite,
      op: { type: "setHidden", sectionId: "sec_gone", hidden: true },
    },
    "id-taken": {
      site: bakerySite,
      op: { type: "addPage", page: { ...samples.addPage.op.page, id: "pg_home" }, index: 0 },
    },
    "out-of-range": { site: bakerySite, op: { type: "movePage", pageId: "pg_home", index: 9 } },
    "slug-taken": {
      site: bakerySite,
      op: { type: "updatePage", pageId: "pg_home", patch: { slug: "menu" } },
    },
    "limit-reached": { site: minimal(), op: { type: "removePage", pageId: "pg_home" } },
    "shared-section": { site: bakerySite, op: { type: "removeSection", sectionId: "sec_footer" } },
    "invalid-section": {
      site: bakerySite,
      op: { ...samples.addSection.op, section: { ...showcase("sec_new"), layout: "wide" } },
    },
    "brand-locked": { site: locked(), op: samples.setBrand.op, actor: "ai" },
    "owner-only": { site: bakerySite, op: samples.confirmFact.op, actor: "ai" },
    "already-flagged": {
      site: bakerySite,
      op: {
        type: "flagUnconfirmed",
        fact: {
          id: "fact_again",
          sectionId: "sec_menubread",
          path: ["items", 0, "price"],
          reason: "A guess.",
        },
      },
    },
    fault: {
      site: bakerySite,
      op: Object.defineProperty({ type: "setSiteName" }, "name", {
        enumerable: true,
        get() {
          throw new Error("boom");
        },
      }),
    },
  };

  it.each(Object.entries(errorCases))(
    "%s has a message a first-time site owner can act on",
    (code, { site, op, actor }) => {
      const result = applyOp(site, op, testRegistry, actor ?? "owner");
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(code);
      expect(plainSentenceProblems(result.error.message)).toEqual([]);
      expect(result.error.problems.length).toBeGreaterThan(0);
      expect(result.error.problems[0]?.message).toBe(result.error.message);
    },
  );
});
