// Pictures and details to check.
//
// Removing a picture that sections still show is left to the invariants: the
// same change may point those sections at another picture first or afterwards.

import type { Asset } from "../schema/asset";
import { limits } from "../schema/limits";
import { hasPath } from "../schema/path";
import { ok } from "../schema/result";
import { refuse, unknownNode } from "./errors";
import { findSection, inserted, removed } from "./locate";
import type { OpHandler } from "./types";

export const addAsset: OpHandler<"addAsset"> = (site, op) => {
  const { asset } = op;
  if (Object.hasOwn(site.assets, asset.id)) {
    return refuse(
      "id-taken",
      "This picture clashed with one already in your site, so it wasn't added. Try adding it again.",
      ["asset", "id"],
      { kind: "asset", id: asset.id },
    );
  }
  if (Object.keys(site.assets).length >= limits.assets) {
    return refuse(
      "limit-reached",
      `Your site already has ${limits.assets} pictures, the most it can hold. Remove a picture you don't use before adding another.`,
    );
  }
  return ok({
    site: { ...site, assets: { ...site.assets, [asset.id]: asset } },
    inverse: [{ type: "removeAsset", assetId: asset.id }],
  });
};

export const removeAsset: OpHandler<"removeAsset"> = (site, op) => {
  if (!Object.hasOwn(site.assets, op.assetId)) {
    return unknownNode("asset", op.assetId, ["assetId"]);
  }
  const asset = site.assets[op.assetId] as Asset;
  const assets = { ...site.assets };
  // The copy is this function's own: deleting from it changes nothing given.
  Reflect.deleteProperty(assets, op.assetId);
  return ok({
    site: { ...site, assets },
    inverse: [{ type: "addAsset", asset }],
  });
};

const factCount = (count: number) => (count === 1 ? "1 entry" : `${count} entries`);

/**
 * Marks something in a section as a detail to check: the section must be in the
 * site and the path must lead to a value in its properties.
 */
export const flagUnconfirmed: OpHandler<"flagUnconfirmed"> = (site, op) => {
  const { fact } = op;
  if (site.unconfirmed.some((existing) => existing.id === fact.id)) {
    return refuse(
      "id-taken",
      "This detail to check clashed with one already in your site, so it wasn't added. Try again.",
      ["fact", "id"],
      { kind: "fact", id: fact.id },
    );
  }
  const found = findSection(site, fact.sectionId);
  if (!found) {
    return unknownNode("section", fact.sectionId, ["fact", "sectionId"]);
  }
  if (!hasPath(found.section.props, fact.path)) {
    return refuse(
      "unknown-node",
      "The part of the section this detail is about isn't there any more. Choose something in the section and try again.",
      ["fact", "path"],
      { kind: "section", id: fact.sectionId },
    );
  }
  if (site.unconfirmed.length >= limits.unconfirmed) {
    return refuse(
      "limit-reached",
      `Your site already has ${limits.unconfirmed} details to check, the most it can hold. Confirm some before adding more.`,
    );
  }
  const index = op.index ?? site.unconfirmed.length;
  if (index > site.unconfirmed.length) {
    return refuse(
      "out-of-range",
      `The list of details to check has ${factCount(site.unconfirmed.length)}, so there's no such place in it. Choose a place from the start of the list to the end.`,
      ["index"],
    );
  }
  return ok({
    site: { ...site, unconfirmed: inserted(site.unconfirmed, index, fact) },
    inverse: [{ type: "confirmFact", factId: fact.id }],
  });
};

/** Clears a detail to check. The inverse puts it back at the same place in the list. */
export const confirmFact: OpHandler<"confirmFact"> = (site, op) => {
  const index = site.unconfirmed.findIndex((fact) => fact.id === op.factId);
  const fact = site.unconfirmed[index];
  if (fact === undefined) {
    return unknownNode("fact", op.factId, ["factId"]);
  }
  return ok({
    site: { ...site, unconfirmed: removed(site.unconfirmed, index) },
    inverse: [{ type: "flagUnconfirmed", fact, index }],
  });
};
