// Sections: adding, removing, moving, copying and hiding the sections of pages,
// and replacing the shared header or footer.
//
// The header and the footer are each one section shown on every page. A page
// section can be added, removed, moved and copied; a shared one only replaced
// (`replaceShared`, with a block made for that place) or hidden, since a site
// always has exactly one of each. Hiding one hides it on every page.

import type { FactId } from "../ids";
import { validateSection } from "../registry";
import { limits } from "../schema/limits";
import type { Path } from "../schema/path";
import { fail, ok } from "../schema/result";
import { copyPlain } from "../schema/same-value";
import type { Page, Section, Site, UnconfirmedFact } from "../schema/site";
import { faultError, refuse, sectionContentError, unknownNode } from "./errors";
import { removeFactsWhere, restoreFacts } from "./facts";
import {
  capitalised,
  findPage,
  findSection,
  inserted,
  moved,
  pageName,
  removed,
  replaceSection,
  sectionIdInUse,
  slotName,
  withPage,
  withPages,
  withSections,
  type FoundSection,
} from "./locate";
import type { SharedSlot } from "./schema";
import type { OpHandler } from "./types";

const sectionClash = (path: Path, id: string) =>
  refuse(
    "id-taken",
    "This section clashed with one already in your site, so nothing was changed. Try again.",
    path,
    { kind: "section", id },
  );

const sectionCount = (count: number) => (count === 1 ? "1 section" : `${count} sections`);

const noSuchSectionPlace = (page: Page, path: Path) =>
  refuse(
    "out-of-range",
    `${capitalised(pageName(page))} has ${sectionCount(page.sections.length)}, so there's no such place on it. Choose a place from the top of the page to the bottom.`,
    path,
  );

const pageFull = (page: Page, path: Path) =>
  refuse(
    "limit-reached",
    `${capitalised(pageName(page))} already has ${limits.sectionsPerPage} sections, the most a page can hold. Remove one, or put this section on another page.`,
    path,
  );

const sharedWords: Record<"remove" | "move" | "copy", string> = {
  remove:
    "can't be removed, because every site has one. You can change what's in it, choose another kind of section for it, or hide it.",
  move: "can't be moved, because it is shown on every page. You can change what's in it, or hide it.",
  copy: "can't be copied, because a site has only one. Add a new section to a page instead.",
};

const sharedRefusal = (slot: SharedSlot, what: keyof typeof sharedWords) =>
  refuse("shared-section", `${capitalised(slotName(slot))} ${sharedWords[what]}`, ["sectionId"]);

/** The section named by `op.sectionId`, or the refusal for one the site does not have. */
function sectionFor(site: Site, sectionId: string) {
  const found = findSection(site, sectionId);
  return found ? ok(found) : unknownNode("section", sectionId, ["sectionId"]);
}

const pointsInto = (sectionId: string) => (fact: UnconfirmedFact) => fact.sectionId === sectionId;

export const addSection: OpHandler<"addSection"> = (site, op, { registry }) => {
  const target = findPage(site, op.pageId);
  if (!target) {
    return unknownNode("page", op.pageId, ["pageId"]);
  }
  const { page } = target;
  if (page.sections.length >= limits.sectionsPerPage) return pageFull(page, ["pageId"]);
  if (op.index > page.sections.length) return noSuchSectionPlace(page, ["index"]);
  if (sectionIdInUse(site, op.section.id)) return sectionClash(["section", "id"], op.section.id);
  const valid = validateSection(op.section, registry, { placement: "page" });
  if (!valid.ok) return fail(sectionContentError(["section"], valid.error));
  return ok({
    site: withPage(
      site,
      target.index,
      withSections(page, inserted(page.sections, op.index, op.section)),
    ),
    inverse: [{ type: "removeSection", sectionId: op.section.id }],
  });
};

/** Removes a section of a page, and the details to check that point into it. */
export const removeSection: OpHandler<"removeSection"> = (site, op) => {
  const found = sectionFor(site, op.sectionId);
  if (!found.ok) return found;
  const where = found.value;
  if (where.shared !== undefined) return sharedRefusal(where.shared, "remove");
  const facts = removeFactsWhere(site, pointsInto(op.sectionId));
  return ok({
    site: withPage(
      facts.site,
      where.pageIndex,
      withSections(where.page, removed(where.page.sections, where.index)),
    ),
    inverse: [
      { type: "addSection", pageId: where.page.id, section: where.section, index: where.index },
      ...restoreFacts(facts.removed),
    ],
  });
};

/**
 * Moves a section of a page to `index` on `toPageId` (its place there once moved;
 * on the same page, among the others). The details to check in it go with it.
 */
export const moveSection: OpHandler<"moveSection"> = (site, op) => {
  const found = sectionFor(site, op.sectionId);
  if (!found.ok) return found;
  const from = found.value;
  if (from.shared !== undefined) return sharedRefusal(from.shared, "move");
  const target = findPage(site, op.toPageId);
  if (!target) {
    return unknownNode("page", op.toPageId, ["toPageId"]);
  }
  const inverse = [
    {
      type: "moveSection" as const,
      sectionId: op.sectionId,
      toPageId: from.page.id,
      index: from.index,
    },
  ];
  if (target.index === from.pageIndex) {
    if (op.index >= from.page.sections.length) return noSuchSectionPlace(from.page, ["index"]);
    const sections = moved(from.page.sections, from.index, op.index);
    return ok({ site: withPage(site, from.pageIndex, withSections(from.page, sections)), inverse });
  }
  const to = target.page;
  if (to.sections.length >= limits.sectionsPerPage) return pageFull(to, ["toPageId"]);
  if (op.index > to.sections.length) return noSuchSectionPlace(to, ["index"]);
  const pages = site.pages.slice();
  pages[from.pageIndex] = withSections(from.page, removed(from.page.sections, from.index));
  pages[target.index] = withSections(to, inserted(to.sections, op.index, from.section));
  return ok({ site: withPages(site, pages), inverse });
};

/** A private copy of a trusted section's properties, so the copy shares nothing with the original. */
function copiedSection(section: Section, id: Section["id"]): Section | undefined {
  const props = copyPlain(section.props);
  return props.ok ? { ...section, id, props: props.value } : undefined;
}

/**
 * Copies a section of a page to just below it. The details to check in it are
 * copied too, under the new ids the operation carries (one for each, in list
 * order), to the end of the list.
 */
export const duplicateSection: OpHandler<"duplicateSection"> = (site, op) => {
  const found = sectionFor(site, op.sectionId);
  if (!found.ok) return found;
  const where = found.value;
  if (where.shared !== undefined) return sharedRefusal(where.shared, "copy");
  if (where.page.sections.length >= limits.sectionsPerPage)
    return pageFull(where.page, ["sectionId"]);
  if (sectionIdInUse(site, op.newSectionId)) return sectionClash(["newSectionId"], op.newSectionId);
  const facts = site.unconfirmed.filter(pointsInto(op.sectionId));
  if (op.newFactIds.length !== facts.length) {
    return refuse(
      "invalid-op",
      "The section couldn't be copied because the change didn't match the details to check in it. Nothing was changed. Try again.",
      ["newFactIds"],
    );
  }
  const clash = factIdClash(site, op.newFactIds);
  if (clash !== undefined) {
    return refuse(
      "id-taken",
      "A detail to check in the copy clashed with one already in your site, so the section wasn't copied. Try again.",
      ["newFactIds", clash],
      { kind: "fact", id: op.newFactIds[clash] ?? "" },
    );
  }
  if (site.unconfirmed.length + facts.length > limits.unconfirmed) {
    return refuse(
      "limit-reached",
      `Your site would have more than ${limits.unconfirmed} details to check. Confirm some, then copy the section again.`,
      ["sectionId"],
    );
  }
  const copy = copiedSection(where.section, op.newSectionId);
  if (copy === undefined) return fail(faultError(["sectionId"]));
  const copies = facts.map((fact, index) => ({
    ...fact,
    id: op.newFactIds[index] as FactId,
    sectionId: op.newSectionId,
  }));
  const sections = inserted(where.page.sections, where.index + 1, copy);
  const withCopy = withPage(site, where.pageIndex, withSections(where.page, sections));
  return ok({
    site:
      copies.length === 0
        ? withCopy
        : { ...withCopy, unconfirmed: [...site.unconfirmed, ...copies] },
    inverse: [{ type: "removeSection", sectionId: op.newSectionId }],
  });
};

/** The position in `ids` of the first one already used by a detail, or repeated. */
function factIdClash(site: Site, ids: readonly string[]): number | undefined {
  const used = new Set<string>(site.unconfirmed.map((fact) => fact.id));
  for (const [index, id] of ids.entries()) {
    if (used.has(id)) return index;
    used.add(id);
  }
  return undefined;
}

/**
 * Hides a section, or shows it again, on a page or shared. `true` and `false` are
 * written as given; `null` leaves the key out. The inverse puts back exactly what
 * was there: the value, or no key.
 */
export const setHidden: OpHandler<"setHidden"> = (site, op) => {
  const found = sectionFor(site, op.sectionId);
  if (!found.ok) return found;
  const where: FoundSection = found.value;
  const { section } = where;
  const next: Section = { ...section };
  if (op.hidden === null) Reflect.deleteProperty(next, "hidden");
  else next.hidden = op.hidden;
  return ok({
    site: replaceSection(site, where, next),
    inverse: [{ type: "setHidden", sectionId: op.sectionId, hidden: section.hidden ?? null }],
  });
};

/**
 * Replaces the header or the footer with a new section made from a block for that
 * place, under a new id. The details to check in the old one are removed with it,
 * and the inverse brings back the old section and its details.
 */
export const replaceShared: OpHandler<"replaceShared"> = (site, op, { registry }) => {
  if (sectionIdInUse(site, op.section.id)) return sectionClash(["section", "id"], op.section.id);
  const valid = validateSection(op.section, registry, { placement: op.slot });
  if (!valid.ok) return fail(sectionContentError(["section"], valid.error));
  const old = site.shared[op.slot];
  const facts = removeFactsWhere(site, pointsInto(old.id));
  return ok({
    site: { ...facts.site, shared: { ...site.shared, [op.slot]: op.section } },
    inverse: [
      { type: "replaceShared", slot: op.slot, section: old },
      ...restoreFacts(facts.removed),
    ],
  });
};
