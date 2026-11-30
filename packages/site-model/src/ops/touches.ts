// Which nodes of a site an operation changes, for a scope to be checked against
// without knowing each operation (docs/site-model.md, "Scope and locality").

import type { AssetId, FactId, PageId, SectionId } from "../ids";
import { fail, ok, type Result } from "../schema/result";
import type { Site, UnconfirmedFact } from "../schema/site";
import { insertShift, moveShift, removeShift, shiftFacts, type Shift } from "./content";
import { goesWithNewContent, goesWithSetProp } from "./content-ops";
import { faultError, unknownNode, type OpError } from "./errors";
import {
  findPage,
  findSection,
  placeOf,
  sectionPlaces,
  type FoundSection,
  type SectionPlace,
} from "./locate";
import { readOp } from "./read-op";
import type { Op } from "./schema";

/**
 * A node an operation changes.
 *
 * - `site`: the site's own settings: its name, its language and its list of
 *   pages (which pages there are, and their order in the menu). Adding, removing
 *   or moving a page changes it.
 * - `brief` and `brand`: what the owner told us, and the look. Each is outside
 *   every page and section.
 * - `page`: one page's address, name or description, or its list of sections.
 * - `section`: one section, with where it lives (`place`: a page's id, or
 *   `"header"` / `"footer"`).
 * - `asset`: one picture in the site's pictures, which belong to no page.
 * - `fact`: one detail to check, with the section it is in and where that lives.
 */
export type NodeRef =
  | { kind: "site" }
  | { kind: "brief" }
  | { kind: "brand" }
  | { kind: "page"; pageId: PageId }
  | { kind: "section"; sectionId: SectionId; place: SectionPlace }
  | { kind: "asset"; assetId: AssetId }
  | { kind: "fact"; factId: FactId; sectionId: SectionId; place: SectionPlace };

const pageRef = (pageId: PageId): NodeRef => ({ kind: "page", pageId });
const sectionRef = (sectionId: SectionId, place: SectionPlace): NodeRef => ({
  kind: "section",
  sectionId,
  place,
});

/** The details to check in the sections `ids`, each with its section's place. */
function factsIn(site: Site, places: ReadonlyMap<string, SectionPlace>): NodeRef[] {
  return site.unconfirmed.flatMap((fact) => {
    const place = places.get(fact.sectionId);
    return place === undefined
      ? []
      : [{ kind: "fact" as const, factId: fact.id, sectionId: fact.sectionId, place }];
  });
}

const factRef = (fact: UnconfirmedFact, place: SectionPlace): NodeRef => ({
  kind: "fact",
  factId: fact.id,
  sectionId: fact.sectionId,
  place,
});

/** A section changed inside, and the details to check in it that change or go. */
function sectionAndFacts(found: FoundSection, facts: readonly UnconfirmedFact[]): NodeRef[] {
  const place = placeOf(found);
  return [sectionRef(found.section.id, place), ...facts.map((fact) => factRef(fact, place))];
}

/** A list operation: its section, and the details that move or go with the entries. */
function listChange(
  site: Site,
  sectionId: string,
  path: readonly (string | number)[],
  shift: Shift,
): Result<NodeRef[], OpError> {
  const found = findSection(site, sectionId);
  if (!found) return unknownNode("section", sectionId, ["sectionId"]);
  const shifted = shiftFacts(site, sectionId, [...path], shift);
  const changed = new Set<UnconfirmedFact>([
    ...shifted.removed.map((placed) => placed.fact),
    ...shifted.moved,
  ]);
  return ok(
    sectionAndFacts(
      found,
      site.unconfirmed.filter((fact) => changed.has(fact)),
    ),
  );
}

function touchesRead(op: Op, site: Site): Result<NodeRef[], OpError> {
  switch (op.type) {
    case "setSiteName":
    case "setSiteLanguage":
      return ok([{ kind: "site" }]);
    case "setBrief":
      return ok([{ kind: "brief" }]);
    case "setBrand":
      return ok([{ kind: "brand" }]);
    case "addPage": {
      const sections = op.page.sections.map((section) => sectionRef(section.id, op.page.id));
      return ok([{ kind: "site" }, pageRef(op.page.id), ...sections]);
    }
    case "removePage": {
      const found = findPage(site, op.pageId);
      if (!found) return unknownNode("page", op.pageId, ["pageId"]);
      const places = new Map<string, SectionPlace>(
        found.page.sections.map((section) => [section.id, op.pageId]),
      );
      const sections = found.page.sections.map((section) => sectionRef(section.id, op.pageId));
      return ok([{ kind: "site" }, pageRef(op.pageId), ...sections, ...factsIn(site, places)]);
    }
    case "movePage":
      if (!findPage(site, op.pageId)) return unknownNode("page", op.pageId, ["pageId"]);
      return ok([{ kind: "site" }, pageRef(op.pageId)]);
    case "updatePage":
      if (!findPage(site, op.pageId)) return unknownNode("page", op.pageId, ["pageId"]);
      return ok([pageRef(op.pageId)]);
    case "addSection":
      if (!findPage(site, op.pageId)) return unknownNode("page", op.pageId, ["pageId"]);
      return ok([pageRef(op.pageId), sectionRef(op.section.id, op.pageId)]);
    case "removeSection": {
      const found = findSection(site, op.sectionId);
      if (!found) return unknownNode("section", op.sectionId, ["sectionId"]);
      const place = placeOf(found);
      const facts = factsIn(site, new Map([[op.sectionId, place]]));
      return ok([
        ...(found.shared === undefined ? [pageRef(found.page.id)] : []),
        sectionRef(op.sectionId, place),
        ...facts,
      ]);
    }
    case "moveSection": {
      const found = findSection(site, op.sectionId);
      if (!found) return unknownNode("section", op.sectionId, ["sectionId"]);
      if (!findPage(site, op.toPageId)) return unknownNode("page", op.toPageId, ["toPageId"]);
      const from = placeOf(found);
      if (from === op.toPageId) return ok([pageRef(op.toPageId), sectionRef(op.sectionId, from)]);
      const pages = found.shared === undefined ? [pageRef(found.page.id)] : [];
      return ok([
        ...pages,
        pageRef(op.toPageId),
        sectionRef(op.sectionId, from),
        sectionRef(op.sectionId, op.toPageId),
      ]);
    }
    case "duplicateSection": {
      const found = findSection(site, op.sectionId);
      if (!found) return unknownNode("section", op.sectionId, ["sectionId"]);
      const place = placeOf(found);
      const facts: NodeRef[] = op.newFactIds.map((factId) => ({
        kind: "fact",
        factId,
        sectionId: op.newSectionId,
        place,
      }));
      return ok([
        ...(found.shared === undefined ? [pageRef(found.page.id)] : []),
        sectionRef(op.newSectionId, place),
        ...facts,
      ]);
    }
    case "setHidden": {
      const found = findSection(site, op.sectionId);
      if (!found) return unknownNode("section", op.sectionId, ["sectionId"]);
      return ok([sectionRef(op.sectionId, placeOf(found))]);
    }
    case "replaceShared": {
      const old = site.shared[op.slot];
      const facts = factsIn(site, new Map([[old.id, op.slot]]));
      return ok([sectionRef(old.id, op.slot), sectionRef(op.section.id, op.slot), ...facts]);
    }
    case "addAsset":
      return ok([{ kind: "asset", assetId: op.asset.id }]);
    case "removeAsset":
      if (!Object.hasOwn(site.assets, op.assetId)) {
        return unknownNode("asset", op.assetId, ["assetId"]);
      }
      return ok([{ kind: "asset", assetId: op.assetId }]);
    case "flagUnconfirmed": {
      const found = findSection(site, op.fact.sectionId);
      if (!found) return unknownNode("section", op.fact.sectionId, ["fact", "sectionId"]);
      const { fact } = op;
      return ok([
        { kind: "fact", factId: fact.id, sectionId: fact.sectionId, place: placeOf(found) },
      ]);
    }
    case "confirmFact": {
      const fact = site.unconfirmed.find((candidate) => candidate.id === op.factId);
      if (!fact) return unknownNode("fact", op.factId, ["factId"]);
      const place = sectionPlaces(site).get(fact.sectionId);
      if (place === undefined) return unknownNode("section", fact.sectionId, ["factId"]);
      return ok([{ kind: "fact", factId: fact.id, sectionId: fact.sectionId, place }]);
    }
    case "setProp": {
      const found = findSection(site, op.sectionId);
      if (!found) return unknownNode("section", op.sectionId, ["sectionId"]);
      return ok(sectionAndFacts(found, site.unconfirmed.filter(goesWithSetProp(op))));
    }
    case "insertItem":
      return listChange(site, op.sectionId, op.path, insertShift(op.index));
    case "removeItem":
      return listChange(site, op.sectionId, op.path, removeShift(op.index));
    case "moveItem":
      return listChange(site, op.sectionId, op.path, moveShift(op.from, op.to));
    case "setLayout": {
      const found = findSection(site, op.sectionId);
      if (!found) return unknownNode("section", op.sectionId, ["sectionId"]);
      // Which details go when the content is made from what the layouts share
      // depends on the layouts, which only applying reads: every detail in the
      // section is listed, as it may go.
      const goes =
        op.props !== undefined
          ? goesWithNewContent(op.sectionId, op.props)
          : op.layout === found.section.layout
            ? () => false
            : (fact: UnconfirmedFact) => fact.sectionId === op.sectionId;
      return ok(sectionAndFacts(found, site.unconfirmed.filter(goes)));
    }
  }
}

/**
 * The nodes `op` changes in `site`, in a fixed order with none listed twice: it
 * may list more than change, never fewer (every detail in a section for a layout
 * change without content, and the details at and under a path for `setProp` with
 * no value even when its starting value equals what is there and they stay), or
 * the error that applying it would give for a malformed operation or a node the
 * site does not have (`invalid-op`, `unknown-node`, `fault`). It reads the
 * operation exactly as `applyOp` does (a `ReadOperation` is used as it was
 * read, so `isWithinScope` and `applyOp` see the same operation) and never
 * throws; it does not check what only applying checks (a section's content,
 * places in a list, limits, ids in use).
 *
 * A move between pages touches both pages and the section in both places. A
 * removal touches what goes with the node: a page's sections and the details in
 * them, a section's details. A copy touches its page, the new section and the new
 * details, not the original. A new id is listed as the node it will be.
 */
export function touches(op: unknown, site: Site): Result<NodeRef[], OpError> {
  try {
    const read = readOp(op);
    if (!read.ok) return read;
    return touchesRead(read.value, site);
  } catch {
    return fail(faultError());
  }
}
