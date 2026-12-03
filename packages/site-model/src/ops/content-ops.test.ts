import { describe, expect, it } from "vitest";
import * as z from "zod";

import {
  bakerySite,
  makeBakerySite,
  testBlocks,
  testFonts,
  testMastheadBlock,
  testRegistry,
} from "../fixtures";
import {
  createRegistry,
  validateSection,
  type BlockDefinition,
  type BlockRegistry,
} from "../registry";
import { choice, field } from "../schema/labels";
import { parseSite } from "../schema/parse-site";
import type { Path } from "../schema/path";
import type { Section, Site, UnconfirmedFact } from "../schema/site";
import { applyOp } from "./apply";
import type { Applied } from "./types";
import { opSchema, type Op } from "./schema";
import {
  allSections,
  applyAll,
  freezeDeep,
  plainSentenceProblems,
  roundTrip,
  strayFacts,
} from "./test-support";

/** A plain deep copy, as JSON gives. */
const jsonCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const fact = (id: string, sectionId: string, path: Path, reason = "The AI guessed this.") =>
  ({ id, sectionId, path, reason }) as UnconfirmedFact;

/** The bakery, frozen, with these details to check after its own one. */
function bakeryWith(...facts: UnconfirmedFact[]): Site {
  const site = makeBakerySite();
  return freezeDeep({ ...site, unconfirmed: [...site.unconfirmed, ...facts] });
}

/** The section with `id` in `site`. */
function sectionOf(site: Site, id: string): Section {
  const found = allSections(site).find((section) => section.id === id);
  if (!found) throw new Error(`no section ${id}`);
  return found;
}

const propsOf = (site: Site, id: string) => sectionOf(site, id).props as Record<string, unknown>;

/**
 * Applies `op`, then its inverse (as JSON), checks the site comes back strictly,
 * that the result is a valid site whose details all point somewhere, that the
 * inverse is made of operations, and that the AI gets exactly what the owner
 * gets. Returns what applying gave.
 */
function expectRoundTrip(site: Site, op: unknown, registry: BlockRegistry = testRegistry): Applied {
  const result = roundTrip(site, op, registry, "owner");
  if (!result.ok) throw new Error(result.error.message);
  const { applied, restored } = result.value;
  expect(restored).toStrictEqual(site);
  expect(parseSite(applied.site)).toMatchObject({ ok: true });
  expect(strayFacts(applied.site)).toEqual([]);
  for (const section of allSections(applied.site)) {
    expect(validateSection(section, registry).ok).toBe(true);
  }
  for (const inverse of applied.inverse) expect(opSchema.safeParse(inverse).success).toBe(true);
  // Whoever sends it, an accepted operation does the same thing.
  expect(applyOp(site, op, registry, "ai")).toStrictEqual({ ok: true, value: applied });
  // Twice on equal sites, strictly equal results.
  expect(applyOp(jsonCopy(site), op, registry, "owner")).toStrictEqual({
    ok: true,
    value: applied,
  });
  return applied;
}

/** Applies `op` and expects a refusal with `code`, a plain message and the given paths. */
function expectRefused(
  site: Site,
  op: unknown,
  code: string,
  where: { path?: Path; field?: Path } = {},
  registry: BlockRegistry = testRegistry,
): string {
  const result = applyOp(site, op, registry, "owner");
  expect(result.ok).toBe(false);
  if (result.ok) return "";
  expect(result.error.code).toBe(code);
  if (where.path) expect(result.error.path).toEqual(where.path);
  if (where.field) expect(result.error.field).toEqual(where.field);
  else expect(result.error.field).toBeUndefined();
  expect(plainSentenceProblems(result.error.message)).toEqual([]);
  expect(result.error.problems[0]?.message).toBe(result.error.message);
  // The AI is refused the same way.
  expect(applyOp(site, op, registry, "ai")).toStrictEqual(result);
  return result.error.message;
}

const throwingValue = () =>
  Object.defineProperty({}, "title", {
    enumerable: true,
    get() {
      throw new Error("boom");
    },
  });

// ---------------------------------------------------------------------------
// A registry with more layouts, for setLayout and lists with a minimum
// ---------------------------------------------------------------------------

const shortTitleMasthead = z.strictObject({
  siteTitle: field(z.string().min(1).max(10), {
    label: "Business name",
    help: "Your business name, short enough to sit over the menu.",
  }),
  tagline: field(z.string().min(1).max(40), {
    label: "Tagline",
    help: "A few words under your name.",
  }),
});

/** The test masthead with a second layout, so a shared section can change layout. */
const twoLayoutMasthead: BlockDefinition = {
  ...testMastheadBlock,
  layouts: [
    ...testMastheadBlock.layouts,
    { id: "stacked-title", label: "Test stacked title", schema: shortTitleMasthead },
  ],
  defaults: (layout) =>
    layout === "stacked-title"
      ? { siteTitle: "Your name", tagline: "Fresh every day" }
      : testMastheadBlock.defaults(layout),
};

const step = field(z.string().min(1).max(40), {
  label: "Step",
  help: "One thing to do.",
  start: "A new step",
});
const steps = field(z.array(step).min(1).max(3), {
  label: "Steps",
  help: "What to do, in order. At least one.",
});
const style = field(
  choice({ plain: "Plain", bold: "Bold" }, { label: "Look of the list", help: "How it looks." }),
  { label: "Look of the list", help: "How it looks.", start: "plain" },
);

/** What the boxed layout's defaults() returns: the same object every time. */
const boxedStart = Object.freeze({ steps: Object.freeze(["Call us"]), note: "Ready when you are" });

/** What the compact layout's defaults() returns: the same object every time. */
const compactStart = Object.freeze({
  steps: Object.freeze(["Only step"]),
  look: "bold",
  badge: "New",
});

const checklistBlock: BlockDefinition = {
  type: "test-checklist",
  label: "Test checklist",
  description: "Test double for a list that must keep one entry, in two layouts.",
  placement: "page",
  layouts: [
    {
      id: "list",
      label: "Test list",
      schema: z.strictObject({
        steps,
        note: field(z.string().min(1).max(40), {
          label: "Note",
          help: "A line under the list.",
          start: "A note",
        }).exactOptional(),
        look: style.exactOptional(),
      }),
    },
    {
      id: "boxed",
      label: "Test boxed",
      schema: z
        .strictObject({
          steps,
          note: field(z.string().min(1).max(40), { label: "Note", help: "A line under the list." }),
        })
        .refine((value) => value.steps.length <= 2, {
          message: "A boxed list holds at most two steps. Remove a step, or choose another layout.",
        }),
    },
    {
      id: "compact",
      label: "Test compact",
      schema: z.strictObject({
        steps: field(z.array(step).min(1).max(1), { label: "Steps", help: "The one thing to do." }),
        look: style.exactOptional(),
        badge: field(z.string().min(1).max(20), {
          label: "Badge",
          help: "A word or two on the corner.",
          start: "New",
        }).exactOptional(),
      }),
    },
  ],
  defaults: (layout) =>
    layout === "boxed"
      ? boxedStart
      : layout === "compact"
        ? compactStart
        : { steps: ["First step"] },
  tweaks: [],
};

const moreRegistry = createRegistry({
  blocks: [twoLayoutMasthead, ...testBlocks.slice(1), checklistBlock],
  fonts: testFonts,
});

/** The bakery with a checklist section on the menu page, holding `items` and maybe a note. */
function bakeryWithChecklist(items: string[], note?: string): Site {
  const props: Record<string, unknown> = { steps: items };
  if (note !== undefined) props.note = note;
  const added = applyOp(
    makeBakerySite(),
    {
      type: "addSection",
      pageId: "pg_menu",
      section: { id: "sec_check", block: "test-checklist", layout: "list", props },
      index: 1,
    },
    moreRegistry,
    "owner",
  );
  if (!added.ok) throw new Error(added.error.message);
  return freezeDeep(added.value.site);
}

// ---------------------------------------------------------------------------
// setProp
// ---------------------------------------------------------------------------

describe("setProp", () => {
  it("replaces a value, keeps the detail at it, and the inverse writes back the old value", () => {
    const site = bakeryWith(fact("fact_head", "sec_menubread", ["heading"]));
    const op = { type: "setProp", sectionId: "sec_menubread", path: ["heading"], value: "Loaves" };
    const applied = expectRoundTrip(site, op);
    expect(propsOf(applied.site, "sec_menubread").heading).toBe("Loaves");
    expect(applied.site.unconfirmed).toBe(site.unconfirmed);
    expect(applied.inverse).toStrictEqual([
      {
        type: "setProp",
        sectionId: "sec_menubread",
        path: ["heading"],
        value: "Bread and pastries",
      },
    ]);
  });

  it("writes inside a list's entry and inside a shared value (a button's words, a picture's description)", () => {
    for (const path of [
      ["items", 1, "title"],
      ["action", "label"],
      ["picture", "alt"],
      ["items", 2, "tags", 0],
    ]) {
      const applied = expectRoundTrip(bakerySite, {
        type: "setProp",
        sectionId: "sec_menubread",
        path,
        value: "Rye",
      });
      expect(applied.site.pages[1]?.sections[0]?.props).not.toStrictEqual(
        bakerySite.pages[1]?.sections[0]?.props,
      );
    }
  });

  it("changes the shared header and footer like any section", () => {
    const top = expectRoundTrip(bakerySite, {
      type: "setProp",
      sectionId: "sec_header",
      path: ["siteTitle"],
      value: "Crumb",
    });
    expect((top.site.shared.header.props as { siteTitle: string }).siteTitle).toBe("Crumb");
    expectRoundTrip(bakerySite, {
      type: "setProp",
      sectionId: "sec_footer",
      path: ["note"],
      value: "Open every day.",
    });
  });

  it("switches an optional field on with the value given, and the inverse switches it off, leaving no key", () => {
    const link = { label: "Order", to: { kind: "phone", number: "0113 496 0000" } };
    const op = { type: "setProp", sectionId: "sec_homexmas", path: ["action"], value: link };
    const applied = expectRoundTrip(bakerySite, op);
    expect(propsOf(applied.site, "sec_homexmas").action).toStrictEqual(link);
    expect(applied.inverse).toStrictEqual([
      { type: "setProp", sectionId: "sec_homexmas", path: ["action"], value: null },
    ]);
  });

  it("switches an optional field on with its starting value when no value is given, as a fresh copy", () => {
    const op = { type: "setProp", sectionId: "sec_homexmas", path: ["action"] };
    const applied = expectRoundTrip(bakerySite, op);
    const start = { label: "Find out more", to: { kind: "url", href: "https://example.com" } };
    expect(propsOf(applied.site, "sec_homexmas").action).toStrictEqual(start);
    const again = applyOp(bakerySite, op, testRegistry, "owner");
    if (!again.ok) throw new Error(again.error.message);
    expect(propsOf(again.value.site, "sec_homexmas").action).not.toBe(
      propsOf(applied.site, "sec_homexmas").action,
    );
    // Inside a list's entry too: an entry's optional price.
    const price = expectRoundTrip(bakerySite, {
      type: "setProp",
      sectionId: "sec_menubread",
      path: ["items", 2, "price"],
    });
    expect((propsOf(price.site, "sec_menubread").items as { price?: number }[])[2]?.price).toBe(0);
  });

  it("switches an optional field off with null, removing the details under it, and the inverse brings both back", () => {
    const site = bakeryWith(
      fact("fact_button", "sec_homehero", ["action", "label"]),
      fact("fact_head", "sec_homehero", ["heading"]),
    );
    const op = { type: "setProp", sectionId: "sec_homehero", path: ["action"], value: null };
    const applied = expectRoundTrip(site, op);
    expect(Object.hasOwn(propsOf(applied.site, "sec_homehero"), "action")).toBe(false);
    expect(applied.site.unconfirmed.map((entry) => entry.id)).toEqual([
      "fact_loafprice",
      "fact_head",
    ]);
    expect(applied.inverse).toStrictEqual([
      {
        type: "setProp",
        sectionId: "sec_homehero",
        path: ["action"],
        value: propsOf(site, "sec_homehero").action,
      },
      { type: "flagUnconfirmed", fact: site.unconfirmed[1], index: 1 },
    ]);
  });

  it("leaves the details of other sections alone, even at the same place", () => {
    const site = bakeryWith(
      fact("fact_button", "sec_homebaked", ["action", "label"]),
      fact("fact_items", "sec_homebaked", ["items", 1, "title"]),
    );
    const off = expectRoundTrip(site, {
      type: "setProp",
      sectionId: "sec_homehero",
      path: ["action"],
      value: null,
    });
    expect(off.site.unconfirmed).toBe(site.unconfirmed);
    const fewer = expectRoundTrip(site, {
      type: "setProp",
      sectionId: "sec_menubread",
      path: ["items"],
      value: [{ title: "Loaf", detail: "", price: 4, tags: [] }],
    });
    expect(fewer.site.unconfirmed).toBe(site.unconfirmed);
  });

  it("refuses a change to a section whose kind the builder no longer has, plainly", () => {
    const without = createRegistry({ blocks: testBlocks.slice(0, 2), fonts: testFonts });
    for (const op of [
      { type: "setProp", sectionId: "sec_homehero", path: ["heading"], value: "A" },
      { type: "insertItem", sectionId: "sec_homebaked", path: ["items"], index: 0 },
      { type: "setLayout", sectionId: "sec_homehero", layout: "stacked" },
    ]) {
      const message = expectRefused(bakerySite, op, "invalid-section", {}, without);
      expect(message).toBe("This kind of section isn't available. Choose another kind of section.");
    }
  });

  it("switching off a field that is already off changes nothing", () => {
    const op = { type: "setProp", sectionId: "sec_homexmas", path: ["action"], value: null };
    const result = applyOp(bakerySite, op, testRegistry, "owner");
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.site).toBe(bakerySite);
    expect(result.value.inverse).toStrictEqual([op]);
  });

  it("replaces the whole content at the empty path, removing the details whose value went", () => {
    const site = bakeryWith(
      fact("fact_head", "sec_menubread", ["heading"]),
      fact("fact_tag", "sec_menubread", ["items", 1, "tags", 1]),
    );
    const props = {
      heading: "Bread",
      body: "",
      picture: { alt: "" },
      style: { spacing: "tight", highlight: false },
      items: [{ title: "Loaf", detail: "", price: 3, tags: ["Hot"] }],
    };
    const applied = expectRoundTrip(site, {
      type: "setProp",
      sectionId: "sec_menubread",
      path: [],
      value: props,
    });
    expect(propsOf(applied.site, "sec_menubread")).toStrictEqual(props);
    expect(applied.site.unconfirmed.map((entry) => entry.id)).toEqual([
      "fact_loafprice",
      "fact_head",
    ]);
  });

  it("a list made shorter by a new value takes the details past its end with it", () => {
    const site = bakeryWith(
      fact("fact_bun", "sec_menubread", ["items", 2, "title"]),
      fact("fact_list", "sec_menubread", ["items"]),
    );
    const items = [{ title: "Loaf", detail: "", price: 4, tags: [] }];
    const applied = expectRoundTrip(site, {
      type: "setProp",
      sectionId: "sec_menubread",
      path: ["items"],
      value: items,
    });
    expect(applied.site.unconfirmed.map((entry) => entry.id)).toEqual([
      "fact_loafprice",
      "fact_list",
    ]);
  });

  it("a value replaced by its starting value takes every detail at and under it", () => {
    const site = bakeryWith(fact("fact_croissant", "sec_menubread", ["items", 0, "title"]));
    const applied = expectRoundTrip(site, {
      type: "setProp",
      sectionId: "sec_menubread",
      path: ["items", 0],
    });
    expect((propsOf(applied.site, "sec_menubread").items as unknown[])[0]).toStrictEqual({
      title: "New item",
      detail: "",
      tags: [],
    });
    expect(applied.site.unconfirmed).toStrictEqual([]);
  });

  it("a starting value strictly equal to the value there keeps the details at and under it, for the owner and the AI", () => {
    // The first loaf is already the list's starting entry, flagged as a whole and in one field.
    const start = { title: "New item", detail: "", tags: [] };
    const base = makeBakerySite();
    const items = (propsOf(base, "sec_menubread").items as unknown[]).slice();
    items[0] = start;
    propsOf(base, "sec_menubread").items = items;
    const site = freezeDeep({
      ...base,
      unconfirmed: [
        fact("fact_entry", "sec_menubread", ["items", 0]),
        fact("fact_title", "sec_menubread", ["items", 0, "title"]),
      ],
    });
    const op = { type: "setProp", sectionId: "sec_menubread", path: ["items", 0] };
    // The AI gets exactly what the owner gets (expectRoundTrip checks it).
    const applied = expectRoundTrip(site, op);
    expect((propsOf(applied.site, "sec_menubread").items as unknown[])[0]).toStrictEqual(start);
    expect(applied.site.unconfirmed).toStrictEqual(site.unconfirmed);
    // Nothing to put back: the inverse writes back the old value and nothing else.
    expect(applied.inverse).toStrictEqual([
      { type: "setProp", sectionId: "sec_menubread", path: ["items", 0], value: start },
    ]);
    // An optional field switched on again with its own starting value keeps its detail too.
    const withNote = bakeryWithChecklist(["Call us"], "A note");
    const noted = freezeDeep({
      ...withNote,
      unconfirmed: [fact("fact_note", "sec_check", ["note"])],
    });
    const again = expectRoundTrip(
      noted,
      { type: "setProp", sectionId: "sec_check", path: ["note"] },
      moreRegistry,
    );
    expect(again.site.unconfirmed.map((entry) => entry.id)).toEqual(["fact_note"]);
    // A starting value that differs still takes them.
    const replaced = expectRoundTrip(
      freezeDeep({ ...withNote, unconfirmed: [fact("fact_step", "sec_check", ["steps", 0])] }),
      { type: "setProp", sectionId: "sec_check", path: ["steps", 0] },
      moreRegistry,
    );
    expect(replaced.site.unconfirmed).toStrictEqual([]);
  });

  it("refuses a required field switched off, naming it", () => {
    const message = expectRefused(
      bakerySite,
      { type: "setProp", sectionId: "sec_homehero", path: ["heading"], value: null },
      "invalid-section",
      { path: ["path"], field: ["heading"] },
    );
    expect(message).toBe("“Heading” is missing. Fill it in.");
  });

  it("refuses null for an entry of a list and for the whole content", () => {
    expect(
      expectRefused(
        bakerySite,
        { type: "setProp", sectionId: "sec_menubread", path: ["items", 0], value: null },
        "invalid-op",
        { path: ["value"] },
      ),
    ).toBe(
      "An entry in a list can't be left empty, so nothing was changed. Remove the entry instead.",
    );
    expect(
      expectRefused(
        bakerySite,
        { type: "setProp", sectionId: "sec_menubread", path: [], value: null },
        "invalid-op",
        { path: ["value"] },
      ),
    ).toBe(
      "A section can't be left with nothing in it, so nothing was changed. Remove the section instead.",
    );
  });

  it("refuses no value where there is no starting value to give", () => {
    const message = expectRefused(
      bakerySite,
      { type: "setProp", sectionId: "sec_menubread", path: ["heading"] },
      "invalid-op",
      { path: ["value"] },
    );
    expect(message).toBe(
      "This change didn't say what to put there, and that part of the section has no starting content. Say what to put there and try again.",
    );
    expectRefused(
      bakerySite,
      { type: "setProp", sectionId: "sec_menubread", path: [] },
      "invalid-op",
      {
        path: ["value"],
      },
    );
  });

  it("refuses content that doesn't fit, naming the field, with the place in the value and in the section", () => {
    const long = expectRefused(
      bakerySite,
      { type: "setProp", sectionId: "sec_homehero", path: ["heading"], value: "x".repeat(81) },
      "invalid-section",
      { path: ["value"], field: ["heading"] },
    );
    expect(long).toBe("“Heading” is too long. Shorten it to 80 characters or fewer.");
    const inside = expectRefused(
      bakerySite,
      {
        type: "setProp",
        sectionId: "sec_menubread",
        path: ["items", 0],
        value: { title: "", detail: "", tags: [] },
      },
      "invalid-section",
      { path: ["value", "title"], field: ["items", 0, "title"] },
    );
    expect(inside).toBe("“Item name” is empty. Write something in it.");
    expectRefused(
      bakerySite,
      { type: "setProp", sectionId: "sec_menubread", path: ["style", "spacing"], value: "huge" },
      "invalid-section",
      { path: ["value"], field: ["style", "spacing"] },
    );
  });

  it("refuses a change whose problem is outside the value written, at the part of the section it is in", () => {
    // Marking a described picture as decoration: the description is the problem.
    const message = expectRefused(
      bakerySite,
      { type: "setProp", sectionId: "sec_homehero", path: ["picture", "decorative"], value: true },
      "invalid-section",
      { path: ["path"], field: ["picture", "alt"] },
    );
    expect(message).toBe(
      "A picture that is only decoration isn't read aloud, so it has no description. Remove the description, or say the picture isn't only decoration.",
    );
  });

  it("refuses -0 in the value as an ordinary problem, named by the field, never changed to 0", () => {
    const message = expectRefused(
      bakerySite,
      { type: "setProp", sectionId: "sec_menubread", path: ["items", 1, "price"], value: -0 },
      "invalid-section",
      { path: ["value"], field: ["items", 1, "price"] },
    );
    expect(message).toBe("“Price” isn't filled in correctly. Change it and try again.");
    expectRefused(
      bakerySite,
      {
        type: "setProp",
        sectionId: "sec_menubread",
        path: ["items", 1],
        value: { title: "Croissant", detail: "", price: -0, tags: [] },
      },
      "invalid-section",
      { path: ["value", "price"], field: ["items", 1, "price"] },
    );
  });

  it("refuses a value holding a key that is empty (undefined)", () => {
    const message = expectRefused(
      bakerySite,
      { type: "setProp", sectionId: "sec_menubread", path: ["heading"], value: undefined },
      "invalid-op",
      { path: ["value"] },
    );
    expect(message).toBe(
      "Something in this change is empty. Fill it in, or leave it out, and try again.",
    );
  });

  it("refuses a section the site does not have, and a part of the section that isn't there", () => {
    expectRefused(
      bakerySite,
      { type: "setProp", sectionId: "sec_gone", path: ["heading"], value: "A" },
      "unknown-node",
      { path: ["sectionId"] },
    );
    for (const path of [
      ["colour"],
      ["action", "label"],
      ["heading", "words"],
      ["items", "first"],
    ]) {
      const message = expectRefused(
        bakerySite,
        { type: "setProp", sectionId: "sec_homexmas", path, value: "A" },
        "unknown-node",
        { path: ["path"] },
      );
      expect(message).toBe(
        "The part of the section this change is for isn't there. It may have been removed or switched off. Choose something in the section and try again.",
      );
    }
  });

  it("refuses a place past the end of a list, naming the list and the step", () => {
    const message = expectRefused(
      bakerySite,
      { type: "setProp", sectionId: "sec_homebaked", path: ["items", 2, "title"], value: "Rye" },
      "out-of-range",
      { path: ["path", 1] },
    );
    expect(message).toBe(
      "“Items” has 2 entries, so there's no such place in it. Choose an entry that's in the list.",
    );
  });

  it("gives a plain error, never an exception, for a value that throws when read", () => {
    let result: unknown;
    expect(() => {
      result = applyOp(
        bakerySite,
        { type: "setProp", sectionId: "sec_menubread", path: ["items", 0], value: throwingValue() },
        testRegistry,
        "owner",
      );
    }).not.toThrow();
    expect(result).toMatchObject({ ok: false, error: { code: "fault" } });
  });

  it("stores the value as written, sharing no object with the operation", () => {
    const value = { title: "Rye", detail: "", tags: ["Dark"] };
    const result = applyOp(
      bakerySite,
      freezeDeep({ type: "setProp", sectionId: "sec_menubread", path: ["items", 0], value }),
      testRegistry,
      "owner",
    );
    if (!result.ok) throw new Error(result.error.message);
    const stored = (propsOf(result.value.site, "sec_menubread").items as unknown[])[0];
    expect(stored).toStrictEqual(value);
    expect(stored).not.toBe(value);
  });
});

// ---------------------------------------------------------------------------
// insertItem
// ---------------------------------------------------------------------------

describe("insertItem", () => {
  it("adds the list's starting entry when no value is given, moving the details after it, and the inverse removes it", () => {
    const site = bakeryWith(
      fact("fact_bun", "sec_menubread", ["items", 2, "title"]),
      fact("fact_list", "sec_menubread", ["items"]),
      fact("fact_other", "sec_cakesorder", ["items", 1, "title"]),
    );
    const op = { type: "insertItem", sectionId: "sec_menubread", path: ["items"], index: 1 };
    const applied = expectRoundTrip(site, op);
    const items = propsOf(applied.site, "sec_menubread").items as { title: string }[];
    expect(items.map((item) => item.title)).toEqual([
      "Sourdough loaf",
      "New item",
      "Croissant",
      "Cinnamon bun",
    ]);
    expect(applied.site.unconfirmed.map((entry) => [entry.id, entry.path])).toEqual([
      ["fact_loafprice", ["items", 0, "price"]],
      ["fact_bun", ["items", 3, "title"]],
      ["fact_list", ["items"]],
      ["fact_other", ["items", 1, "title"]],
    ]);
    expect(applied.inverse).toStrictEqual([
      { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 1 },
    ]);
    // A fresh copy each time.
    const again = applyOp(site, op, testRegistry, "owner");
    if (!again.ok) throw new Error(again.error.message);
    expect((propsOf(again.value.site, "sec_menubread").items as unknown[])[1]).not.toBe(items[1]);
  });

  it("adds the value given at the end, and into a list inside an entry, moving the details in it", () => {
    const site = bakeryWith(fact("fact_warm", "sec_menubread", ["items", 1, "tags", 1]));
    const end = expectRoundTrip(site, {
      type: "insertItem",
      sectionId: "sec_menubread",
      path: ["items"],
      index: 3,
      value: { title: "Rye", detail: "Dark.", tags: [] },
    });
    expect((propsOf(end.site, "sec_menubread").items as unknown[]).length).toBe(4);
    const inner = expectRoundTrip(site, {
      type: "insertItem",
      sectionId: "sec_menubread",
      path: ["items", 1, "tags"],
      index: 0,
      value: "Butter",
    });
    expect(inner.site.unconfirmed[1]?.path).toEqual(["items", 1, "tags", 2]);
  });

  it("an entry added to a list inside one entry leaves the details in the same list of another entry alone", () => {
    const site = bakeryWith(fact("fact_warm", "sec_menubread", ["items", 1, "tags", 1]));
    const applied = expectRoundTrip(site, {
      type: "insertItem",
      sectionId: "sec_menubread",
      path: ["items", 2, "tags"],
      index: 0,
      value: "Sweet",
    });
    expect(applied.site.unconfirmed).toBe(site.unconfirmed);
  });

  it("an entry added to the outer list moves the details inside the entries after it", () => {
    const site = bakeryWith(fact("fact_warm", "sec_menubread", ["items", 1, "tags", 1]));
    const applied = expectRoundTrip(site, {
      type: "insertItem",
      sectionId: "sec_menubread",
      path: ["items"],
      index: 0,
    });
    expect(applied.site.unconfirmed.map((entry) => entry.path)).toEqual([
      ["items", 1, "price"],
      ["items", 2, "tags", 1],
    ]);
  });

  it("adds to the shared header's menu", () => {
    const applied = expectRoundTrip(bakerySite, {
      type: "insertItem",
      sectionId: "sec_header",
      path: ["menu"],
      index: 5,
    });
    expect((applied.site.shared.header.props as { menu: unknown[] }).menu.length).toBe(6);
  });

  it("refuses a place past the end of the list", () => {
    const message = expectRefused(
      bakerySite,
      { type: "insertItem", sectionId: "sec_homebaked", path: ["items"], index: 3 },
      "out-of-range",
      { path: ["index"] },
    );
    expect(message).toBe(
      "“Items” has 2 entries, so there's no such place in it. Choose a place from the start of the list to the end.",
    );
  });

  it("refuses an entry for a list that is full, saying so", () => {
    const site = makeBakerySite();
    const header = site.shared.header;
    const menu = (header.props as { menu: unknown[] }).menu;
    const full = freezeDeep({
      ...site,
      shared: {
        ...site.shared,
        header: {
          ...header,
          props: { ...(header.props as object), menu: [...menu, ...menu.slice(0, 3)] },
        },
      },
    });
    const message = expectRefused(
      full,
      { type: "insertItem", sectionId: "sec_header", path: ["menu"], index: 0 },
      "invalid-section",
      { path: ["path"], field: ["menu"] },
    );
    expect(message).toBe(
      "“Menu” already has 8 entries, the most it can hold. Remove one before adding another.",
    );
  });

  it("refuses an entry whose own list is too long with that list's words, not the full list's", () => {
    // The list it goes into has room; the entry's tags are one too many.
    const message = expectRefused(
      bakerySite,
      {
        type: "insertItem",
        sectionId: "sec_menubread",
        path: ["items"],
        index: 1,
        value: { title: "Rye", detail: "", tags: ["a", "b", "c", "d", "e"] },
      },
      "invalid-section",
      { path: ["value", "tags"], field: ["items", 1, "tags"] },
    );
    expect(message).toBe("“Tags” has too many entries. Remove some so there are 4 or fewer.");
  });

  it("refuses an entry that doesn't fit, naming the field with its place in the value and in the section", () => {
    const message = expectRefused(
      bakerySite,
      {
        type: "insertItem",
        sectionId: "sec_menubread",
        path: ["items"],
        index: 1,
        value: { title: "Rye", detail: "", price: -0, tags: [] },
      },
      "invalid-section",
      { path: ["value", "price"], field: ["items", 1, "price"] },
    );
    expect(message).toBe("“Price” isn't filled in correctly. Change it and try again.");
    expectRefused(
      bakerySite,
      { type: "insertItem", sectionId: "sec_menubread", path: ["items"], index: 0, value: "Rye" },
      "invalid-section",
      { path: ["value"], field: ["items", 0] },
    );
  });

  it("refuses something that isn't a list, a list that isn't there, and a list too deep for its entries", () => {
    const notList = expectRefused(
      bakerySite,
      { type: "insertItem", sectionId: "sec_menubread", path: ["heading"], index: 0 },
      "unknown-node",
      { path: ["path"] },
    );
    expect(notList).toBe(
      "That part of the section isn't a list, so nothing could be added, removed or moved in it. Choose a list in the section and try again.",
    );
    expectRefused(
      bakerySite,
      { type: "insertItem", sectionId: "sec_homehero", path: ["items"], index: 0 },
      "unknown-node",
      { path: ["path"] },
    );
    expectRefused(
      bakerySite,
      { type: "insertItem", sectionId: "sec_menubread", path: ["items", 7, "tags"], index: 0 },
      "out-of-range",
      { path: ["path", 1] },
    );
    expectRefused(
      bakerySite,
      {
        type: "insertItem",
        sectionId: "sec_menubread",
        path: Array.from({ length: 16 }, () => "items"),
        index: 0,
      },
      "invalid-op",
      { path: ["path"] },
    );
    expectRefused(
      bakerySite,
      { type: "insertItem", sectionId: "sec_gone", path: ["items"], index: 0 },
      "unknown-node",
      { path: ["sectionId"] },
    );
  });

  it("gives a plain error, never an exception, for a value that throws when read", () => {
    const result = applyOp(
      bakerySite,
      {
        type: "insertItem",
        sectionId: "sec_menubread",
        path: ["items"],
        index: 0,
        value: throwingValue(),
      },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({ ok: false, error: { code: "fault" } });
  });
});

// ---------------------------------------------------------------------------
// removeItem
// ---------------------------------------------------------------------------

describe("removeItem", () => {
  it("removes an entry and the details in it, moves the details after it, and the inverse brings all back at their places", () => {
    const site = bakeryWith(
      fact("fact_croissant", "sec_menubread", ["items", 1, "title"]),
      fact("fact_head", "sec_menubread", ["heading"]),
      fact("fact_warm", "sec_menubread", ["items", 1, "tags", 1]),
      fact("fact_bun", "sec_menubread", ["items", 2, "tags", 0]),
      fact("fact_list", "sec_menubread", ["items"]),
    );
    const op = { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 1 };
    const applied = expectRoundTrip(site, op);
    expect(applied.site.unconfirmed.map((entry) => [entry.id, entry.path])).toEqual([
      ["fact_loafprice", ["items", 0, "price"]],
      ["fact_head", ["heading"]],
      ["fact_bun", ["items", 1, "tags", 0]],
      ["fact_list", ["items"]],
    ]);
    const items = propsOf(site, "sec_menubread").items as unknown[];
    expect(applied.inverse).toStrictEqual([
      {
        type: "insertItem",
        sectionId: "sec_menubread",
        path: ["items"],
        index: 1,
        value: items[1],
      },
      { type: "flagUnconfirmed", fact: site.unconfirmed[1], index: 1 },
      { type: "flagUnconfirmed", fact: site.unconfirmed[3], index: 3 },
    ]);
  });

  it("removes an entry of a list inside an entry, and of the shared header's menu", () => {
    const site = bakeryWith(fact("fact_fresh", "sec_menubread", ["items", 1, "tags", 0]));
    const applied = expectRoundTrip(site, {
      type: "removeItem",
      sectionId: "sec_menubread",
      path: ["items", 1, "tags"],
      index: 0,
    });
    expect(applied.site.unconfirmed.map((entry) => entry.id)).toEqual(["fact_loafprice"]);
    expectRoundTrip(bakerySite, {
      type: "removeItem",
      sectionId: "sec_header",
      path: ["menu"],
      index: 4,
    });
  });

  it("refuses an entry that isn't in the list", () => {
    const message = expectRefused(
      bakerySite,
      { type: "removeItem", sectionId: "sec_homebaked", path: ["items"], index: 2 },
      "out-of-range",
      { path: ["index"] },
    );
    expect(message).toBe(
      "“Items” has 2 entries, so there's no such place in it. Choose an entry that's in the list.",
    );
    expect(
      expectRefused(
        bakerySite,
        { type: "removeItem", sectionId: "sec_homexmas", path: ["items"], index: 0 },
        "out-of-range",
      ),
    ).toBe(
      "“Items” has 0 entries, so there's no such place in it. Choose an entry that's in the list.",
    );
  });

  it("refuses to take a list below the fewest entries it needs, saying so", () => {
    const site = bakeryWithChecklist(["Call us"]);
    const message = expectRefused(
      site,
      { type: "removeItem", sectionId: "sec_check", path: ["steps"], index: 0 },
      "invalid-section",
      { path: ["path"], field: ["steps"] },
      moreRegistry,
    );
    expect(message).toBe(
      "“Steps” needs at least 1 entry, so this one can't be removed. Add another entry first, or change this one instead.",
    );
    expectRoundTrip(
      bakeryWithChecklist(["Call us", "Come in"]),
      { type: "removeItem", sectionId: "sec_check", path: ["steps"], index: 0 },
      moreRegistry,
    );
  });

  it("refuses something that isn't a list", () => {
    expectRefused(
      bakerySite,
      { type: "removeItem", sectionId: "sec_menubread", path: ["picture"], index: 0 },
      "unknown-node",
      { path: ["path"] },
    );
  });

  it("gives a plain error, never an exception, for an operation that throws when read", () => {
    const op = { type: "removeItem", sectionId: "sec_menubread", path: ["items"] };
    Object.defineProperty(op, "index", {
      enumerable: true,
      get() {
        throw new Error("boom");
      },
    });
    expect(applyOp(bakerySite, op, testRegistry, "owner")).toMatchObject({
      ok: false,
      error: { code: "fault" },
    });
  });
});

// ---------------------------------------------------------------------------
// moveItem
// ---------------------------------------------------------------------------

describe("moveItem", () => {
  const site = bakeryWith(
    fact("fact_croissant", "sec_menubread", ["items", 1, "title"]),
    fact("fact_bun", "sec_menubread", ["items", 2, "tags", 0]),
    fact("fact_list", "sec_menubread", ["items"]),
  );
  const titles = (at: Site) =>
    (propsOf(at, "sec_menubread").items as { title: string }[]).map((item) => item.title);

  it.each<[number, number, string[], Path[]]>([
    [
      0,
      2,
      ["Croissant", "Cinnamon bun", "Sourdough loaf"],
      [["items", 2, "price"], ["items", 0, "title"], ["items", 1, "tags", 0], ["items"]],
    ],
    [
      2,
      0,
      ["Cinnamon bun", "Sourdough loaf", "Croissant"],
      [["items", 1, "price"], ["items", 2, "title"], ["items", 0, "tags", 0], ["items"]],
    ],
    [
      1,
      2,
      ["Sourdough loaf", "Cinnamon bun", "Croissant"],
      [["items", 0, "price"], ["items", 2, "title"], ["items", 1, "tags", 0], ["items"]],
    ],
  ])(
    "moves entry %i to %i with the details in it, moves the others', and the inverse moves it back",
    (from, to, order, paths) => {
      const applied = expectRoundTrip(site, {
        type: "moveItem",
        sectionId: "sec_menubread",
        path: ["items"],
        from,
        to,
      });
      expect(titles(applied.site)).toEqual(order);
      expect(applied.site.unconfirmed.map((entry) => entry.path)).toEqual(paths);
      expect(applied.inverse).toStrictEqual([
        { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: to, to: from },
      ]);
    },
  );

  it("moving an entry to where it is changes nothing", () => {
    const op = { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: 1, to: 1 };
    const result = applyOp(site, op, testRegistry, "owner");
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.site).toBe(site);
    expect(result.value.inverse).toStrictEqual([op]);
  });

  it("moves an entry of a list inside an entry, and in the shared header's menu", () => {
    expectRoundTrip(bakerySite, {
      type: "moveItem",
      sectionId: "sec_menubread",
      path: ["items", 1, "tags"],
      from: 1,
      to: 0,
    });
    expectRoundTrip(bakerySite, {
      type: "moveItem",
      sectionId: "sec_header",
      path: ["menu"],
      from: 0,
      to: 4,
    });
  });

  it("refuses a place that isn't in the list, from or to", () => {
    expectRefused(
      site,
      { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: 3, to: 0 },
      "out-of-range",
      { path: ["from"] },
    );
    const message = expectRefused(
      site,
      { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: 0, to: 3 },
      "out-of-range",
      { path: ["to"] },
    );
    expect(message).toBe(
      "“Items” has 3 entries, so there's no such place in it. Choose an entry that's in the list.",
    );
  });

  it("refuses something that isn't a list, and a section the site does not have", () => {
    expectRefused(
      site,
      { type: "moveItem", sectionId: "sec_menubread", path: ["style"], from: 0, to: 1 },
      "unknown-node",
      { path: ["path"] },
    );
    expectRefused(
      site,
      { type: "moveItem", sectionId: "sec_gone", path: ["items"], from: 0, to: 1 },
      "unknown-node",
      { path: ["sectionId"] },
    );
  });

  it("gives a plain error, never an exception, for an operation that throws when read", () => {
    const op = new Proxy(
      { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: 0, to: 1 },
      {
        ownKeys() {
          throw new Error("boom");
        },
      },
    );
    expect(applyOp(site, op, testRegistry, "owner")).toMatchObject({
      ok: false,
      error: { code: "fault" },
    });
  });
});

// ---------------------------------------------------------------------------
// setLayout
// ---------------------------------------------------------------------------

describe("setLayout", () => {
  it("keeps what the two layouts share, starts the rest from the new layout's starting content, and the inverse gives back the old content exactly", () => {
    const site = bakeryWith(
      fact("fact_head", "sec_menubread", ["heading"]),
      fact("fact_button", "sec_menubread", ["action", "label"]),
    );
    const before = propsOf(site, "sec_menubread");
    const applied = expectRoundTrip(site, {
      type: "setLayout",
      sectionId: "sec_menubread",
      layout: "split",
    });
    const section = sectionOf(applied.site, "sec_menubread");
    expect(section.layout).toBe("split");
    expect(section.props).toStrictEqual({
      heading: before.heading,
      body: before.body,
      picture: before.picture,
      action: before.action,
      style: before.style,
      side: "left",
    });
    // The values kept are the very same, not copies.
    expect((section.props as Record<string, unknown>).picture).toBe(before.picture);
    // The details under the entries went with them; the others stayed.
    expect(applied.site.unconfirmed.map((entry) => entry.id)).toEqual(["fact_head", "fact_button"]);
    expect(applied.inverse).toStrictEqual([
      { type: "setLayout", sectionId: "sec_menubread", layout: "stacked", props: before },
      { type: "flagUnconfirmed", fact: site.unconfirmed[0], index: 0 },
    ]);
  });

  it("an optional field left out in the old layout stays out", () => {
    const applied = expectRoundTrip(bakerySite, {
      type: "setLayout",
      sectionId: "sec_homexmas",
      layout: "split",
    });
    expect(Object.hasOwn(propsOf(applied.site, "sec_homexmas"), "action")).toBe(false);
    expect(sectionOf(applied.site, "sec_homexmas").hidden).toBe(true);
  });

  it("a shared field whose value the new layout refuses takes the new starting value, with the details on it", () => {
    // The shared header: "Kirkstall Crumb" is too long for the short title.
    const site = bakeryWith(fact("fact_title", "sec_header", ["siteTitle"]));
    const applied = expectRoundTrip(
      site,
      { type: "setLayout", sectionId: "sec_header", layout: "stacked-title" },
      moreRegistry,
    );
    expect(applied.site.shared.header).toStrictEqual({
      ...site.shared.header,
      layout: "stacked-title",
      props: { siteTitle: "Your name", tagline: "Fresh every day" },
    });
    expect(applied.site.unconfirmed.map((entry) => entry.id)).toEqual(["fact_loafprice"]);
  });

  it("an optional field the new layout requires takes its starting content", () => {
    const site = bakeryWithChecklist(["Call us"]);
    const applied = expectRoundTrip(
      site,
      { type: "setLayout", sectionId: "sec_check", layout: "boxed" },
      moreRegistry,
    );
    expect(propsOf(applied.site, "sec_check")).toStrictEqual({
      steps: ["Call us"],
      note: "Ready when you are",
    });
    // Back again, the note is kept: the list layout has it too, as an optional field.
    const back = expectRoundTrip(
      applied.site,
      { type: "setLayout", sectionId: "sec_check", layout: "list" },
      moreRegistry,
    );
    expect(propsOf(back.site, "sec_check")).toStrictEqual({
      steps: ["Call us"],
      note: "Ready when you are",
    });
  });

  it("an optional field both layouts have stays out if it was out; one only the new layout has starts from its starting content, as a private copy", () => {
    const site = bakeryWithChecklist(["Call us", "Come in"]);
    const applied = expectRoundTrip(
      site,
      { type: "setLayout", sectionId: "sec_check", layout: "compact" },
      moreRegistry,
    );
    const props = propsOf(applied.site, "sec_check");
    // Two steps are too many for the compact layout's list: it takes the starting list.
    expect(props).toStrictEqual({ steps: ["Only step"], badge: "New" });
    expect(props.steps).not.toBe(compactStart.steps);
  });

  it("setting the layout a section already has changes nothing", () => {
    const op = { type: "setLayout", sectionId: "sec_menubread", layout: "stacked" };
    const result = applyOp(bakerySite, op, testRegistry, "owner");
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.site).toBe(bakerySite);
    expect(result.value.inverse).toStrictEqual([op]);
  });

  it("with content given, uses it, removing the details whose value is gone", () => {
    const site = bakeryWith(fact("fact_head", "sec_menubread", ["heading"]));
    const props = {
      heading: "Bread",
      body: "",
      picture: { alt: "" },
      style: { spacing: "normal", highlight: false },
      side: "right",
    };
    const applied = expectRoundTrip(site, {
      type: "setLayout",
      sectionId: "sec_menubread",
      layout: "split",
      props,
    });
    expect(propsOf(applied.site, "sec_menubread")).toStrictEqual(props);
    expect(applied.site.unconfirmed.map((entry) => entry.id)).toEqual(["fact_head"]);
  });

  it("with content given for the layout the section already has, uses it: the layout staying is no reason to ignore it", () => {
    const site = bakeryWith(fact("fact_head", "sec_menubread", ["heading"]));
    const props = {
      heading: "Bread",
      body: "",
      picture: { alt: "" },
      style: { spacing: "normal", highlight: false },
      items: [],
    };
    const applied = expectRoundTrip(site, {
      type: "setLayout",
      sectionId: "sec_menubread",
      layout: "stacked",
      props,
    });
    expect(sectionOf(applied.site, "sec_menubread").layout).toBe("stacked");
    expect(propsOf(applied.site, "sec_menubread")).toStrictEqual(props);
    // The loaf's price went with the items; the heading is still there, so its detail stays.
    expect(applied.site.unconfirmed.map((entry) => entry.id)).toEqual(["fact_head"]);
    expect(applied.inverse[0]).toStrictEqual({
      type: "setLayout",
      sectionId: "sec_menubread",
      layout: "stacked",
      props: propsOf(site, "sec_menubread"),
    });
  });

  it("refuses a layout the block doesn't have", () => {
    const message = expectRefused(
      bakerySite,
      { type: "setLayout", sectionId: "sec_menubread", layout: "wide" },
      "invalid-section",
      { path: ["layout"] },
    );
    expect(message).toBe("“Test showcase” doesn't have that layout. Choose one of its layouts.");
    expectRefused(
      bakerySite,
      { type: "setLayout", sectionId: "sec_menubread", layout: "Wide!" },
      "invalid-op",
      { path: ["layout"] },
    );
    expectRefused(
      bakerySite,
      { type: "setLayout", sectionId: "sec_gone", layout: "split" },
      "unknown-node",
      { path: ["sectionId"] },
    );
  });

  it("refuses content the new layout doesn't accept: given, naming the field; or a rule across fields", () => {
    expectRefused(
      bakerySite,
      {
        type: "setLayout",
        sectionId: "sec_menubread",
        layout: "split",
        props: {
          heading: "",
          body: "",
          picture: { alt: "" },
          style: { spacing: "normal", highlight: false },
          side: "left",
        },
      },
      "invalid-section",
      { path: ["props", "heading"], field: ["heading"] },
    );
    const message = expectRefused(
      bakeryWithChecklist(["A", "B", "C"]),
      { type: "setLayout", sectionId: "sec_check", layout: "boxed" },
      "invalid-section",
      { path: ["layout"], field: [] },
      moreRegistry,
    );
    expect(message).toBe(
      "A boxed list holds at most two steps. Remove a step, or choose another layout.",
    );
  });

  it("gives a plain error, never an exception, for content that throws when read", () => {
    const result = applyOp(
      bakerySite,
      { type: "setLayout", sectionId: "sec_menubread", layout: "split", props: throwingValue() },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({ ok: false, error: { code: "fault" } });
  });

  it("gives a fault, never an exception, when a block's starting content throws", () => {
    const broken = createRegistry({
      blocks: [twoLayoutMasthead, ...testBlocks.slice(1), checklistBlock],
      fonts: testFonts,
    });
    const definition = broken.get("test-checklist");
    if (!definition) throw new Error("no block");
    const throwing: BlockRegistry = {
      ...broken,
      get: (type) =>
        type === "test-checklist"
          ? {
              ...definition,
              defaults: () => {
                throw new Error("boom");
              },
            }
          : broken.get(type),
    };
    expect(
      applyOp(
        bakeryWithChecklist(["A"]),
        { type: "setLayout", sectionId: "sec_check", layout: "boxed" },
        throwing,
        "owner",
      ),
    ).toMatchObject({ ok: false, error: { code: "fault" } });
  });

  it("gives a fault, never an exception, when a block's rule throws while the changed section is checked", () => {
    // A rule that throws only for some content, so the registry's own check of the starting content passes.
    const throwsOn = (steps: readonly string[]) => {
      if (steps.includes("boom")) throw new Error("boom");
      return true;
    };
    const touchy: BlockDefinition = {
      ...checklistBlock,
      layouts: checklistBlock.layouts.map((layout) =>
        layout.id === "list"
          ? {
              ...layout,
              schema: (layout.schema as z.ZodObject<{ steps: typeof steps }>).refine(
                (value) => throwsOn(value.steps),
                { message: "This list can't be shown. Change it and try again." },
              ),
            }
          : layout,
      ),
    };
    const registry = createRegistry({
      blocks: [twoLayoutMasthead, ...testBlocks.slice(1), touchy],
      fonts: testFonts,
    });
    const site = bakeryWithChecklist(["A", "boom"]);
    for (const [op, path] of [
      [{ type: "setProp", sectionId: "sec_check", path: ["steps", 0], value: "B" }, ["path"]],
      [{ type: "insertItem", sectionId: "sec_check", path: ["steps"], index: 0 }, ["path"]],
      [{ type: "moveItem", sectionId: "sec_check", path: ["steps"], from: 0, to: 1 }, ["path"]],
      [{ type: "removeItem", sectionId: "sec_check", path: ["steps"], index: 0 }, ["path"]],
      [
        { type: "setLayout", sectionId: "sec_check", layout: "list", props: { steps: ["boom"] } },
        ["layout"],
      ],
    ] as const) {
      const at = op.type === "setLayout" ? bakeryWithChecklist(["A"]) : site;
      expect(applyOp(at, op, registry, "owner")).toMatchObject({
        ok: false,
        error: {
          code: "fault",
          message:
            "This change couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.",
          path,
        },
      });
    }
  });
});

// ---------------------------------------------------------------------------
// Across the five
// ---------------------------------------------------------------------------

describe("the operations inside a section", () => {
  const ops: [string, Op][] = [
    [
      "setProp",
      {
        type: "setProp",
        sectionId: "sec_menubread",
        path: ["items", 0, "title"],
        value: "Rye",
      } as Op,
    ],
    [
      "insertItem",
      { type: "insertItem", sectionId: "sec_menubread", path: ["items"], index: 0 } as Op,
    ],
    [
      "removeItem",
      { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 0 } as Op,
    ],
    [
      "moveItem",
      { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: 0, to: 1 } as Op,
    ],
    ["setLayout", { type: "setLayout", sectionId: "sec_menubread", layout: "split" } as Op],
  ];

  it.each(ops)(
    "%s never changes the site or the operation given, and touches only its own section's content",
    (_, op) => {
      const site = freezeDeep(makeBakerySite());
      const given = freezeDeep(jsonCopy(op));
      const result = applyOp(site, given, testRegistry, "owner");
      if (!result.ok) throw new Error(result.error.message);
      expect(site).toStrictEqual(makeBakerySite());
      expect(given).toStrictEqual(op);
      // Every other page and section is shared, untouched.
      for (const [index, page] of site.pages.entries()) {
        if (index !== 1) expect(result.value.site.pages[index]).toBe(page);
      }
      expect(result.value.site.shared).toBe(site.shared);
    },
  );

  it.each(ops)(
    "%s's inverse, applied to the result, gives back the site; and the inverse of that gives the result",
    (_, op) => {
      const first = applyOp(bakerySite, op, testRegistry, "owner");
      if (!first.ok) throw new Error(first.error.message);
      let site = first.value.site;
      const redo: unknown[] = [];
      for (const inverse of first.value.inverse) {
        const undone = applyOp(site, inverse, testRegistry, "owner");
        if (!undone.ok) throw new Error(undone.error.message);
        redo.unshift(...undone.value.inverse);
        site = undone.value.site;
      }
      expect(site).toStrictEqual(makeBakerySite());
      const again = applyAll(site, redo, testRegistry);
      if (!again.ok) throw new Error(again.error.message);
      expect(again.value).toStrictEqual(first.value.site);
    },
  );
});
