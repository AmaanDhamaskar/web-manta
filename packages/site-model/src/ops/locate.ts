// Finding nodes in a site and replacing them without changing the site given.
// Shared by every operation (and by those M1-T09 adds inside a section): a
// section is found wherever it lives (on a page, or as the shared header or
// footer) and put back in the same place, copying only the path to it.
//
// The site is trusted: it was valid when it was stored, and only `applyOp` makes
// a new one. Nothing here reads a section's properties, so the cost of finding
// and replacing follows the number of pages and sections, not their content.

import type { AssetId, FactId, PageId, SectionId } from "../ids";
import type { BlockRegistry, Placement } from "../registry";
import type { Page, Section, Site, UnconfirmedFact } from "../schema/site";
import type { SharedSlot } from "./schema";

/** Where a section lives: on a page (by id), or in one of the two shared slots. */
export type SectionPlace = PageId | SharedSlot;

/** A section found in a site, with where it is. */
export type FoundSection =
  | { section: Section; shared: SharedSlot }
  | { section: Section; shared?: never; page: Page; pageIndex: number; index: number };

/** The page with `pageId`, and its position in the menu. */
export function findPage(site: Site, pageId: string): { page: Page; index: number } | undefined {
  const index = site.pages.findIndex((page) => page.id === pageId);
  const page = site.pages[index];
  return page === undefined ? undefined : { page, index };
}

/** The section with `sectionId`, wherever it lives. */
export function findSection(site: Site, sectionId: string): FoundSection | undefined {
  for (const slot of ["header", "footer"] as const) {
    const section = site.shared[slot];
    if (section.id === sectionId) return { section, shared: slot };
  }
  for (const [pageIndex, page] of site.pages.entries()) {
    const index = page.sections.findIndex((section) => section.id === sectionId);
    const section = page.sections[index];
    if (section !== undefined) return { section, page, pageIndex, index };
  }
  return undefined;
}

/** Where a found section lives, as a node reference names it. */
export const placeOf = (found: FoundSection): SectionPlace => found.shared ?? found.page.id;

/** The placement a found section's block must have: its shared slot, or a page. */
export const placementOf = (found: FoundSection): Placement => found.shared ?? "page";

/** Where every section lives, by id: for answers about many facts at once. */
export function sectionPlaces(site: Site): Map<string, SectionPlace> {
  const places = new Map<string, SectionPlace>([
    [site.shared.header.id, "header"],
    [site.shared.footer.id, "footer"],
  ]);
  for (const page of site.pages) {
    for (const section of page.sections) places.set(section.id, page.id);
  }
  return places;
}

/** A copy of `site` with page `index` replaced. */
export function withPage(site: Site, index: number, page: Page): Site {
  const pages = site.pages.slice();
  pages[index] = page;
  return { ...site, pages };
}

/** A copy of `site` with `pages` as its pages. */
export const withPages = (site: Site, pages: Page[]): Site => ({ ...site, pages });

/** A copy of `page` with `sections` as its sections. */
export const withSections = (page: Page, sections: Section[]): Page => ({ ...page, sections });

/**
 * A copy of `site` with the found section replaced by `section`, in the same
 * place. Only the page holding it (or `shared`) and the lists on the way are copied.
 */
export function replaceSection(site: Site, found: FoundSection, section: Section): Site {
  if (found.shared !== undefined) {
    return { ...site, shared: { ...site.shared, [found.shared]: section } };
  }
  const sections = found.page.sections.slice();
  sections[found.index] = section;
  return withPage(site, found.pageIndex, withSections(found.page, sections));
}

/** A copy of `list` with `item` inserted at `index`. */
export function inserted<T>(list: readonly T[], index: number, item: T): T[] {
  const copy = list.slice();
  copy.splice(index, 0, item);
  return copy;
}

/** A copy of `list` without the item at `index`. */
export function removed<T>(list: readonly T[], index: number): T[] {
  const copy = list.slice();
  copy.splice(index, 1);
  return copy;
}

/** A copy of `list` with the item at `from` moved to `to` (its place once moved). */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const copy = list.slice();
  const [item] = copy.splice(from, 1);
  if (item !== undefined) copy.splice(to, 0, item);
  return copy;
}

// ---------------------------------------------------------------------------
// Ids in use. A new id is refused if any node of its kind already has it,
// wherever that node is: on another page, in the shared header or footer.
// ---------------------------------------------------------------------------

export const pageIdInUse = (site: Site, id: PageId): boolean =>
  site.pages.some((page) => page.id === id);

export const sectionIdInUse = (site: Site, id: SectionId): boolean =>
  findSection(site, id) !== undefined;

export const assetIdInUse = (site: Site, id: AssetId): boolean => Object.hasOwn(site.assets, id);

export const factIdInUse = (site: Site, id: FactId): boolean =>
  site.unconfirmed.some((fact: UnconfirmedFact) => fact.id === id);

// ---------------------------------------------------------------------------
// Names, the way the interface says them: "the page “About us”", never an id.
// ---------------------------------------------------------------------------

/** "the page “About us”" */
export const pageName = (page: Page): string => `the page “${page.title}”`;

const slotWords: Record<SharedSlot, string> = {
  header: "the section at the top of every page",
  footer: "the section at the bottom of every page",
};

/** "the section at the top of every page" */
export const slotName = (slot: SharedSlot): string => slotWords[slot];

/**
 * "the “Welcome banner” section on the page “Home”", or the shared slot's words.
 * A block the registry does not know is called a section, plainly.
 */
export function sectionName(found: FoundSection, registry: BlockRegistry): string {
  if (found.shared !== undefined) return slotName(found.shared);
  const label = registry.get(found.section.block)?.label;
  const what = label === undefined ? "a section" : `the “${label}” section`;
  return `${what} on ${pageName(found.page)}`;
}

/** The text with its first letter in capitals, to start a sentence. */
export const capitalised = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
