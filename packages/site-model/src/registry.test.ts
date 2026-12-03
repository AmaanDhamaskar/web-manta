import { describe, expect, it } from "vitest";
import * as z from "zod";

import {
  bakerySite,
  testBaseboardBlock,
  testFonts,
  testMastheadBlock,
  testRegistry,
  testShowcaseBlock,
} from "./fixtures";
import {
  createRegistry,
  describeTweak,
  layoutOf,
  validateSection,
  type BlockDefinition,
  type BlockRegistry,
} from "./registry";
import { choice, field } from "./schema/labels";
import type { Section } from "./schema/site";

const heroSection = (): Section => {
  const section = bakerySite.pages[0]?.sections[0];
  if (!section) throw new Error("The bakery fixture has no first section.");
  return JSON.parse(JSON.stringify(section)) as Section;
};

describe("validateSection", () => {
  it("returns the section, with its properties parsed, when everything is right", () => {
    const section = heroSection();
    expect(validateSection(section, testRegistry)).toEqual({ ok: true, value: section });
    expect(validateSection(section, testRegistry, { placement: "page" })).toMatchObject({
      ok: true,
    });
  });

  it("fails on an unknown block", () => {
    const result = validateSection({ ...heroSection(), block: "carousel" }, testRegistry);
    expect(result).toEqual({
      ok: false,
      error: {
        code: "unknown-block",
        message: "This kind of section isn't available. Choose another kind of section.",
        path: [],
        problems: [
          {
            code: "not-allowed",
            path: [],
            message: "This kind of section isn't available. Choose another kind of section.",
          },
        ],
      },
    });
  });

  it("fails on a layout the block does not have", () => {
    const result = validateSection({ ...heroSection(), layout: "grid" }, testRegistry);
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "unknown-layout",
        message: "“Test showcase” doesn't have that layout. Choose one of its layouts.",
      },
    });
  });

  it("fails when the block may not go where the section is", () => {
    expect(validateSection(heroSection(), testRegistry, { placement: "footer" })).toMatchObject({
      ok: false,
      error: {
        code: "wrong-placement",
        message:
          "“Test showcase” can't go at the bottom of every page. Choose a section made for that place.",
      },
    });
    expect(
      validateSection(bakerySite.shared.header, testRegistry, { placement: "page" }),
    ).toMatchObject({ ok: false, error: { code: "wrong-placement" } });
    expect(
      validateSection(bakerySite.shared.header, testRegistry, { placement: "header" }),
    ).toMatchObject({ ok: true });
  });

  it("fails on properties that break the layout's schema, naming the field by its label and path", () => {
    const section = heroSection();
    const props = section.props as Record<string, unknown>;
    const result = validateSection(
      { ...section, props: { ...props, heading: "", side: "middle" } },
      testRegistry,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid-props");
    expect(result.error.path).toEqual(["heading"]);
    expect(result.error.message).toBe("“Heading” is empty. Write something in it.");
    expect(result.error.problems).toEqual([
      {
        code: "too-short",
        path: ["heading"],
        message: "“Heading” is empty. Write something in it.",
        field: "Heading",
      },
      {
        code: "not-allowed",
        path: ["side"],
        message: "“Picture side” isn't filled in correctly. Change it and try again.",
        field: "Picture side",
      },
    ]);
  });

  it("names a field inside a list item and inside a link", () => {
    const section = bakerySite.pages[1]?.sections[0];
    if (!section) throw new Error("No menu section");
    const props = JSON.parse(JSON.stringify(section.props)) as {
      items: { title: string; price?: number }[];
      action: { label: string };
    };
    props.items[1] = { title: "Croissant", price: -2 };
    const result = validateSection({ ...section, props }, testRegistry);
    expect(result).toMatchObject({
      ok: false,
      error: { path: ["items", 1, "detail"], message: "“Item details” is missing. Fill it in." },
    });
    if (result.ok) return;
    expect(result.error.problems[1]).toEqual({
      code: "too-low",
      path: ["items", 1, "price"],
      message: "“Price” is too low. Use 0 or more.",
      field: "Price",
    });

    props.items[1] = { title: "Croissant", detail: "" } as { title: string };
    props.action.label = "x".repeat(81);
    expect(validateSection({ ...section, props }, testRegistry)).toMatchObject({
      ok: false,
      error: {
        path: ["action", "label"],
        message: "“Link text” is too long. Shorten it to 80 characters or fewer.",
      },
    });
  });

  it("refuses -0 in the properties as a problem in the properties, naming the field", () => {
    const section = bakerySite.pages[1]?.sections[0];
    if (!section) throw new Error("No menu section");
    const props = JSON.parse(JSON.stringify(section.props)) as { items: { price?: number }[] };
    props.items[0] = { ...props.items[0], price: -0 };
    expect(validateSection({ ...section, props }, testRegistry)).toEqual({
      ok: false,
      error: {
        code: "invalid-props",
        message: "“Price” isn't filled in correctly. Change it and try again.",
        path: ["items", 0, "price"],
        problems: [
          {
            code: "not-allowed",
            path: ["items", 0, "price"],
            message: "“Price” isn't filled in correctly. Change it and try again.",
            field: "Price",
          },
        ],
      },
    });
    props.items[0] = { ...props.items[0], price: 0 };
    expect(validateSection({ ...section, props }, testRegistry)).toMatchObject({ ok: true });
  });

  it("rejects a key the layout does not name, such as a property of the other layout", () => {
    const section = heroSection();
    const result = validateSection(
      { ...section, props: { ...(section.props as object), items: [] } },
      testRegistry,
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid-props", path: ["items"], problems: [{ code: "extra" }] },
    });
  });

  it("fails on something that is not a section at all", () => {
    expect(validateSection({ id: "sec_x", block: 7 }, testRegistry)).toMatchObject({
      ok: false,
      error: { code: "invalid-section", path: ["block"] },
    });
    expect(validateSection("hero", testRegistry)).toMatchObject({
      ok: false,
      error: { code: "invalid-section", path: [] },
    });
  });
});

describe("validateSection's backstop", () => {
  // A layout that changes what it reads: the static check (findFieldProblems)
  // would refuse it, so it is built here without that check, as a mistake that
  // slipped through would be.
  const slipping: BlockDefinition = {
    type: "test-slipping",
    label: "Test slipping",
    description: "Test double whose layout changes what it reads.",
    placement: "page",
    layouts: [
      {
        id: "plain",
        label: "Test plain",
        schema: z.strictObject({
          heading: field(z.string().max(20).trim(), { label: "Heading", help: "H." }),
          items: field(
            z
              .array(
                field(
                  z.strictObject({
                    title: field(z.string().max(20).toLowerCase(), { label: "T", help: "T." }),
                  }),
                  { label: "Item", help: "I." },
                ),
              )
              .max(5),
            { label: "Items", help: "I." },
          ),
        }),
      },
    ],
    defaults: () => ({ heading: "Hi", items: [] }),
    tweaks: [],
  };
  // createRegistry refuses this block (findFieldProblems reports both fields), so
  // the registry is built by hand, as one that skips every check would be: the
  // backstop must hold even then.
  const registry: BlockRegistry = {
    get: (type) => (type === slipping.type ? slipping : undefined),
    list: () => [slipping],
    fonts: () => [],
  };
  const section = (props: unknown) => ({
    id: "sec_slip",
    block: "test-slipping",
    layout: "plain",
    props,
  });

  it("refuses properties that reading would change, with the path of the first difference", () => {
    expect(validateSection(section({ heading: " Hi ", items: [] }), registry)).toEqual({
      ok: false,
      error: {
        code: "changed-by-reading",
        message:
          "This section couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.",
        path: ["heading"],
        problems: [
          {
            code: "changed-by-reading",
            path: ["heading"],
            message:
              "This section couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.",
          },
        ],
      },
    });
    expect(
      validateSection(section({ heading: "Hi", items: [{ title: "Rye" }] }), registry),
    ).toMatchObject({
      ok: false,
      error: { code: "changed-by-reading", path: ["items", 0, "title"] },
    });
  });

  it("returns the section strictly equal to what was given when reading changes nothing", () => {
    const given = section({ heading: "Hi", items: [{ title: "rye" }] });
    const result = validateSection(given, registry);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toStrictEqual(given);
    if (result.ok) expect(result.value).toBe(given);
  });
});

/** Freezes a value and everything inside it, so any write to it throws. */
function freezeDeep<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const inner of Object.values(value)) freezeDeep(inner);
    Object.freeze(value);
  }
  return value;
}

describe("validateSection with a schema that edits what it reads", () => {
  type Group = { h: string };
  const label = { label: "Group", help: "G." };
  const mutating: BlockDefinition = {
    type: "test-mutating",
    label: "Test mutating",
    description: "Test double whose layouts write to the value they are given.",
    placement: "page",
    layouts: [
      {
        id: "preprocess",
        label: "Test preprocess",
        schema: z.strictObject({
          group: field(
            z.preprocess(
              (value) => {
                const group = value as Group;
                group.h = group.h.trim();
                return group;
              },
              z.strictObject({ h: field(z.string().max(9), { label: "H", help: "H." }) }),
            ),
            label,
          ),
        }),
      },
      {
        id: "custom",
        label: "Test custom",
        schema: z.strictObject({
          group: field(
            z.custom<Group>((value) => {
              (value as Group).h = "changed";
              return true;
            }),
            label,
          ),
        }),
      },
      {
        id: "throwing",
        label: "Test throwing",
        schema: z.strictObject({
          h: field(
            z
              .string()
              .max(9)
              .refine(() => {
                throw new Error("A block's rule went wrong.");
              }, "Never shown."),
            { label: "H", help: "H." },
          ),
        }),
      },
    ],
    defaults: (layout) => (layout === "throwing" ? { h: "a" } : { group: { h: "a" } }),
    tweaks: [],
  };
  // createRegistry parses the defaults; build this one by hand, as a registry that
  // skips every check would be.
  const registry: BlockRegistry = {
    get: (type) => (type === "test-mutating" ? mutating : undefined),
    list: () => [mutating],
    fonts: () => [],
  };
  const section = (layout: string, props: unknown) =>
    freezeDeep({ id: "sec_m", block: "test-mutating", layout, props });

  it.each([
    ["z.preprocess", "preprocess", { group: { h: " a " } }, ["group", "h"]],
    ["z.custom", "custom", { group: { h: "a" } }, ["group", "h"]],
  ])(
    "refuses a %s that writes to its value, and leaves the caller's value alone",
    (_n, layout, props, path) => {
      const given = section(layout, props);
      const before = JSON.parse(JSON.stringify(given)) as unknown;
      const result = validateSection(given, registry);
      expect(result).toMatchObject({ ok: false, error: { code: "changed-by-reading", path } });
      expect(given).toStrictEqual(before);
    },
  );

  it("returns a plain error, not an exception, when a rule throws", () => {
    const given = section("throwing", { h: "a" });
    expect(validateSection(given, registry)).toEqual({
      ok: false,
      error: {
        code: "reading-failed",
        message:
          "This section couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.",
        path: [],
        problems: [
          {
            code: "reading-failed",
            path: [],
            message:
              "This section couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.",
          },
        ],
      },
    });
  });

  it("refuses something that is not plain data as an ordinary problem", () => {
    const result = validateSection(section("preprocess", { group: new Map() }), registry);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid-section", path: ["props", "group"] },
    });
  });
});

describe("createRegistry", () => {
  it("lists the blocks in order and finds them by type", () => {
    expect(testRegistry.list().map((block) => block.type)).toEqual([
      "test-masthead",
      "test-baseboard",
      "test-showcase",
    ]);
    expect(testRegistry.get("test-showcase")).toBe(testShowcaseBlock);
    expect(testRegistry.get("hero")).toBeUndefined();
    expect(testRegistry.fonts()).toEqual(testFonts);
  });

  const broken = (change: Partial<BlockDefinition>): BlockDefinition => ({
    ...testShowcaseBlock,
    ...change,
  });

  it.each([
    ["a malformed type", broken({ type: "Hero Banner" }), /type must be/u],
    ["no layouts", broken({ layouts: [] }), /no layouts/u],
    [
      "a layout listed twice",
      broken({ layouts: [...testShowcaseBlock.layouts, ...testShowcaseBlock.layouts] }),
      /defined twice/u,
    ],
    [
      "a malformed layout id",
      broken({
        layouts: testShowcaseBlock.layouts.map((layout) => ({ ...layout, id: "Split View" })),
        defaults: () => ({}),
      }),
      /lowercase/u,
    ],
    ["defaults that fail the schema", broken({ defaults: () => ({ heading: "" }) }), /defaults/u],
    [
      "a tweak that points at no choice field",
      broken({ tweaks: [{ id: "size", label: "Size", path: ["heading"] }] }),
      /no choice field/u,
    ],
    [
      "a tweak listed twice",
      broken({ tweaks: [...testShowcaseBlock.tweaks, ...testShowcaseBlock.tweaks] }),
      /defined twice/u,
    ],
    [
      "a malformed tweak",
      broken({ tweaks: [{ id: "Spacing!", label: "Space", path: ["style", "spacing"] }] }),
      /malformed/u,
    ],
  ])("refuses a block with %s", (_name, block, message) => {
    expect(() => createRegistry({ blocks: [block], fonts: testFonts })).toThrow(message);
  });

  it("refuses a block type used twice and a font listed twice", () => {
    expect(() =>
      createRegistry({ blocks: [testMastheadBlock, testMastheadBlock], fonts: [] }),
    ).toThrow(/defined twice/u);
    expect(() =>
      createRegistry({ blocks: [testBaseboardBlock], fonts: [...testFonts, ...testFonts] }),
    ).toThrow(/listed twice/u);
    expect(() =>
      createRegistry({ blocks: [], fonts: [{ id: "Not A Font", label: "Bad" }] }),
    ).toThrow();
  });
});

describe("tweaks", () => {
  const [spacing] = testShowcaseBlock.tweaks;

  it("show the labelled choices of the field they point at, in each layout that has it", () => {
    if (!spacing) throw new Error("No tweak");
    const expected = {
      id: "spacing",
      label: "Space around",
      path: ["style", "spacing"],
      options: [
        { value: "tight", label: "Snug" },
        { value: "normal", label: "Standard" },
        { value: "airy", label: "Roomy" },
      ],
    };
    expect(describeTweak(testShowcaseBlock, "stacked", spacing)).toEqual(expected);
    expect(describeTweak(testShowcaseBlock, "split", spacing)).toEqual(expected);
  });

  it("are left out of a layout without that field, or of a layout that does not exist", () => {
    const onlyStacked: BlockDefinition = {
      ...testShowcaseBlock,
      tweaks: [{ id: "lean", label: "Lean", path: ["leaning"] }],
      layouts: [
        ...testShowcaseBlock.layouts,
        {
          id: "leaning",
          label: "Test leaning",
          schema: z.strictObject({
            leaning: choice(
              { left: "Left", right: "Right" },
              { label: "Lean", help: "Which way." },
            ),
          }),
        },
      ],
      defaults: (layout) =>
        layout === "leaning" ? { leaning: "left" } : testShowcaseBlock.defaults(layout),
    };
    const registry = createRegistry({ blocks: [onlyStacked], fonts: [] });
    const block = registry.get("test-showcase");
    const tweak = block?.tweaks[0];
    if (!block || !tweak) throw new Error("No block");
    expect(describeTweak(block, "leaning", tweak)?.options.map((option) => option.value)).toEqual([
      "left",
      "right",
    ]);
    expect(describeTweak(block, "stacked", tweak)).toBeUndefined();
    expect(describeTweak(block, "nowhere", tweak)).toBeUndefined();
    expect(layoutOf(block, "nowhere")).toBeUndefined();
  });
});
