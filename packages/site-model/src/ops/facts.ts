// Keeping the details to check true as sections come and go: removing a section
// removes the details that point into it, and the inverse puts each back at the
// place in the list it had. The operations inside a section use the same two
// steps for a value that goes (every detail at or under its path); details that
// follow the entries of a list are moved by `shiftFacts` (content.ts).

import type { Site, UnconfirmedFact } from "../schema/site";
import type { Op } from "./schema";

/** A detail to check, and its place in the site's list. */
export interface PlacedFact {
  fact: UnconfirmedFact;
  index: number;
}

/**
 * A copy of `site` without the details for which `drop` is true, and those
 * details with the places they had, in list order. When none is dropped the
 * site is returned as it is.
 */
export function removeFactsWhere(
  site: Site,
  drop: (fact: UnconfirmedFact) => boolean,
): { site: Site; removed: PlacedFact[] } {
  const removed: PlacedFact[] = [];
  const kept: UnconfirmedFact[] = [];
  for (const [index, fact] of site.unconfirmed.entries()) {
    if (drop(fact)) removed.push({ fact, index });
    else kept.push(fact);
  }
  return removed.length === 0
    ? { site, removed }
    : { site: { ...site, unconfirmed: kept }, removed };
}

/**
 * The operations that put removed details back, each at the place it had. Applied
 * in order (lowest place first) to the list they were removed from, they give
 * back the list exactly: every place before the next one is already as it was.
 */
export const restoreFacts = (removed: readonly PlacedFact[]): Op[] =>
  removed.map(({ fact, index }) => ({ type: "flagUnconfirmed", fact, index }));
