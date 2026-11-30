// The site invariants (docs/site-model.md, "Invariants"): whether a site is whole.
// A site from disk is read as untrusted; a site made by operations from one that
// was whole can be checked for only what a transaction could have broken.
//
// `applyOp` guarantees much of this for its own results (docs/site-model.md,
// "What `applyOp` refuses, and what it leaves to the invariants"); the full check
// checks all of it, because a site also arrives from disk.

import type { OpErrorNode } from "./ops/errors";
import { capitalised, pageName, slotName } from "./ops/locate";
import { validateSection, type BlockRegistry, type SectionError } from "./registry";
import { hasPath, type Path } from "./schema/path";
import { faultMessage, type Problem } from "./schema/problems";
import type { Page, Site } from "./schema/site";
import {
  readSitePrivately,
  sectionSlots,
  walkContentOf,
  type Found,
  type FoundLink,
  type FoundPicture,
  type SectionSlot,
} from "./walk";

export type InvariantCode =
  /** The value is not shaped like a site at all (`parseSite`'s problems, one each). */
  | "invalid-site"
  /** Two nodes have the same id. */
  | "id-taken"
  /** Two pages have the same address. */
  | "slug-taken"
  /** No page has the empty address. */
  | "no-home-page"
  /** More than one page has the empty address. */
  | "several-home-pages"
  /** The look names a font the registry does not offer. */
  | "unknown-font"
  /** A section that does not fit its block, layout or place: `validateSection`'s codes. */
  | "invalid-section"
  | "unknown-block"
  | "unknown-layout"
  | "wrong-placement"
  | "invalid-props"
  /** Links to a page or a section that is not in the site. */
  | "broken-link"
  /** Links to the shared header or footer, which no link may lead to. */
  | "link-to-shared"
  /** Pictures whose file is not among the site's pictures. */
  | "missing-picture"
  /** A detail to check about a section the site does not have. */
  | "fact-section-missing"
  /** A detail to check about a part of a section that is not there. */
  | "fact-path-missing"
  /** A detail to check about the whole of a section's content. */
  | "fact-whole-section"
  /** Two or more details to check about the same place. */
  | "fact-repeated"
  /** More problems were found than are listed: the last entry of a long list. */
  | "more-problems"
  /** Something threw while checking: a fault in the builder, not the owner's doing. */
  | "fault";

/** One place a problem is: where in the site, the node it is in, and the field inside a section's content. */
export interface InvariantPlace {
  /** From the root of the site: `["pages", 1, "sections", 0, "props", "action"]`, `["unconfirmed", 3, "path"]`. */
  path: Path;
  /** The page, section, picture or detail to check it is in, for the editor and the AI's repair loop; never shown. */
  node?: OpErrorNode;
  /** For a place inside a section's content: the path inside its properties. */
  field?: Path;
}

/**
 * A broken invariant: a stable code to switch on, a message for the owner (what
 * is wrong, where, and what to do), and where it is. `path`, `node` and `field`
 * are the first place; `places` lists every place, the first included (both
 * pages of a shared address, every link to a page that is gone).
 */
export interface InvariantProblem extends InvariantPlace {
  code: InvariantCode;
  message: string;
  places: InvariantPlace[];
  /** What is missing, for a link, picture or font that names something the site or registry does not have; never shown. */
  missing?: { kind: "page" | "section" | "asset" | "font"; id: string };
}

/**
 * The most problems one check lists. Past it, the first 99 are listed and the
 * last entry (`more-problems`) says how many more there are; the whole site is
 * still checked, so the count is exact.
 */
export const maxInvariantProblems = 100;

/** How many places a message names before it says how many more there are. */
const namedInMessage = 5;

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const ordinalWords = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
  "eleventh",
  "twelfth",
  "thirteenth",
  "fourteenth",
  "fifteenth",
  "sixteenth",
  "seventeenth",
  "eighteenth",
  "nineteenth",
];
const tensWords = ["twent", "thirt", "fort", "fift", "sixt", "sevent", "eight", "ninet"];

/** "first", "twenty-second", "fortieth": positions on a page go up to 40. */
export function ordinal(position: number): string {
  const word = ordinalWords[position - 1];
  if (word !== undefined) return word;
  const tens = tensWords[Math.floor(position / 10) - 2];
  if (tens === undefined || !Number.isInteger(position)) return `number ${position}`;
  const ones = position % 10;
  return ones === 0 ? `${tens}ieth` : `${tens}y-${ordinalWords[ones - 1] ?? ""}`;
}

/** "a", "a and b", "a, b and c", "a, b, c, d, e and 3 more". */
function listed(items: readonly string[]): string {
  const shown = items.slice(0, namedInMessage);
  const more = items.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  if (shown.length <= 1) return shown.join("");
  return `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1] ?? ""}`;
}

/** A detail to check, named by the start of its reason, at most 60 characters: “The brief didn't give prices…” */
function factWords(reason: string): string {
  const trimmed = reason.trim().replace(/[.]$/u, "");
  if (trimmed.length <= 60) return trimmed;
  // Cut at the last space, so no word is cut in two.
  const cut = trimmed.slice(0, 60);
  const space = cut.lastIndexOf(" ");
  return `${(space > 30 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

const place = (path: Path, node?: OpErrorNode, field?: Path): InvariantPlace => {
  const result: InvariantPlace = { path };
  if (node !== undefined) result.node = node;
  if (field !== undefined) result.field = field;
  return result;
};

function problem(
  code: InvariantCode,
  message: string,
  places: InvariantPlace[],
  missing?: InvariantProblem["missing"],
): InvariantProblem {
  const first = places[0] ?? { path: [] };
  const result: InvariantProblem = {
    ...place(first.path, first.node, first.field),
    code,
    message,
    places,
  };
  if (missing !== undefined) result.missing = missing;
  return result;
}

const faultProblem = (): InvariantProblem =>
  problem("fault", faultMessage("site", "open"), [{ path: [] }]);

/** The problems of a value that is not shaped like a site, one each. */
const siteProblem = (found: Problem): InvariantProblem =>
  found.code === "reading-failed" || found.code === "changed-by-reading"
    ? faultProblem()
    : problem("invalid-site", found.message, [{ path: found.path }]);

/** At most `maxInvariantProblems`, the last saying how many more there are. */
function bounded(problems: InvariantProblem[]): InvariantProblem[] {
  if (problems.length <= maxInvariantProblems) return problems;
  const kept = problems.slice(0, maxInvariantProblems - 1);
  const more = problems.length - kept.length;
  kept.push(
    problem(
      "more-problems",
      `There are ${more} more problems in your site that aren't listed here. Fix the ones above, then check your site again.`,
      [{ path: [] }],
    ),
  );
  return kept;
}

/** Names the site's sections the way the interface does, by their block's label and page. */
class Namer {
  constructor(
    private readonly site: Site,
    private readonly registry: BlockRegistry,
  ) {}

  /** "the “Welcome banner” section on the page “Home”", "the second “Text” section on…", "the section at the top of every page". */
  section(slot: SectionSlot): string {
    if (slot.placement !== "page") return slotName(slot.placement);
    const page = this.site.pages[slot.pageIndex ?? -1] as Page;
    const label = this.registry.get(slot.section.block)?.label;
    if (label === undefined) {
      return `the ${ordinal((slot.index ?? 0) + 1)} section on ${pageName(page)}`;
    }
    const same = page.sections.filter((section) => section.block === slot.section.block);
    if (same.length <= 1) return `the “${label}” section on ${pageName(page)}`;
    return `the ${ordinal(same.indexOf(slot.section) + 1)} “${label}” section on ${pageName(page)}`;
  }

  /** Which shared slot holds the section with `id`. */
  slotOf(id: string): "header" | "footer" {
    return this.site.shared.header.id === id ? "header" : "footer";
  }
}

/**
 * What a link or picture may name in a site: its pages; the sections on its
 * pages that are not also the shared header or footer (no link may lead to
 * those); and its pictures. One definition, for the check and for the check of
 * what changed, so the two cannot disagree about what a valid target is.
 */
interface Targets {
  pages: ReadonlySet<string>;
  sections: ReadonlySet<string>;
  shared: ReadonlySet<string>;
  assets: ReadonlySet<string>;
}

function targetsOf(site: Site): Targets {
  const shared = new Set<string>([site.shared.header.id, site.shared.footer.id]);
  const sections = new Set<string>();
  for (const page of site.pages) {
    for (const section of page.sections) if (!shared.has(section.id)) sections.add(section.id);
  }
  return {
    pages: new Set<string>(site.pages.map((page) => page.id)),
    sections,
    shared,
    assets: new Set<string>(Object.keys(site.assets)),
  };
}

/** Whether every element of `earlier` is still in `later`. */
const keeps = (earlier: ReadonlySet<string>, later: ReadonlySet<string>): boolean =>
  [...earlier].every((id) => later.has(id));

/** What the check of what changed needs to know about the site before. */
interface Earlier {
  /** Whether a section is the same object at a place of the same kind as before, so it has not changed. */
  unchanged(slot: SectionSlot): boolean;
  /** Whether something a link or picture could name before is not a valid target any more. */
  targetLost: boolean;
}

/*
 * Why the check of what changed (`since`) sees every way `after` can break an
 * invariant, given a `before` that passed the full check against the same
 * registry and an `after` made from it by `applyOp` (unchanged parts are the same
 * objects; a section an operation carries or changes is always a new object):
 *
 * - Ids, addresses, the home page and fonts are checked in full, on `after`.
 * - Details to check are checked in full: every one is looked up in `after`
 *   (its section by id, its path in that section's content as it is now), so a
 *   section that went, changed, moved or changed role cannot hide one.
 * - A section fits its block when its block and layout are in the registry, its
 *   content passes the layout's schema and its block is made for the kind of
 *   place it is in (a page, the header slot, the footer slot). That depends only
 *   on the section itself, the registry and the kind of place. A section that is
 *   the same object at a place of the same kind as in `before` fitted there, with
 *   the same registry, so it still fits; every other section is checked again
 *   (a new or changed section, and the same object moved to a place of another
 *   kind, which no operation does, since a carried section is always copied).
 * - A link or picture in a section that is checked again is checked against
 *   `after`'s targets. One in an unchanged section named a valid target of
 *   `before` (it passed), and is wrong in `after` exactly when that target is not
 *   a valid target of `after`: the target is gone (a page or picture removed, a
 *   section removed or its page removed), or its id now belongs to something
 *   that is not a valid target (a page section's id given to the new shared
 *   header or footer, so the link now leads to a shared section). A target that
 *   moved stays valid wherever it went, since a section may be linked on any
 *   page and a page anywhere in the menu. Ids carry their kind, so a page's or
 *   picture's id cannot pass to a node of another kind. So the unchanged
 *   sections are looked into, and checked against `after`'s targets like any
 *   other, whenever any valid target of `before` is not a valid target of
 *   `after` (`targetLost`); when every one still is, nothing in them can have
 *   broken.
 * - Problems are made by the same code, in the same order, from `after`, so the
 *   messages and places are the same as the full check's.
 *
 * If `before` was not whole, or `after` was not made from it by operations,
 * none of this holds, and problems in unchanged parts go unreported.
 */
function earlier(before: Site, after: Site, now: Targets): Earlier {
  const pageSections = new Set<unknown>(before.pages.flatMap((page) => page.sections));
  const then = targetsOf(before);
  const targetLost =
    !keeps(then.pages, now.pages) ||
    !keeps(then.sections, now.sections) ||
    !keeps(then.assets, now.assets);
  return {
    unchanged: (slot) =>
      slot.placement === "page"
        ? pageSections.has(slot.section)
        : slot.section === before.shared[slot.placement],
    targetLost,
  };
}

/** Every id used by more than one node: pages, sections (on pages and shared), pictures and details to check. */
function idProblems(site: Site, slots: readonly SectionSlot[], namer: Namer): InvariantProblem[] {
  // Counted first: names and places are made only when an id is used twice.
  const counts = new Map<string, number>();
  const ids = [
    ...site.pages.map((page) => page.id),
    ...slots.map((slot) => slot.section.id),
    ...Object.values(site.assets).map((asset) => asset.id),
    ...site.unconfirmed.map((fact) => fact.id),
  ];
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  if (ids.length === counts.size) return [];
  const holders = new Map<string, { name: () => string; at: () => InvariantPlace }[]>();
  const hold = (id: string, name: () => string, at: () => InvariantPlace) => {
    const list = holders.get(id);
    if (list === undefined) holders.set(id, [{ name, at }]);
    else list.push({ name, at });
  };
  site.pages.forEach((page, index) => {
    hold(
      page.id,
      () => pageName(page),
      () => place(["pages", index], { kind: "page", id: page.id }),
    );
  });
  for (const slot of slots) {
    hold(
      slot.section.id,
      () => namer.section(slot),
      () => place(slot.path, { kind: "section", id: slot.section.id }),
    );
  }
  for (const [key, asset] of Object.entries(site.assets)) {
    hold(
      asset.id,
      () => `the picture “${asset.name}”`,
      () => place(["assets", key], { kind: "asset", id: asset.id }),
    );
  }
  site.unconfirmed.forEach((fact, index) => {
    hold(
      fact.id,
      () => `the detail to check “${factWords(fact.reason)}”`,
      () => place(["unconfirmed", index], { kind: "fact", id: fact.id }),
    );
  });
  const problems: InvariantProblem[] = [];
  for (const list of holders.values()) {
    if (list.length < 2) continue;
    problems.push(
      problem(
        "id-taken",
        `${capitalised(listed(list.map((entry) => entry.name())))} are marked as the same thing inside the builder, so it can't tell them apart. Remove one of them and add it again.`,
        list.map((entry) => entry.at()),
      ),
    );
  }
  return problems;
}

/** Exactly one page has the empty address, and no two pages share an address. */
function addressProblems(site: Site): InvariantProblem[] {
  const bySlug = new Map<string, number[]>();
  site.pages.forEach((page, index) => {
    const list = bySlug.get(page.slug);
    if (list === undefined) bySlug.set(page.slug, [index]);
    else list.push(index);
  });
  const atSlug = (index: number) => {
    const page = site.pages[index] as Page;
    return place(["pages", index, "slug"], { kind: "page", id: page.id });
  };
  const titles = (indices: readonly number[]) =>
    listed(indices.map((index) => `“${(site.pages[index] as Page).title}”`));
  const problems: InvariantProblem[] = [];
  const home = bySlug.get("") ?? [];
  if (home.length === 0) {
    problems.push(
      problem(
        "no-home-page",
        "No page is set as the home page, the one people see first. Remove the address of the page that should be the home page.",
        [{ path: ["pages"] }],
      ),
    );
  } else if (home.length > 1) {
    problems.push(
      problem(
        "several-home-pages",
        home.length === 2
          ? `The pages ${titles(home)} are both set as the home page, because neither has an address. Give one of them an address.`
          : `The pages ${titles(home)} are all set as the home page, because none of them has an address. Give each of them but one an address.`,
        home.map(atSlug),
      ),
    );
  }
  for (const [slug, indices] of bySlug) {
    if (slug === "" || indices.length < 2) continue;
    problems.push(
      problem(
        "slug-taken",
        `The pages ${titles(indices)} have the same address. Give each of them an address of its own.`,
        indices.map(atSlug),
      ),
    );
  }
  return problems;
}

/** The look's fonts are fonts the registry offers. */
function fontProblems(site: Site, registry: BlockRegistry): InvariantProblem[] {
  const offered = new Set<string>(registry.fonts().map((font) => font.id));
  const problems: InvariantProblem[] = [];
  const fonts = [
    ["heading", "Heading font", "headings"],
    ["body", "Text font", "your text"],
  ] as const;
  for (const [key, label, what] of fonts) {
    const id = site.brand.type[key];
    if (offered.has(id)) continue;
    problems.push(
      problem(
        "unknown-font",
        `“${label}” is set to a font the builder doesn't offer. Choose another font for ${what}.`,
        [{ path: ["brand", "type", key] }],
        { kind: "font", id },
      ),
    );
  }
  return problems;
}

/** A section that does not fit its block, layout or place, one problem for each of `validateSection`'s. */
function sectionProblems(slot: SectionSlot, error: SectionError, namer: Namer): InvariantProblem[] {
  const where = namer.section(slot);
  const node: OpErrorNode = { kind: "section", id: slot.section.id };
  if (error.code === "reading-failed" || error.code === "changed-by-reading") {
    return [
      problem(
        "fault",
        `${capitalised(where)} couldn't be checked because of a fault in the builder, not anything you did. Reload the page to try again.`,
        [place(slot.path, node)],
      ),
    ];
  }
  const code = error.code;
  const inProps = code === "invalid-props";
  return error.problems.map((found) =>
    problem(code, `${capitalised(where)} has a problem. ${found.message}`, [
      inProps
        ? place([...slot.path, "props", ...found.path], node, found.path)
        : place([...slot.path, ...found.path], node),
    ]),
  );
}

/** Links and pictures that name something missing, gathered by what they name, in the order first met. */
interface Gathered<T extends Found> {
  missing: { kind: "page" | "section" | "asset"; id: string };
  entries: { slot: SectionSlot; found: T }[];
}

function gather<T extends Found>(
  groups: Map<string, Gathered<T>>,
  missing: Gathered<T>["missing"],
  slot: SectionSlot,
  found: T,
): void {
  const key = `${missing.kind}:${missing.id}`;
  const group = groups.get(key);
  if (group === undefined) groups.set(key, { missing, entries: [{ slot, found }] });
  else group.entries.push({ slot, found });
}

const foundPlace = (slot: SectionSlot, found: Found): InvariantPlace =>
  place(
    [...slot.path, "props", ...found.path],
    { kind: "section", id: slot.section.id },
    found.path,
  );

function linkProblems(
  code: "broken-link" | "link-to-shared",
  groups: Map<string, Gathered<FoundLink>>,
  namer: Namer,
): InvariantProblem[] {
  return [...groups.values()].map(({ missing, entries }) => {
    const links = entries.map(
      ({ slot, found }) => `the link “${found.link.label}” in ${namer.section(slot)}`,
    );
    const places = entries.map(({ slot, found }) => foundPlace(slot, found));
    const one = entries.length === 1;
    let message: string;
    if (code === "link-to-shared") {
      const leads = `${slotName(namer.slotOf(missing.id))}, which a link can't lead to`;
      message = one
        ? `${capitalised(links.join(""))} leads to ${leads}. Choose a page, or a section on a page, for it.`
        : `These links lead to ${leads}: ${listed(links)}. Choose a page, or a section on a page, for each of them.`;
    } else {
      const noun = missing.kind === "page" ? "page" : "section";
      const instead = missing.kind === "page" ? "another page" : "another page or section";
      message = one
        ? `${capitalised(links.join(""))} leads to a ${noun} that isn't in your site any more. Choose ${instead} for it, or remove the link.`
        : `These links lead to a ${noun} that isn't in your site any more: ${listed(links)}. Choose ${instead} for each of them, or remove them.`;
    }
    return problem(code, message, places, missing);
  });
}

function pictureProblems(
  groups: Map<string, Gathered<FoundPicture>>,
  namer: Namer,
): InvariantProblem[] {
  return [...groups.values()].map(({ missing, entries }) => {
    const pictures = entries.map(({ slot, found }) => `“${found.label}” in ${namer.section(slot)}`);
    const message =
      entries.length === 1
        ? `${pictures.join("")} shows a picture that isn't in your site any more. Choose another picture for it, or take the picture out.`
        : `These show a picture that isn't in your site any more: ${listed(pictures)}. Choose another picture for each of them, or take the picture out.`;
    return problem(
      "missing-picture",
      message,
      entries.map(({ slot, found }) => foundPlace(slot, found)),
      missing,
    );
  });
}

/** Every detail to check points at one value of a section that exists, and no two at the same place. */
function factProblems(site: Site, slots: readonly SectionSlot[], namer: Namer): InvariantProblem[] {
  const sections = new Map<string, SectionSlot>();
  for (const slot of slots) if (!sections.has(slot.section.id)) sections.set(slot.section.id, slot);
  const problems: InvariantProblem[] = [];
  const atPlace = new Map<string, number[]>();
  site.unconfirmed.forEach((fact, index) => {
    const node: OpErrorNode = { kind: "fact", id: fact.id };
    const named = `The detail to check “${factWords(fact.reason)}”`;
    const slot = sections.get(fact.sectionId);
    if (slot === undefined) {
      problems.push(
        problem(
          "fact-section-missing",
          `${named} is about a section that isn't in your site any more. Clear it from your details to check.`,
          [place(["unconfirmed", index, "sectionId"], node)],
        ),
      );
    } else if (fact.path.length === 0) {
      problems.push(
        problem(
          "fact-whole-section",
          `${named} is about the whole of ${namer.section(slot)}, not one thing in it. Clear it, and mark the one thing to check instead.`,
          [place(["unconfirmed", index, "path"], node)],
        ),
      );
    } else if (!hasPath(slot.section.props, fact.path)) {
      problems.push(
        problem(
          "fact-path-missing",
          `${named} is about something in ${namer.section(slot)} that isn't there any more. Clear it from your details to check.`,
          [place(["unconfirmed", index, "path"], node)],
        ),
      );
    } else {
      // Ids and property names hold no quotation marks or commas, so this key is exact.
      const key = JSON.stringify([fact.sectionId, fact.path]);
      const list = atPlace.get(key);
      if (list === undefined) atPlace.set(key, [index]);
      else list.push(index);
    }
  });
  for (const indices of atPlace.values()) {
    if (indices.length < 2) continue;
    const facts = indices.map((index) => site.unconfirmed[index] as Site["unconfirmed"][number]);
    const slot = sections.get(facts[0]?.sectionId ?? "") as SectionSlot;
    problems.push(
      problem(
        "fact-repeated",
        `The details to check ${listed(facts.map((fact) => `“${factWords(fact.reason)}”`))} are about the same thing in ${namer.section(slot)}. Clear all of them but one.`,
        indices.map((index) =>
          place(["unconfirmed", index], { kind: "fact", id: site.unconfirmed[index]?.id ?? "" }),
        ),
      ),
    );
  }
  return problems;
}

/** The whole check of a site that is shaped like one. */
function checkSite(
  site: Site,
  registry: BlockRegistry,
  before: Site | undefined,
): InvariantProblem[] {
  const slots = sectionSlots(site);
  const namer = new Namer(site, registry);
  const targets = targetsOf(site);
  const since = before === undefined ? undefined : earlier(before, site, targets);
  const problems = [
    ...idProblems(site, slots, namer),
    ...addressProblems(site),
    ...fontProblems(site, registry),
  ];

  const broken = new Map<string, Gathered<FoundLink>>();
  const toShared = new Map<string, Gathered<FoundLink>>();
  const pictures = new Map<string, Gathered<FoundPicture>>();

  for (const slot of slots) {
    let contents: Found[];
    if (since?.unchanged(slot) === true) {
      // It fitted its block before and has not changed: only a target that is
      // no longer valid can have broken a link or picture in it (see above).
      if (!since.targetLost) continue;
      contents = walkContentOf(slot.section, registry);
    } else {
      const valid = validateSection(slot.section, registry, { placement: slot.placement });
      if (!valid.ok) {
        problems.push(...sectionProblems(slot, valid.error, namer));
        continue;
      }
      contents = walkContentOf(slot.section, registry);
    }
    for (const found of contents) {
      if (found.kind === "link") {
        const to = found.link.to;
        if (to.kind === "page" && !targets.pages.has(to.pageId)) {
          gather(broken, { kind: "page", id: to.pageId }, slot, found);
        } else if (to.kind === "section" && !targets.sections.has(to.sectionId)) {
          const group = targets.shared.has(to.sectionId) ? toShared : broken;
          gather(group, { kind: "section", id: to.sectionId }, slot, found);
        }
      } else if (found.kind === "picture") {
        const assetId = found.picture.assetId;
        if (assetId !== undefined && !targets.assets.has(assetId)) {
          gather(pictures, { kind: "asset", id: assetId }, slot, found);
        }
      }
    }
  }
  problems.push(
    ...linkProblems("broken-link", broken, namer),
    ...linkProblems("link-to-shared", toShared, namer),
    ...pictureProblems(pictures, namer),
    ...factProblems(site, slots, namer),
  );
  return problems;
}

/**
 * Every broken invariant of `site`, as problems a person can act on, in a fixed
 * order (ids, the home page and addresses, fonts, then each section in the order
 * the site shows them, links, pictures and details to check); empty when the
 * site is whole. At most `maxInvariantProblems`, the last of a longer list saying
 * how many more there are.
 *
 * The invariants: ids are unique across the site; no two pages share an address
 * and exactly one has the empty one (the home page); the look's fonts are in the
 * registry's list; every section's block is in the registry, its layout on that
 * block, its content passes that layout's schema and its block is made for where
 * it is (the header slot, the footer slot, a page); every link to a page or a
 * section leads to one the site has, and never to the shared header or footer;
 * every picture's file is among the site's pictures; every detail to check is
 * about one value of a section the site has (not its whole content), and no two
 * are about the same one.
 *
 * Without `since`, the full check: `site` is read as untrusted, once, into a
 * private copy that must be shaped like a site (`parseSite`; if it is not, its
 * problems are returned as `invalid-site` and nothing else is checked), and
 * every section is checked against its block.
 *
 * With `since`, the check of what a transaction could have broken. It needs
 * a `since` that passed the full check against this registry and a `site` made
 * from it by `applyOp` (so it is shaped like a site, and every part an operation
 * did not change is the same object as before). It does not read `site` as
 * untrusted; it checks again only the sections that are not the same object at a
 * place of the same kind as before, and looks into the others only when a page,
 * a section or a picture a link could name before can no longer be named (see
 * the argument above `earlier`). Ids, addresses, fonts and details to check are
 * checked in full. Under that assumption it gives exactly what the full check
 * gives. Otherwise its answer says nothing about the parts that did not change:
 * it still never throws, but a problem `since` already had, in a section the
 * transaction did not touch, is not reported.
 *
 * Never throws and never changes what it is given: anything that throws (the
 * site, the registry, a block's schema) gives one `fault` problem.
 */
export function checkInvariants(
  site: unknown,
  registry: BlockRegistry,
  options: { since?: Site } = {},
): InvariantProblem[] {
  return bounded(allInvariantProblems(site, registry, options));
}

/**
 * Every problem `checkInvariants` finds, not cut at `maxInvariantProblems`: for
 * the history, which compares complete lists (inside the package only; not
 * exported from its entry point). The same check, at the same cost: the whole
 * site is checked either way, and only the cut is left out. Never throws.
 */
export function allInvariantProblems(
  site: unknown,
  registry: BlockRegistry,
  options: { since?: Site } = {},
): InvariantProblem[] {
  try {
    const before = options.since;
    if (before !== undefined) return checkSite(site as Site, registry, before);
    const read = readSitePrivately(site);
    if (!read.ok) return read.error.map(siteProblem);
    return checkSite(read.value, registry, undefined);
  } catch {
    return [faultProblem()];
  }
}
