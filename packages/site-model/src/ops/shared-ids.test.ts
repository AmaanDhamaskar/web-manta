// A damaged site that uses a section id or a page id more than once: which copy
// each operation naming the id reaches (the first in the order the site lists
// them), and that the check's messages lead out. A problem in a later copy says
// it can't be changed yet and names the step that tells the copies apart, the
// id's own problem is listed first, and a person who follows the messages in the
// order the check lists them reaches a whole site.

import { describe, expect, it } from "vitest";

import { checkInvariants, maxInvariantProblems, type InvariantProblem } from "../invariants";
import { applyTransaction } from "../history/transaction";
import { inputOf, viaJson } from "../history/test-support";
import { makeBakerySite, makeMinimalSite, testRegistry } from "../fixtures";
import type { BlockRegistry } from "../registry";
import { validateSection } from "../registry";
import type { Page, Section, Site } from "../schema/site";
import { sameValue } from "../schema/same-value";
import { applyOp } from "./apply";
import { findSection } from "./locate";
import { freezeDeep, plainSentenceProblems } from "./test-support";
import { touches } from "./touches";
import { walkSite } from "../walk";

/** The site after `damage`, frozen, as a file might hold it. */
function damaged(site: Site, damage: (raw: Site) => void): Site {
  const raw = viaJson(site);
  damage(raw);
  return freezeDeep(raw);
}

const pageAt = (site: Site, index: number): Page => site.pages[index] as Page;
const sectionAt = (site: Site, page: number, index: number): Section =>
  pageAt(site, page).sections[index] as Section;
const propsOf = (section: Section) => section.props as Record<string, unknown>;

/** Applies `op` as the owner and returns the new site, or throws with the refusal. */
function applied(site: Site, op: unknown): Site {
  const result = applyOp(site, op, testRegistry, "owner");
  if (!result.ok) throw new Error(result.error.message);
  return result.value.site;
}

/** Checks `site`, and that every message is a sentence a first-time owner could act on. */
function check(site: Site, registry: BlockRegistry = testRegistry): InvariantProblem[] {
  const problems = checkInvariants(site, registry);
  for (const found of problems) {
    expect(plainSentenceProblems(found.message), found.message).toEqual([]);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Which copy an operation reaches
// ---------------------------------------------------------------------------

describe("an operation naming an id that a damaged site uses twice", () => {
  // The "Baked this morning" section on Home, and a copy of it under the same id on "About us".
  const sections = damaged(makeBakerySite(), (raw) => {
    const copy = { ...viaJson(sectionAt(raw, 0, 1)), props: { ...propsOf(sectionAt(raw, 0, 1)) } };
    copy.props = { ...propsOf(copy), heading: "The copy", items: [] };
    pageAt(raw, 3).sections.push(copy);
  });
  const first = (site: Site) => pageAt(site, 0).sections.find((s) => s.id === "sec_homebaked");
  const copy = (site: Site) => sectionAt(site, 3, 1);

  it.each([
    ["setProp", { type: "setProp", sectionId: "sec_homebaked", path: ["heading"], value: "Mine" }],
    ["insertItem", { type: "insertItem", sectionId: "sec_homebaked", path: ["items"], index: 0 }],
    ["removeItem", { type: "removeItem", sectionId: "sec_homebaked", path: ["items"], index: 0 }],
    ["moveItem", { type: "moveItem", sectionId: "sec_homebaked", path: ["items"], from: 0, to: 1 }],
    [
      "setLayout",
      {
        type: "setLayout",
        sectionId: "sec_homebaked",
        layout: "split",
        props: {
          heading: "Mine",
          body: "",
          picture: { alt: "" },
          style: { spacing: "normal", highlight: false },
          side: "left",
        },
      },
    ],
    ["setHidden", { type: "setHidden", sectionId: "sec_homebaked", hidden: true }],
  ])(
    "%s changes the first, in the order the site lists sections, and leaves the copy alone",
    (_name, op) => {
      const after = applied(sections, op);
      expect(first(after)).not.toStrictEqual(first(sections));
      expect(copy(after)).toBe(copy(sections));
    },
  );

  it("removeSection, moveSection and duplicateSection take, move and copy the first", () => {
    const removed = applied(sections, { type: "removeSection", sectionId: "sec_homebaked" });
    expect(pageAt(removed, 0).sections.map((s) => s.id)).toEqual(["sec_homehero", "sec_homexmas"]);
    expect(copy(removed)).toBe(copy(sections));
    const moved = applied(sections, {
      type: "moveSection",
      sectionId: "sec_homebaked",
      toPageId: "pg_menu",
      index: 0,
    });
    expect(sectionAt(moved, 1, 0)).toBe(first(sections));
    expect(copy(moved)).toBe(copy(sections));
    const duplicated = applied(sections, {
      type: "duplicateSection",
      sectionId: "sec_homebaked",
      newSectionId: "sec_twin",
      newFactIds: [],
    });
    expect(sectionAt(duplicated, 0, 2)).toMatchObject({
      id: "sec_twin",
      props: first(sections)?.props,
    });
  });

  it("a detail to check about the id is about the first: flagged against it, and placed with it", () => {
    // The first has two items, the copy none: an item only the first has can be flagged.
    const fact = {
      id: "fact_item",
      sectionId: "sec_homebaked",
      path: ["items", 1],
      reason: "Guessed.",
    };
    const op = { type: "flagUnconfirmed", fact };
    expect(applyOp(sections, op, testRegistry, "owner").ok).toBe(true);
    expect(touches(op, sections)).toEqual({
      ok: true,
      value: [{ kind: "fact", factId: "fact_item", sectionId: "sec_homebaked", place: "pg_home" }],
    });
  });

  it("names the header or footer when a page section uses its id: the shared section is reached", () => {
    for (const slot of ["header", "footer"] as const) {
      const id = slot === "header" ? "sec_header" : "sec_footer";
      const site = damaged(makeBakerySite(), (raw) => {
        sectionAt(raw, 3, 0).id = id as Section["id"];
      });
      const hidden = applied(site, { type: "setHidden", sectionId: id, hidden: true });
      expect(hidden.shared[slot].hidden).toBe(true);
      expect(sectionAt(hidden, 3, 0)).toBe(sectionAt(site, 3, 0));
      for (const op of [
        { type: "removeSection", sectionId: id },
        { type: "moveSection", sectionId: id, toPageId: "pg_menu", index: 0 },
        { type: "duplicateSection", sectionId: id, newSectionId: "sec_twin", newFactIds: [] },
      ]) {
        expect(applyOp(site, op, testRegistry, "owner")).toMatchObject({
          ok: false,
          error: { code: "shared-section" },
        });
      }
    }
    const header = damaged(makeBakerySite(), (raw) => {
      sectionAt(raw, 3, 0).id = "sec_header" as Section["id"];
    });
    const renamed = applied(header, {
      type: "setProp",
      sectionId: "sec_header",
      path: ["siteTitle"],
      value: "Renamed",
    });
    expect(propsOf(renamed.shared.header).siteTitle).toBe("Renamed");
    expect(sectionAt(renamed, 3, 0)).toBe(sectionAt(header, 3, 0));
  });

  // "About us", and a copy of it under the same id at the end of the menu.
  const pages = damaged(makeBakerySite(), (raw) => {
    raw.pages.push({
      ...viaJson(pageAt(raw, 3)),
      slug: "about-again",
      title: "About us again",
      sections: [],
    });
  });

  it.each([
    ["updatePage", { type: "updatePage", pageId: "pg_about", patch: { title: "Ours" } }, 3],
    ["movePage", { type: "movePage", pageId: "pg_about", index: 0 }, 0],
    [
      "addSection",
      {
        type: "addSection",
        pageId: "pg_about",
        index: 0,
        section: { ...viaJson(sectionAt(makeBakerySite(), 3, 0)), id: "sec_added" },
      },
      3,
    ],
    [
      "moveSection",
      { type: "moveSection", sectionId: "sec_menubread", toPageId: "pg_about", index: 0 },
      3,
    ],
  ])(
    "%s on a page id used twice changes the first page in the menu and leaves the copy alone",
    (_name, op, at) => {
      const after = applied(pages, op);
      const index = after.pages.findIndex((page) => page.id === "pg_about");
      expect(index).toBe(at);
      // Moved, the first is the same page; changed, it is another.
      if (index === 3) expect(after.pages[index]).not.toStrictEqual(pageAt(pages, 3));
      else expect(after.pages[index]).toBe(pageAt(pages, 3));
      expect(after.pages.at(-1)).toBe(pages.pages.at(-1));
    },
  );

  it("removePage on a page id used twice removes the first page in the menu", () => {
    const after = applied(pages, { type: "removePage", pageId: "pg_about" });
    expect(after.pages.map((page) => page.title)).toEqual([
      "Home",
      "Menu",
      "Cake orders",
      "Find us",
      "About us again",
    ]);
  });
});

// ---------------------------------------------------------------------------
// The messages lead out
// ---------------------------------------------------------------------------

/** A new section for a shared slot, from its block's starting content. */
const freshShared = (slot: "header" | "footer", id: string): Section =>
  (slot === "header"
    ? { id, block: "test-masthead", layout: "bar", props: { siteTitle: "Your business", menu: [] } }
    : { id, block: "test-baseboard", layout: "plain", props: { note: "" } }) as Section;

/** The section's content in `layout`, keeping what fits there (the rest from the block's starting content). */
function carried(section: Section, layout: string, registry: BlockRegistry): unknown {
  const definition = registry.get(section.block);
  let props = viaJson(definition?.defaults(layout)) as Record<string, unknown>;
  for (const [key, value] of Object.entries(propsOf(section))) {
    const tried = { ...props, [key]: viaJson(value) };
    if (validateSection({ ...section, layout, props: tried }, registry).ok) props = tried;
  }
  return props;
}

/** Whether `place` is in the first section with its id (the one an operation naming the id reaches). */
function reachable(site: Site, path: readonly (string | number)[], id: string): boolean {
  const found = findSection(site, id);
  if (found === undefined) return false;
  if (found.shared !== undefined) return path[0] === "shared" && path[1] === found.shared;
  return path[0] === "pages" && path[1] === found.pageIndex && path[3] === found.index;
}

/**
 * The change a person makes who does what `problem`'s message says, read from its
 * words: each candidate is a list of operations. Only the steps these tests meet
 * are known; anything else fails the test.
 */
function changesFor(
  site: Site,
  problem: InvariantProblem,
  registry: BlockRegistry,
  n: number,
): unknown[][] {
  const text = problem.message;
  const id = problem.node?.id ?? "";
  const replaced =
    /Replace (?:that one|the section at the (top|bottom) of every page) with a new one/u.exec(text);
  if (replaced !== null) {
    const slot =
      replaced[1] !== undefined
        ? replaced[1] === "top"
          ? "header"
          : "footer"
        : text.includes("apart from the section at the top")
          ? "header"
          : "footer";
    return [[{ type: "replaceShared", slot, section: freshShared(slot, `sec_fresh${n}`) }]];
  }
  if (problem.node?.kind === "fact") {
    // "Clear one of them", "Clear it", "Clear that one first": clearing by the id
    // reaches the first detail with it.
    return [[{ type: "confirmFact", factId: id }]];
  }
  // Before removing a page, the links that lead to a section on it are changed (the advice says so).
  const pageId =
    problem.code === "id-taken"
      ? id
      : (problem.places.find((at) => copies(site, at.node?.id ?? "") > 1)?.node?.id ?? id);
  if (
    /[Rr]emove (?:one of them|that one) and, at the same time, make [^.]* the home page/u.test(text)
  ) {
    return [
      [
        ...unlinkSectionsOf(site, pageId, registry),
        { type: "removePage", pageId },
        { type: "updatePage", pageId, patch: { slug: "" } },
      ],
    ];
  }
  if (
    /Remove one of them and add it again|Remove that one first/u.test(text) &&
    !/^[^.]*\. Choose/u.test(text)
  ) {
    return [
      id.startsWith("pg_") || pageId.startsWith("pg_")
        ? [...unlinkSectionsOf(site, pageId, registry), { type: "removePage", pageId }]
        : [{ type: "removeSection", sectionId: id }],
    ];
  }
  if (text.includes("Choose one of its layouts.")) {
    const found = findSection(site, id);
    const section = found?.section as Section;
    return (registry.get(section.block)?.layouts ?? []).map((layout) => [
      {
        type: "setLayout",
        sectionId: id,
        layout: layout.id,
        props: carried(section, layout.id, registry),
      },
    ]);
  }
  if (/remove the link|remove them|take the picture out/u.test(text)) {
    // The advice is for the links or pictures in a first copy: the first of them.
    const place = problem.places.find((at) => reachable(site, at.path, at.node?.id ?? ""));
    if (place === undefined) throw new Error(`nothing to change now: ${text}`);
    const sectionId = place.node?.id;
    const field = place.field ?? [];
    if (problem.code === "missing-picture") {
      return [[{ type: "setProp", sectionId, path: [...field, "assetId"], value: null }]];
    }
    const last = field[field.length - 1];
    return typeof last === "number"
      ? [[{ type: "removeItem", sectionId, path: field.slice(0, -1), index: last }]]
      : [[{ type: "setProp", sectionId, path: field, value: null }]];
  }
  throw new Error(`no step known for: ${text}`);
}

/** How many pages use `id`. */
const copies = (site: Site, id: string): number =>
  site.pages.filter((page) => page.id === id).length;

/** Operations taking away every link that leads to a section on the first page with `pageId`. */
function unlinkSectionsOf(site: Site, pageId: string, registry: BlockRegistry): unknown[] {
  const page = site.pages.find((candidate) => candidate.id === pageId);
  if (page === undefined) return [];
  const onIt = new Set<string>(page.sections.map((section) => section.id));
  const walked = walkSite(site, registry);
  if (!walked.ok) return [];
  const ops: unknown[] = [];
  for (const contents of walked.value) {
    if (!contents.found.ok) continue;
    for (const found of contents.found.value) {
      if (found.kind !== "link" || found.link.to.kind !== "section") continue;
      if (!onIt.has(found.link.to.sectionId)) continue;
      const last = found.path[found.path.length - 1];
      ops.push(
        typeof last === "number"
          ? {
              type: "removeItem",
              sectionId: contents.sectionId,
              path: found.path.slice(0, -1),
              index: last,
            }
          : { type: "setProp", sectionId: contents.sectionId, path: found.path, value: null },
      );
    }
  }
  return ops;
}

/**
 * Follows the messages in the order the check lists them: the first problem's
 * advice, as the owner, confirming it can't be undone when asked to. Every step
 * must be accepted and must take away the problem it followed (no change that
 * reaches another copy and leaves it). Returns the steps' codes.
 */
function followToWhole(start: Site, registry: BlockRegistry = testRegistry): string[] {
  let site = start;
  const steps: string[] = [];
  for (let n = 1; n <= 20; n += 1) {
    const problems = check(site, registry);
    if (problems.length === 0) return steps;
    const followed = problems[0] as InvariantProblem;
    let next: Site | undefined;
    const refusals: string[] = [];
    for (const ops of changesFor(site, followed, registry, n)) {
      const input = inputOf(n, "owner", ops);
      let result = applyTransaction(site, input, registry);
      if (!result.ok && result.error.code === "would-not-undo") {
        result = applyTransaction(site, { ...input, final: true }, registry);
      }
      if (result.ok) {
        next = result.value.site;
        break;
      }
      refusals.push(result.error.message);
    }
    if (next === undefined)
      throw new Error(`refused: ${followed.message} -> ${refusals.join(" | ")}`);
    expect(sameValue(next, site)).toBe(false);
    const after = checkInvariants(next, registry);
    expect(
      after.some((p) => p.code === followed.code && p.message === followed.message),
      followed.message,
    ).toBe(false);
    steps.push(followed.code);
    site = next;
  }
  throw new Error("did not reach a whole site in 20 steps");
}

describe("on a damaged site that uses an id twice, the messages lead out", () => {
  it("two sections: the id's problem first, the later copy's advice deferred to the step that tells them apart", () => {
    // A copy of the hero under its id on "Find us", in a layout the block doesn't
    // have; both link to a page the file no longer has.
    const site = damaged(makeBakerySite(), (raw) => {
      propsOf(sectionAt(raw, 0, 0)).action = {
        label: "Order a cake",
        to: { kind: "page", pageId: "pg_gone" },
      };
      const copy = viaJson(sectionAt(raw, 0, 0));
      copy.layout = "wide";
      pageAt(raw, 4).sections.push(copy);
    });
    const problems = check(site);
    expect(problems.map((p) => p.code)).toEqual(["id-taken", "unknown-layout", "broken-link"]);
    expect(problems[0]?.message).toBe(
      "The first “Test showcase” section on the page “Home” and the second “Test showcase” section on the page “Find us” are marked as the same thing inside the builder, so it can't tell them apart. Remove one of them and add it again.",
    );
    expect(problems[1]?.message).toBe(
      "The second “Test showcase” section on the page “Find us” has a problem, but it can't be changed yet: the builder can't tell it apart from the first “Test showcase” section on the page “Home”, and a change meant for it would reach that one instead. Remove that one first (you can add it again afterwards), then fix this one: “Test showcase” doesn't have that layout. Choose one of its layouts.",
    );
    // Codes, places and nodes are what they were: only the words changed.
    expect(problems[1]).toMatchObject({
      path: ["pages", 4, "sections", 1],
      node: { kind: "section", id: "sec_homehero" },
    });
    // Removing reaches the first, and its link goes with it; the copy, alone, is
    // then fixed like any section, and its link shows and is fixed in turn.
    expect(followToWhole(site)).toEqual(["id-taken", "unknown-layout", "broken-link"]);
  });

  it("two sections leading to the same missing page: the links in the first get the advice, the copy's says what comes first", () => {
    const site = damaged(makeBakerySite(), (raw) => {
      const copy = viaJson(sectionAt(raw, 0, 1));
      pageAt(raw, 4).sections.push(copy);
      raw.pages = raw.pages.filter((page) => page.id !== "pg_menu");
      raw.unconfirmed = [];
    });
    const problems = check(site);
    expect(problems.map((p) => p.code)).toEqual(["id-taken", "broken-link"]);
    expect(problems[1]?.message).toBe(
      "These links lead to a page that isn't in your site any more: the link “Menu” in the section at the top of every page and the link “See the menu” in the second “Test showcase” section on the page “Home”. Choose another page for each of them, or remove them. The link “See the menu” in the second “Test showcase” section on the page “Find us” leads there too, but it can't be changed yet: the builder can't tell that section apart from the second “Test showcase” section on the page “Home”, and a change meant for it would reach that one instead. Remove that one first (you can add it again afterwards), then choose another page for it, or remove the link.",
    );
    expect(problems[1]?.places).toHaveLength(3);
    expect(followToWhole(site)).toEqual(["id-taken", "broken-link", "broken-link"]);
  });

  it("a missing picture shown only by a later copy: what is wrong, and the step first", () => {
    const site = damaged(makeBakerySite(), (raw) => {
      const copy = viaJson(sectionAt(raw, 0, 1));
      propsOf(copy).picture = { assetId: "ast_gone", alt: "Gone" };
      pageAt(raw, 4).sections.push(copy);
    });
    const problems = check(site);
    expect(problems.map((p) => p.code)).toEqual(["id-taken", "missing-picture"]);
    expect(problems[1]?.message).toBe(
      "“Picture” in the second “Test showcase” section on the page “Find us” shows a picture that isn't in your site any more, but it can't be changed yet: the builder can't tell that section apart from the second “Test showcase” section on the page “Home”, and a change meant for it would reach that one instead. Remove that one first (you can add it again afterwards), then choose another picture for it, or take the picture out.",
    );
    expect(followToWhole(site)).toEqual(["id-taken", "missing-picture"]);
  });

  it.each([
    ["header", "sec_header", "top"],
    ["footer", "sec_footer", "bottom"],
  ] as const)("a page section using the %s's id: replace the shared one", (_slot, id, where) => {
    // The "About us" section, under the shared section's id, in a layout the block doesn't have.
    const site = damaged(makeBakerySite(), (raw) => {
      const section = sectionAt(raw, 3, 0);
      section.id = id as Section["id"];
      section.layout = "wide";
    });
    const problems = check(site);
    expect(problems.map((p) => p.code)).toEqual(["id-taken", "unknown-layout"]);
    expect(problems[0]?.message).toBe(
      `The section at the ${where} of every page and the “Test showcase” section on the page “About us” are marked as the same thing inside the builder, so it can't tell them apart. Replace the section at the ${where} of every page with a new one.`,
    );
    expect(problems[1]?.message).toBe(
      `The “Test showcase” section on the page “About us” has a problem, but it can't be changed yet: the builder can't tell it apart from the section at the ${where} of every page, and a change meant for it would reach that one instead. Replace that one with a new one first, then fix this one: “Test showcase” doesn't have that layout. Choose one of its layouts.`,
    );
    expect(followToWhole(site)).toEqual(["id-taken", "unknown-layout"]);
    // Doing first the step the later copy's problem names leads out the same way.
    const stepFirst = applyTransaction(
      site,
      {
        ...inputOf(
          1,
          "owner",
          changesFor(site, problems[1] as InvariantProblem, testRegistry, 1)[0] ?? [],
        ),
        final: true,
      },
      testRegistry,
    );
    expect(stepFirst.ok && check(stepFirst.value.site).map((p) => p.code)).toEqual([
      "unknown-layout",
    ]);
  });

  it("two pages, the first the only home page and the other its twin: removing it makes the other the home page at the same time", () => {
    const site = damaged(makeMinimalSite(), (raw) => {
      raw.pages.push({
        ...viaJson(pageAt(raw, 0)),
        slug: "again",
        title: "Home again",
        sections: [],
      });
    });
    const problems = check(site);
    expect(problems.map((p) => p.code)).toEqual(["id-taken"]);
    expect(problems[0]?.message).toBe(
      "The page “Home” and the page “Home again” are marked as the same thing inside the builder, so it can't tell them apart. Remove one of them and, at the same time, make the other one the home page. Before removing a page, change any link that leads to a section on it.",
    );
    // What the old advice led to: removing the first leaves no home page, and
    // making "the other" the home page on its own reaches the first again.
    expect(
      applyTransaction(
        site,
        { ...inputOf(1, "owner", [{ type: "removePage", pageId: "pg_only" }]), final: true },
        testRegistry,
      ),
    ).toMatchObject({ ok: false, error: { code: "adds-problems" } });
    expect(followToWhole(site)).toEqual(["id-taken"]);
  });

  it("a later page sharing an address: the first gets the advice, the later one says what comes first", () => {
    // "About us" (address about), and a copy of the home page under its id with the same address.
    const site = damaged(makeBakerySite(), (raw) => {
      raw.pages.push({
        ...viaJson(pageAt(raw, 0)),
        slug: "about",
        title: "Home again",
        sections: [],
      });
    });
    const problems = check(site);
    expect(problems.map((p) => p.code)).toEqual(["id-taken", "slug-taken"]);
    expect(problems[0]?.message).toBe(
      "The page “Home” and the page “Home again” are marked as the same thing inside the builder, so it can't tell them apart. Remove one of them and, at the same time, make another page the home page. Before removing a page, change any link that leads to a section on it.",
    );
    expect(problems[1]?.message).toBe(
      "The pages “About us” and “Home again” have the same address. Give the page “About us” an address of its own. The page “Home again”, further down the menu, can't be changed yet: the builder can't tell it apart from the page “Home”, and a change meant for it would reach that one instead. Remove that one and, at the same time, make another page the home page. Before removing a page, change any link that leads to a section on it.",
    );
    expect(problems[1]?.places.map((at) => at.node)).toEqual([
      { kind: "page", id: "pg_about" },
      { kind: "page", id: "pg_home" },
    ]);
    expect(followToWhole(site)).toEqual(["id-taken"]);
  });

  it("lists the id's problem first, after the cut at a hundred too", () => {
    // 120 sections that don't fit, and two sections using one id among the last.
    const site = damaged(makeBakerySite(), (raw) => {
      for (let p = 0; p < 3; p += 1) {
        raw.pages.push({
          id: `pg_more${p}` as Page["id"],
          slug: `more-${p}`,
          title: `More ${p}`,
          description: "",
          sections: Array.from({ length: 40 }, (_, at) => ({
            ...viaJson(sectionAt(raw, 0, 1)),
            id: `sec_m${p}x${at}`,
            block: "test-gone",
          })) as Section[],
        });
      }
      pageAt(raw, 7).sections[39] = { ...viaJson(sectionAt(raw, 0, 1)) };
    });
    const problems = check(site);
    expect(problems).toHaveLength(maxInvariantProblems);
    expect(problems[0]?.code).toBe("id-taken");
    expect(problems.filter((p) => p.code === "id-taken")).toHaveLength(1);
    expect(problems.at(-1)?.code).toBe("more-problems");
  });
});

describe("with three or more copies, and details to check, the messages stay true", () => {
  /** The minimal site with its page copied under the same id, with these titles and addresses. */
  const pagesOf = (more: readonly [string, string][]) =>
    damaged(makeMinimalSite(), (raw) => {
      for (const [title, slug] of more) {
        raw.pages.push({ ...viaJson(pageAt(raw, 0)), title, slug, sections: [] });
      }
    });
  /** Does one step of the page steps: removes the first copy and makes the page the same id then reaches the home page. */
  const removeAndMakeHome = (site: Site, n: number): Site => {
    const result = applyTransaction(
      site,
      {
        ...inputOf(n, "owner", [
          { type: "removePage", pageId: "pg_only" },
          { type: "updatePage", pageId: "pg_only", patch: { slug: "" } },
        ]),
        final: true,
      },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    return result.value.site;
  };
  const link = " Before removing a page, change any link that leads to a section on it.";

  it("three pages with one id: each later copy is told steps that are true, and doing them makes it the home page", () => {
    const site = pagesOf([
      ["Two", "x"],
      ["Three", "x"],
    ]);
    const problems = check(site);
    expect(problems.map((p) => p.code)).toEqual(["id-taken", "slug-taken"]);
    // With three, the page made the home page is named: once the first is gone, the id reaches the second.
    expect(problems[0]?.message).toBe(
      "The page “Home”, the page “Two” and the page “Three” are marked as the same thing inside the builder, so it can't tell them apart. Remove one of them and, at the same time, make the page “Two”, the second of them in the menu, the home page." +
        link,
    );
    expect(problems[1]?.message).toBe(
      "The pages “Two” and “Three” have the same address. The page “Two”, further down the menu, can't be changed yet: the builder can't tell it apart from the page “Home”, and a change meant for it would reach that one instead. Remove that one and, at the same time, make this one the home page." +
        link +
        " The page “Three”, further down the menu, can't be changed yet: the builder can't tell it apart from the 2 pages before it that are marked as the same thing, the page “Home” and the page “Two”, and a change meant for it would reach the first of them instead. Tell them apart first, one at a time: remove the page “Home” and, at the same time, make the page “Two” the home page, then remove the page “Two” and, at the same time, make this one the home page (you can add the pages you remove again afterwards)." +
        link,
    );
    // Doing exactly what "Three" is told: "Two" becomes the home page, then "Three".
    const first = removeAndMakeHome(site, 1);
    expect(first.pages.map((page) => [page.title, page.slug])).toEqual([
      ["Two", ""],
      ["Three", "x"],
    ]);
    const second = removeAndMakeHome(first, 2);
    expect(second.pages.map((page) => [page.title, page.slug])).toEqual([["Three", ""]]);
    expect(check(second)).toEqual([]);
    expect(followToWhole(site)).toEqual(["id-taken", "id-taken"]);
  });

  it("four pages with one id: the steps name each page made the home page, for any number of copies", () => {
    const site = pagesOf([
      ["Two", "x"],
      ["Three", "y"],
      ["Four", "x"],
    ]);
    const address = check(site).find((p) => p.code === "slug-taken");
    expect(address?.message).toContain(
      "The page “Four”, further down the menu, can't be changed yet: the builder can't tell it apart from the 3 pages before it that are marked as the same thing, the page “Home”, the page “Two” and the page “Three”, and a change meant for it would reach the first of them instead. Tell them apart first, one at a time: remove the page “Home” and, at the same time, make the page “Two” the home page, then remove the page “Two” and, at the same time, make the page “Three” the home page, then remove the page “Three” and, at the same time, make this one the home page (you can add the pages you remove again afterwards).",
    );
    let at = site;
    for (const [n, home] of [
      [1, "Two"],
      [2, "Three"],
      [3, "Four"],
    ] as const) {
      at = removeAndMakeHome(at, n);
      expect(at.pages[0]).toMatchObject({ title: home, slug: "" });
    }
    expect(check(at)).toEqual([]);
  });

  it("three sections with one id: the third is told to take away both before it, one at a time", () => {
    // Copies of the hero on "Menu" and on "Find us"; the last in a layout the block doesn't have.
    const site = damaged(makeBakerySite(), (raw) => {
      pageAt(raw, 1).sections.push(viaJson(sectionAt(raw, 0, 0)));
      const last = viaJson(sectionAt(raw, 0, 0));
      last.layout = "wide";
      pageAt(raw, 4).sections.push(last);
    });
    const problems = check(site);
    expect(problems.map((p) => p.code)).toEqual(["id-taken", "unknown-layout"]);
    expect(problems[1]?.message).toBe(
      "The second “Test showcase” section on the page “Find us” has a problem, but it can't be changed yet: the builder can't tell it apart from the 2 sections before it that are marked as the same thing, the first “Test showcase” section on the page “Home” and the second “Test showcase” section on the page “Menu”, and a change meant for it would reach the first of them instead. Tell them apart first, one at a time: remove the first “Test showcase” section on the page “Home”, then remove the second “Test showcase” section on the page “Menu” (you can add the ones you remove again afterwards), then fix this one: “Test showcase” doesn't have that layout. Choose one of its layouts.",
    );
    expect(followToWhole(site)).toEqual(["id-taken", "id-taken", "unknown-layout"]);
  });

  it("the header and two page sections with one id: replace the header, then remove the next", () => {
    const site = damaged(makeBakerySite(), (raw) => {
      sectionAt(raw, 3, 0).id = "sec_header" as Section["id"];
      sectionAt(raw, 4, 0).id = "sec_header" as Section["id"];
      sectionAt(raw, 4, 0).layout = "wide";
    });
    const problems = check(site);
    expect(problems[1]?.message).toBe(
      "The “Test showcase” section on the page “Find us” has a problem, but it can't be changed yet: the builder can't tell it apart from the 2 sections before it that are marked as the same thing, the section at the top of every page and the “Test showcase” section on the page “About us”, and a change meant for it would reach the first of them instead. Tell them apart first, one at a time: replace the section at the top of every page with a new one, then remove the “Test showcase” section on the page “About us” (you can add the ones you remove again afterwards), then fix this one: “Test showcase” doesn't have that layout. Choose one of its layouts.",
    );
    expect(followToWhole(site)).toEqual(["id-taken", "id-taken", "unknown-layout"]);
  });

  it("a page whose sections a link leads to: the advice says to change the link first, and doing so leads out", () => {
    // "Cake orders" copied under its own id; the bread section links to the order section on the first.
    const site = damaged(makeBakerySite(), (raw) => {
      raw.pages.push({
        ...viaJson(pageAt(raw, 2)),
        slug: "cakes-again",
        sections: [{ ...viaJson(sectionAt(raw, 2, 0)), id: "sec_cakesagain" as Section["id"] }],
      });
    });
    const problems = check(site);
    expect(problems.map((p) => p.code)).toEqual(["id-taken"]);
    expect(problems[0]?.message).toBe(
      "The page “Cake orders” and the page “Cake orders” are marked as the same thing inside the builder, so it can't tell them apart. Remove one of them and add it again." +
        link,
    );
    // Removing it alone leaves the link leading nowhere.
    expect(
      applyTransaction(
        site,
        { ...inputOf(1, "owner", [{ type: "removePage", pageId: "pg_cakes" }]), final: true },
        testRegistry,
      ),
    ).toMatchObject({ ok: false, error: { code: "adds-problems" } });
    expect(followToWhole(site)).toEqual(["id-taken"]);
  });

  it("names five later pages in one problem, then says how many more", () => {
    // The home page, and six copies of "Menu" sharing one address.
    const site = damaged(makeBakerySite(), (raw) => {
      for (let n = 0; n < 6; n += 1) {
        raw.pages.push({
          ...viaJson(pageAt(raw, 1)),
          slug: "again",
          title: `Menu ${n}`,
          sections: [],
        });
      }
    });
    const address = check(site).find((p) => p.code === "slug-taken");
    expect(address?.message.match(/further down the menu/gu)).toHaveLength(5);
    expect(address?.message.endsWith("The same goes for 1 more of them.")).toBe(true);
  });

  it("gives each page that can be changed its advice, and a later copy its step", () => {
    // "About us" and "Find us" share the address "x" with a copy of the home page.
    const site = damaged(makeBakerySite(), (raw) => {
      pageAt(raw, 3).slug = "x";
      pageAt(raw, 4).slug = "x";
      raw.pages.push({ ...viaJson(pageAt(raw, 0)), slug: "x", title: "Home again", sections: [] });
    });
    const address = check(site).find((p) => p.code === "slug-taken");
    expect(address?.message).toMatch(
      /^The pages “About us”, “Find us” and “Home again” have the same address\. Give each of the page “About us” and the page “Find us” an address of its own\. The page “Home again”, further down the menu, can't be changed yet: /u,
    );
  });

  it("names the pages that can be given an address when a later copy is also a home page", () => {
    // A copy of "Menu", under its id, with no address: two home pages, the second a later copy.
    const site = damaged(makeBakerySite(), (raw) => {
      raw.pages.push({ ...viaJson(pageAt(raw, 1)), slug: "", title: "Menu again", sections: [] });
    });
    const homes = check(site).find((p) => p.code === "several-home-pages");
    expect(homes?.message).toBe(
      "The pages “Home” and “Menu again” are both set as the home page, because neither has an address. Give the page “Home” an address. The page “Menu again”, further down the menu, can't be changed yet: the builder can't tell it apart from the page “Menu”, and a change meant for it would reach that one instead. Remove that one first (you can add it again afterwards)." +
        link,
    );
  });

  it("removing the first of two home pages under one id keeps a home page: no other page need be made one", () => {
    const site = damaged(makeBakerySite(), (raw) => {
      raw.pages.push({ ...viaJson(pageAt(raw, 0)), title: "Home again", sections: [] });
    });
    const twice = check(site).find((p) => p.code === "id-taken");
    expect(twice?.message).toBe(
      "The page “Home” and the page “Home again” are marked as the same thing inside the builder, so it can't tell them apart. Remove one of them and add it again." +
        link,
    );
  });

  it("two details to check with one id: clear one; the later one says the one before it is cleared first", () => {
    const site = damaged(makeBakerySite(), (raw) => {
      raw.unconfirmed.push({
        id: "fact_loafprice",
        sectionId: "sec_gone",
        path: ["heading"],
        reason: "The AI guessed the heading.",
      } as Site["unconfirmed"][number]);
    });
    const problems = check(site);
    expect(problems.map((p) => p.code)).toEqual(["id-taken", "fact-section-missing"]);
    expect(problems[0]?.message).toBe(
      "The detail to check “The brief didn't give prices, so the AI suggested a usual…” and the detail to check “The AI guessed the heading” are marked as the same thing inside the builder, so it can't tell them apart. Clear one of them from your details to check.",
    );
    expect(problems[1]?.message).toBe(
      "The detail to check “The AI guessed the heading” is about a section that isn't in your site any more, but it can't be cleared yet: the builder can't tell it apart from the detail to check “The brief didn't give prices, so the AI suggested a usual…”, and clearing it would clear that one instead. Clear that one first, then clear this one.",
    );
    expect(followToWhole(site)).toEqual(["id-taken", "fact-section-missing"]);
    // A third, about a whole section: both before it, one at a time.
    const three = damaged(site, (raw) => {
      raw.unconfirmed.push({
        id: "fact_loafprice",
        sectionId: "sec_menubread",
        path: [] as (string | number)[],
        reason: "The AI wrote all of it.",
      } as Site["unconfirmed"][number]);
    });
    expect(check(three).find((p) => p.code === "fact-whole-section")?.message).toBe(
      "The detail to check “The AI wrote all of it” is about the whole of the “Test showcase” section on the page “Menu”, not one thing in it, but it can't be cleared yet: the builder can't tell it apart from the 2 details to check before it that are marked as the same thing, the detail to check “The brief didn't give prices, so the AI suggested a usual…” and the detail to check “The AI guessed the heading”, and clearing it would clear the first of them instead. Tell them apart first, one at a time: clear the detail to check “The brief didn't give prices, so the AI suggested a usual…”, then clear the detail to check “The AI guessed the heading”, then clear this one, and mark the one thing to check instead.",
    );
  });

  it("when other pages exist, a page that isn't one of the copies is made the home page, so the later steps are plain removals", () => {
    // Two copies of the home page, both with the address "x", after the bakery's pages.
    const site = damaged(makeBakerySite(), (raw) => {
      for (const title of ["Home two", "Home three"]) {
        raw.pages.push({ ...viaJson(pageAt(raw, 0)), slug: "x", title, sections: [] });
      }
    });
    const address = check(site).find((p) => p.code === "slug-taken");
    expect(address?.message).toContain(
      "The page “Home three”, further down the menu, can't be changed yet: the builder can't tell it apart from the 2 pages before it that are marked as the same thing, the page “Home” and the page “Home two”, and a change meant for it would reach the first of them instead. Tell them apart first, one at a time: remove the page “Home” and, at the same time, make a page that isn't one of these the home page, then remove the page “Home two” (you can add the pages you remove again afterwards).",
    );
  });

  it("names five of the sections before it, then says the rest go the same way", () => {
    // Seven copies of "Baked this morning": the last in a layout the block doesn't have.
    const site = damaged(makeBakerySite(), (raw) => {
      for (let n = 0; n < 6; n += 1) {
        const copy = viaJson(sectionAt(raw, 0, 1));
        if (n === 5) copy.layout = "wide";
        // The last goes last of all, on "Find us".
        pageAt(raw, n === 5 ? 4 : 1 + (n % 4)).sections.push(copy);
      }
    });
    const message = check(site).find((p) => p.code === "unknown-layout")?.message ?? "";
    expect(message).toContain(
      "apart from the 6 sections before it that are marked as the same thing",
    );
    expect(message).toContain(
      "and 1 more, and a change meant for it would reach the first of them instead.",
    );
    expect(message.match(/, then remove /gu)).toHaveLength(4);
    expect(message).toContain(
      ", then the rest the same way (you can add the ones you remove again afterwards), then fix this one:",
    );
  });

  it("a copy that was not the only home page is removed plainly; the home page is asked for only when it would go", () => {
    // Two home pages under one id, and a third copy sharing the menu page's address.
    const site = damaged(makeBakerySite(), (raw) => {
      raw.pages.push({ ...viaJson(pageAt(raw, 0)), slug: "", title: "Home two", sections: [] });
      raw.pages.push({
        ...viaJson(pageAt(raw, 0)),
        slug: "menu",
        title: "Home three",
        sections: [],
      });
    });
    const address = check(site).find((p) => p.code === "slug-taken");
    expect(address?.message).toContain(
      "Tell them apart first, one at a time: remove the page “Home”, then remove the page “Home two” and, at the same time, make a page that isn't one of these the home page (you can add the pages you remove again afterwards).",
    );
  });
});

describe("a footer that shares the header's id, and a third copy among pages", () => {
  /** The bakery with the footer under the header's id, changed by `damage`. */
  const footerAsHeader = (damage: (footer: Section) => void) =>
    damaged(makeBakerySite(), (raw) => {
      raw.shared.footer.id = raw.shared.header.id;
      damage(raw.shared.footer);
    });
  const replaceFooter = (site: Site) =>
    applyTransaction(
      site,
      {
        ...inputOf(1, "owner", [
          { type: "replaceShared", slot: "footer", section: freshShared("footer", "sec_newfoot") },
        ]),
        final: true,
      },
      testRegistry,
    );

  it.each([
    [
      "its block is gone",
      (footer: Section) => {
        footer.block = "test-gone";
      },
      "unknown-block",
      "This kind of section isn't available. Choose another kind of section.",
    ],
    [
      "its block is not made for that place",
      (footer: Section) => {
        footer.block = "test-masthead";
        footer.layout = "bar";
        footer.props = { siteTitle: "Kirkstall Crumb", menu: [] };
      },
      "wrong-placement",
      undefined,
    ],
  ] as const)(
    "when %s, its own fix (replacing it) is offered now, and the id's advice replaces it too",
    (_what, damage, code, words) => {
      const site = footerAsHeader(damage);
      const problems = check(site);
      expect(problems.map((p) => p.code)).toEqual(["id-taken", code]);
      // Exactly one of the two does not fit: the id's advice replaces that one.
      expect(problems[0]?.message).toBe(
        "The section at the top of every page and the section at the bottom of every page are marked as the same thing inside the builder, so it can't tell them apart. Replace the section at the bottom of every page with a new one.",
      );
      const footer = problems[1]?.message ?? "";
      expect(footer).toMatch(/^The section at the bottom of every page has a problem\. /u);
      expect(footer).not.toContain("can't be changed yet");
      if (words !== undefined) expect(footer).toContain(words);
      expect(
        footer.endsWith(
          " Replacing it with a new one also tells it apart from the section at the top of every page.",
        ),
      ).toBe(true);
      // Doing what the footer's message says, straight away, leads to a whole site in one step.
      const replaced = replaceFooter(site);
      expect(replaced.ok && check(replaced.value.site)).toEqual([]);
      expect(followToWhole(site)).toEqual(["id-taken"]);
    },
  );

  it("when its layout is gone, an edit by its id would reach the header, so it can't be changed yet; replacing it is the id's advice", () => {
    const site = footerAsHeader((footer) => {
      footer.layout = "wide";
    });
    const problems = check(site);
    expect(problems.map((p) => p.code)).toEqual(["id-taken", "unknown-layout"]);
    expect(problems[0]?.message).toContain(
      "Replace the section at the bottom of every page with a new one.",
    );
    expect(problems[1]?.message).toBe(
      "The section at the bottom of every page has a problem, but it can't be changed yet: the builder can't tell it apart from the section at the top of every page, and a change meant for it would reach that one instead. Replace that one with a new one first, then fix this one: “Test baseboard” doesn't have that layout. Choose one of its layouts.",
    );
    expect(followToWhole(site)).toEqual(["id-taken"]);
  });

  it("when both fit, or both don't, the id's advice replaces the header, the first", () => {
    const both = footerAsHeader(() => {});
    expect(check(both)[0]?.message).toContain(
      "Replace the section at the top of every page with a new one.",
    );
    const neither = damaged(
      footerAsHeader((footer) => {
        footer.block = "test-gone";
      }),
      (raw) => {
        raw.shared.header.block = "test-gone";
      },
    );
    expect(check(neither)[0]?.message).toContain(
      "Replace the section at the top of every page with a new one.",
    );
  });

  it("three copies of a page, not every page: 'another page' would reach the second, so a page that isn't one of these is asked for", () => {
    // Two copies of the home page; the first copy shares the menu page's address.
    const site = damaged(makeBakerySite(), (raw) => {
      raw.pages.push({ ...viaJson(pageAt(raw, 0)), slug: "menu", title: "Home two", sections: [] });
      raw.pages.push({
        ...viaJson(pageAt(raw, 0)),
        slug: "three",
        title: "Home three",
        sections: [],
      });
    });
    const problems = check(site);
    expect(problems[0]?.message).toBe(
      "The page “Home”, the page “Home two” and the page “Home three” are marked as the same thing inside the builder, so it can't tell them apart. Remove one of them and, at the same time, make a page that isn't one of these the home page. Before removing a page, change any link that leads to a section on it.",
    );
    expect(problems.find((p) => p.code === "slug-taken")?.message).toContain(
      "The page “Home two”, further down the menu, can't be changed yet: the builder can't tell it apart from the page “Home”, and a change meant for it would reach that one instead. Remove that one and, at the same time, make a page that isn't one of these the home page.",
    );
  });

  it("a later detail about something no longer there: clear the one before it, then this one", () => {
    const site = damaged(makeBakerySite(), (raw) => {
      const fact = raw.unconfirmed[0] as Site["unconfirmed"][number];
      raw.unconfirmed.push({
        ...viaJson(fact),
        path: [...fact.path, "nothere"],
        reason: "Another guess.",
      });
    });
    expect(check(site).find((p) => p.code === "fact-path-missing")?.message).toBe(
      "The detail to check “Another guess” is about something in the “Test showcase” section on the page “Menu” that isn't there any more, but it can't be cleared yet: the builder can't tell it apart from the detail to check “The brief didn't give prices, so the AI suggested a usual…”, and clearing it would clear that one instead. Clear that one first, then clear this one.",
    );
  });

  it("a missing picture shown by a first copy and a later one: the later one 'shows it too'", () => {
    const site = damaged(makeBakerySite(), (raw) => {
      propsOf(sectionAt(raw, 0, 1)).picture = { assetId: "ast_gone", alt: "Gone" };
      pageAt(raw, 4).sections.push(viaJson(sectionAt(raw, 0, 1)));
    });
    expect(check(site).find((p) => p.code === "missing-picture")?.message).toBe(
      "“Picture” in the second “Test showcase” section on the page “Home” shows a picture that isn't in your site any more. Choose another picture for it, or take the picture out. “Picture” in the second “Test showcase” section on the page “Find us” shows it too, but it can't be changed yet: the builder can't tell that section apart from the second “Test showcase” section on the page “Home”, and a change meant for it would reach that one instead. Remove that one first (you can add it again afterwards), then choose another picture for it, or take the picture out.",
    );
  });
});
