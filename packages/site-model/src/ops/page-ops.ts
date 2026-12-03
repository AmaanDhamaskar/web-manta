// Pages: adding, removing, moving and renaming them.

import { validateSection, type BlockRegistry } from "../registry";
import { limits } from "../schema/limits";
import type { Path } from "../schema/path";
import { fail, ok, type Result } from "../schema/result";
import type { Page, Site } from "../schema/site";
import { refuse, sectionContentError, unknownNode, type OpError } from "./errors";
import { removeFactsWhere, restoreFacts } from "./facts";
import {
  capitalised,
  findPage,
  inserted,
  moved,
  pageIdInUse,
  pageName,
  removed,
  sectionIdInUse,
  withPage,
  withPages,
} from "./locate";
import { applyPatch, inversePatch } from "./patch";
import type { OpHandler } from "./types";

const pageCount = (count: number) => (count === 1 ? "1 page" : `${count} pages`);

/** The refusal for a place in the menu that does not exist. */
export const noSuchPagePlace = (site: Site, path: Path) =>
  refuse(
    "out-of-range",
    `Your site has ${pageCount(site.pages.length)}, so there's no such place in the menu. Choose a place from the first page to the last.`,
    path,
  );

/**
 * The page that already has `slug`, other than `self`. The empty slug is the
 * home page's, so a second page without an address is "taken" the same way.
 */
const pageWithSlug = (site: Site, slug: string, self?: string): Page | undefined =>
  site.pages.find((page) => page.slug === slug && page.id !== self);

function slugTaken(owner: Page, slug: string, path: Path) {
  const message =
    slug === ""
      ? `${capitalised(pageName(owner))} is already your home page, and a site has only one. Give this page an address, or give ${pageName(owner)} one first.`
      : `${capitalised(pageName(owner))} already has that address. Choose a different address for this page.`;
  return refuse("slug-taken", message, path, { kind: "page", id: owner.id });
}

/**
 * Checks the sections of a page being added: each id unused in the site and in
 * the page, each section valid for its block on a page.
 */
function checkPageSections(site: Site, page: Page, registry: BlockRegistry): Result<null, OpError> {
  const seen = new Set<string>();
  for (const [index, section] of page.sections.entries()) {
    const at: Path = ["page", "sections", index];
    if (seen.has(section.id) || sectionIdInUse(site, section.id)) {
      return refuse(
        "id-taken",
        "A section on this page clashed with one already in your site, so the page wasn't added. Try again.",
        [...at, "id"],
        { kind: "section", id: section.id },
      );
    }
    seen.add(section.id);
    const valid = validateSection(section, registry, { placement: "page" });
    if (!valid.ok) return fail(sectionContentError(at, valid.error));
  }
  return ok(null);
}

export const addPage: OpHandler<"addPage"> = (site, op, { registry }) => {
  const { page, index } = op;
  if (site.pages.length >= limits.pages) {
    return refuse(
      "limit-reached",
      `Your site already has ${limits.pages} pages, the most it can hold. Remove a page before adding another.`,
    );
  }
  if (index > site.pages.length) return noSuchPagePlace(site, ["index"]);
  if (pageIdInUse(site, page.id)) {
    return refuse(
      "id-taken",
      "This page clashed with one already in your site, so it wasn't added. Try again.",
      ["page", "id"],
      { kind: "page", id: page.id },
    );
  }
  const owner = pageWithSlug(site, page.slug);
  if (owner) return slugTaken(owner, page.slug, ["page", "slug"]);
  const sections = checkPageSections(site, page, registry);
  if (!sections.ok) return sections;
  return ok({
    site: withPages(site, inserted(site.pages, index, page)),
    inverse: [{ type: "removePage", pageId: page.id }],
  });
};

/**
 * Removes a page with its sections and the details to check in them. The only
 * page cannot be removed: a site has at least one. The home page can: which page
 * is the home page is a rule across pages, which the same change may restore.
 */
export const removePage: OpHandler<"removePage"> = (site, op) => {
  const found = findPage(site, op.pageId);
  if (!found) return unknownNode("page", op.pageId, ["pageId"]);
  if (site.pages.length === 1) {
    return refuse(
      "limit-reached",
      `${capitalised(pageName(found.page))} is the only page in your site, and a site needs at least one. Add another page before removing this one.`,
      ["pageId"],
    );
  }
  const ids = new Set<string>(found.page.sections.map((section) => section.id));
  const facts = removeFactsWhere(site, (fact) => ids.has(fact.sectionId));
  return ok({
    site: withPages(facts.site, removed(site.pages, found.index)),
    inverse: [
      { type: "addPage", page: found.page, index: found.index },
      ...restoreFacts(facts.removed),
    ],
  });
};

export const movePage: OpHandler<"movePage"> = (site, op) => {
  const found = findPage(site, op.pageId);
  if (!found) return unknownNode("page", op.pageId, ["pageId"]);
  if (op.index >= site.pages.length) return noSuchPagePlace(site, ["index"]);
  return ok({
    site: withPages(site, moved(site.pages, found.index, op.index)),
    inverse: [{ type: "movePage", pageId: op.pageId, index: found.index }],
  });
};

export const updatePage: OpHandler<"updatePage"> = (site, op) => {
  const found = findPage(site, op.pageId);
  if (!found) return unknownNode("page", op.pageId, ["pageId"]);
  if (op.patch.slug !== undefined) {
    const owner = pageWithSlug(site, op.patch.slug, found.page.id);
    if (owner) return slugTaken(owner, op.patch.slug, ["patch", "slug"]);
  }
  return ok({
    site: withPage(site, found.index, applyPatch(found.page, op.patch)),
    inverse: [{ type: "updatePage", pageId: op.pageId, patch: inversePatch(found.page, op.patch) }],
  });
};
