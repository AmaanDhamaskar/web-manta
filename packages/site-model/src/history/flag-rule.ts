// Only the owner clears a flag. A detail to check goes with its value, so an AI
// could make a flag disappear while the value stays: remove a flagged entry and
// insert the same entry, switch a flagged field off and on, replace the list
// around it and put it back, change the layout there and back, remove the section
// and add it again. This rule refuses an AI's transaction that does so.
//
// The rule. Take every detail to check that was in the site before the
// transaction and was removed by any of its operations (even if a detail with
// the same id was flagged again later). The transaction is refused if, at its
// end, a value strictly equal to that detail's value is at a place that
//   - is in a section the transaction changed or added (not the same object as
//     before),
//   - follows the same field as the detail did (the same path, any position in
//     each list along it),
//   - has no detail to check on it or on anything holding it (the entry, the list), and
//   - was written by the transaction: its value was not simply there before. A
//     place's value was there before when the object holding it is the same
//     object the section held before (operations copy only the path to what they
//     change, and never put an object of the site, or of a read operation, at a
//     new place), or, for a place with no list position in its path, when the
//     section had a strictly equal value at the same path, with no detail on it.
//
// Every way round listed above writes the value again, as a new object or at a
// path whose holder was copied, so it is caught; a value the AI rewrote (no longer
// equal) or kept flagged is not. What it costs: an honest change is refused when
// the AI removes a flagged value for good and, in the same transaction, writes a
// strictly equal value into the same field of a section it changed (two menu
// entries at the same price, one removed and the other edited). The AI's repair
// loop can flag the value it wrote, which is what the harness should do with an
// invented value anyway. Across transactions it does nothing: an AI that removes
// a flagged value in one turn and writes it again in the next writes a new value,
// which the harness (M3) must flag as it flags anything the AI invents.
//
// It is cheap: nothing is looked at unless a detail that was there before was
// removed, and then only the sections the transaction changed, along one field.

import type { FactId } from "../ids";
import { getAtPath, type Path } from "../schema/path";
import { sameValue } from "../schema/same-value";
import type { Section, Site, UnconfirmedFact } from "../schema/site";

/** A flagged value the AI's transaction left without its flag. */
export interface RemovedFlag {
  /** The detail as it was before the transaction. */
  fact: UnconfirmedFact;
  /** Where the same value is now, unflagged. */
  sectionId: string;
  path: Path;
}

function sectionsById(site: Site): Map<string, Section> {
  const map = new Map<string, Section>();
  map.set(site.shared.header.id, site.shared.header);
  map.set(site.shared.footer.id, site.shared.footer);
  for (const page of site.pages) for (const section of page.sections) map.set(section.id, section);
  return map;
}

/** Every object and list inside a value, by identity. */
function objectsIn(value: unknown, into: Set<object> = new Set()): Set<object> {
  if (typeof value === "object" && value !== null && !into.has(value)) {
    into.add(value);
    for (const inner of Object.values(value)) objectsIn(inner, into);
  }
  return into;
}

/** The places in `root` that follow `shape`: the same keys, any position in each list. */
function placesAlong(
  root: unknown,
  shape: Path,
): { path: Path; holder: unknown; value: unknown }[] {
  let current: { path: Path; holder: unknown; value: unknown }[] = [
    { path: [], holder: undefined, value: root },
  ];
  for (const step of shape) {
    const next: typeof current = [];
    for (const place of current) {
      const value = place.value;
      if (typeof step === "number") {
        if (!Array.isArray(value)) continue;
        value.forEach((item: unknown, index) =>
          next.push({ path: [...place.path, index], holder: value, value: item }),
        );
      } else if (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value) &&
        Object.hasOwn(value, step)
      ) {
        next.push({
          path: [...place.path, step],
          holder: value,
          value: (value as Record<string, unknown>)[step],
        });
      }
    }
    current = next;
  }
  return current;
}

const placeKey = (sectionId: string, path: Path) => `${sectionId}\u0000${JSON.stringify(path)}`;

/**
 * The first detail to check (in the order the site listed them before) that the
 * AI's transaction from `before` to `after` removed while keeping its value, or
 * `undefined`. `removed` holds the ids of the details any of its operations
 * removed.
 */
export function removedFlag(
  before: Site,
  after: Site,
  removed: ReadonlySet<FactId>,
): RemovedFlag | undefined {
  if (removed.size === 0) return undefined;
  const gone = before.unconfirmed.filter((fact) => removed.has(fact.id));
  if (gone.length === 0) return undefined;
  const beforeSections = sectionsById(before);
  const afterSections = sectionsById(after);
  const changed = [...afterSections.values()].filter(
    (section) => beforeSections.get(section.id) !== section,
  );
  if (changed.length === 0) return undefined;
  const flaggedAfter = new Set(
    after.unconfirmed.map((fact) => placeKey(fact.sectionId, fact.path)),
  );
  const flaggedBefore = new Set(
    before.unconfirmed.map((fact) => placeKey(fact.sectionId, fact.path)),
  );
  const heldBefore = new Map<string, Set<object>>();
  const objectsBefore = (sectionId: string): Set<object> => {
    let set = heldBefore.get(sectionId);
    if (set === undefined) {
      set = objectsIn(beforeSections.get(sectionId)?.props);
      heldBefore.set(sectionId, set);
    }
    return set;
  };
  for (const fact of gone) {
    const was = beforeSections.get(fact.sectionId);
    if (was === undefined) continue;
    const value = getAtPath(was.props, fact.path);
    if (!value.found) continue;
    for (const section of changed) {
      for (const place of placesAlong(section.props, fact.path)) {
        if (!sameValue(place.value, value.value)) continue;
        // Flagged when a detail is on that place or on anything holding it (the entry, the list).
        if (
          place.path.some((_, end) =>
            flaggedAfter.has(placeKey(section.id, place.path.slice(0, end + 1))),
          )
        ) {
          continue;
        }
        const holder = place.path.length === 0 ? undefined : place.holder;
        if (
          typeof holder === "object" &&
          holder !== null &&
          objectsBefore(section.id).has(holder)
        ) {
          continue;
        }
        const old = beforeSections.get(section.id);
        if (
          old !== undefined &&
          place.path.every((step) => typeof step === "string") &&
          !flaggedBefore.has(placeKey(section.id, place.path))
        ) {
          const previous = getAtPath(old.props, place.path);
          if (previous.found && sameValue(previous.value, value.value)) continue;
        }
        return { fact, sectionId: section.id, path: place.path };
      }
    }
  }
  return undefined;
}
