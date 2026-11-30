// A few words naming what an operation does, the way the interface names
// things ("removing the page “About us”"), for an error that says which
// operation of a transaction failed. Never an id, a property name or a code.

import type { BlockRegistry } from "../registry";
import { findPage, findSection, pageName, sectionName, slotName } from "../ops/locate";
import type { Op } from "../ops/schema";
import type { Site } from "../schema/site";

/** The section an operation names, by the interface's words, or plain words when the site does not have it. */
function sectionWords(site: Site, sectionId: string, registry: BlockRegistry): string {
  const found = findSection(site, sectionId);
  if (found === undefined) return "a section";
  try {
    return sectionName(found, registry);
  } catch {
    // A registry that throws is named without it.
    return "a section";
  }
}

function pageWords(site: Site, pageId: string): string {
  const found = findPage(site, pageId);
  return found === undefined ? "a page" : pageName(found.page);
}

/** What `op` does to `site`, in a few words that follow "couldn't be made: …". */
export function describeOp(op: Op, site: Site, registry: BlockRegistry): string {
  switch (op.type) {
    case "setSiteName":
      return "renaming the site";
    case "setSiteLanguage":
      return "changing the language of the site";
    case "setBrief":
      return "changing what you told us about your business";
    case "setBrand":
      return "changing the look";
    case "addPage":
      return `adding the page “${op.page.title}”`;
    case "removePage":
      return `removing ${pageWords(site, op.pageId)}`;
    case "movePage":
      return `moving ${pageWords(site, op.pageId)}`;
    case "updatePage":
      return `changing ${pageWords(site, op.pageId)}`;
    case "addSection":
      return `adding a section to ${pageWords(site, op.pageId)}`;
    case "removeSection":
      return `removing ${sectionWords(site, op.sectionId, registry)}`;
    case "moveSection":
      return `moving ${sectionWords(site, op.sectionId, registry)}`;
    case "duplicateSection":
      return `copying ${sectionWords(site, op.sectionId, registry)}`;
    case "setHidden":
      return `${op.hidden === true ? "hiding" : "showing"} ${sectionWords(site, op.sectionId, registry)}`;
    case "replaceShared":
      return `replacing ${slotName(op.slot)}`;
    case "addAsset":
      return `adding the picture “${op.asset.name}”`;
    case "removeAsset": {
      const asset = Object.hasOwn(site.assets, op.assetId) ? site.assets[op.assetId] : undefined;
      return asset === undefined ? "removing a picture" : `removing the picture “${asset.name}”`;
    }
    case "flagUnconfirmed":
      return `marking a detail to check in ${sectionWords(site, op.fact.sectionId, registry)}`;
    case "confirmFact":
      return "confirming a detail to check";
    case "setProp":
      return `changing ${sectionWords(site, op.sectionId, registry)}`;
    case "insertItem":
      return `adding an entry to ${sectionWords(site, op.sectionId, registry)}`;
    case "removeItem":
      return `removing an entry from ${sectionWords(site, op.sectionId, registry)}`;
    case "moveItem":
      return `moving an entry in ${sectionWords(site, op.sectionId, registry)}`;
    case "setLayout":
      return `changing the layout of ${sectionWords(site, op.sectionId, registry)}`;
  }
}

/** Words for an operation that could not be read, so nothing more is known about it. */
export const unreadableOpWords = "a change that couldn't be read";
