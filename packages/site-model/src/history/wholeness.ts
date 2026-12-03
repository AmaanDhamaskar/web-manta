// Whether a site is whole, checked as cheaply as is safe.
//
// `allInvariantProblems(after, registry, { since: before })` equals the full check
// only when `before` passed the full check against the same registry and `after`
// was made from it by `applyOp`. So the full check's answer for each site is
// remembered here, per registry object, and the check of what changed is used
// only for a site this package made from one remembered as whole against the
// same registry. A site this package has not seen (one read from disk, one from
// another registry) gets the full check first. What is remembered changes how
// long a check takes, never its answer: the two checks agree under that
// assumption, and the property test compares them after every transaction. A
// site is never changed after it is made (nothing in the package changes one,
// and callers must not), so an answer remembered for a site stays true of it.

import { allInvariantProblems, type InvariantPlace, type InvariantProblem } from "../invariants";
import type { BlockRegistry } from "../registry";
import type { Site } from "../schema/site";

/** The full check's answer for each site seen, per registry: complete, not cut at `maxInvariantProblems`. */
const remembered = new WeakMap<object, WeakMap<object, readonly InvariantProblem[]>>();

function memoFor(
  registry: BlockRegistry,
): WeakMap<object, readonly InvariantProblem[]> | undefined {
  if (typeof registry !== "object" || registry === null) return undefined;
  let memo = remembered.get(registry);
  if (memo === undefined) {
    memo = new WeakMap();
    remembered.set(registry, memo);
  }
  return memo;
}

function remember(site: Site, registry: BlockRegistry, problems: readonly InvariantProblem[]) {
  if (typeof site === "object" && site !== null) memoFor(registry)?.set(site, problems);
}

/** The full check's problems for a site, remembered per registry. */
export function problemsOf(site: Site, registry: BlockRegistry): readonly InvariantProblem[] {
  const memo = memoFor(registry);
  const known = typeof site === "object" && site !== null ? memo?.get(site) : undefined;
  if (known !== undefined) return known;
  const problems = allInvariantProblems(site, registry);
  remember(site, registry, problems);
  return problems;
}

/**
 * The problems of `after`, which this package made from `before` with `applyOp`:
 * the check of what changed when `before` is whole against `registry`, the full
 * check otherwise. The answer is remembered for `after`.
 */
export function problemsAfter(
  before: Site,
  after: Site,
  registry: BlockRegistry,
): readonly InvariantProblem[] {
  if (after === before) return problemsOf(before, registry);
  const problems =
    problemsOf(before, registry).length === 0
      ? allInvariantProblems(after, registry, { since: before })
      : allInvariantProblems(after, registry);
  remember(after, registry, problems);
  return problems;
}

/**
 * Whether a site cannot be read as a site at all, or its check failed: then no
 * operation may be applied to it (`applyOp` trusts the site it is given).
 */
export const unreadable = (problems: readonly InvariantProblem[]): boolean =>
  problems.some((problem) => problem.code === "invalid-site" || problem.code === "fault");

/**
 * Each place of each problem, as a key that does not change when nothing about
 * that problem changed: the problem's code, what it is missing, and the node it
 * is in (or, for a place in no node, its path). A field's path inside a section
 * is left out, so an entry moved inside a section that already had the problem
 * is not a new problem; places are counted instead, so a second link from the
 * same section to the same missing page is.
 */
function placeKeys(problem: InvariantProblem): string[] {
  const missing =
    problem.missing === undefined ? "" : `${problem.missing.kind}:${problem.missing.id}`;
  const places = problem.places.length > 0 ? problem.places : [problem];
  return places.map((place) => {
    const where =
      place.node === undefined ? JSON.stringify(place.path) : `${place.node.kind}:${place.node.id}`;
    return `${problem.code}|${missing}|${where}`;
  });
}

/** How many places each key has across a list of problems, of the places `keep` keeps (all by default). */
function placeCounts(
  problems: readonly InvariantProblem[],
  keep: (problem: InvariantProblem, index: number) => boolean = () => true,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const problem of problems) {
    placeKeys(problem).forEach((key, index) => {
      if (keep(problem, index)) counts.set(key, (counts.get(key) ?? 0) + 1);
    });
  }
  return counts;
}

/**
 * Problems that say a section does not fit its block, layout or place: its
 * content is then not looked at. (`invalid-section`, a value not shaped like a
 * section, cannot reach here: a site that has one fails `parseSite`.)
 */
const sectionCodes: ReadonlySet<InvariantProblem["code"]> = new Set([
  "unknown-block",
  "unknown-layout",
  "wrong-placement",
  "invalid-props",
]);

/** Problems found by looking into a section's content: its links and pictures. */
const contentCodes: ReadonlySet<InvariantProblem["code"]> = new Set([
  "broken-link",
  "link-to-shared",
  "missing-picture",
]);

/** What the check could not look into: page sections by id, and the shared slots by place. */
interface Unlooked {
  ids: Set<string>;
  slots: Set<string>;
  /** Page sections whose id another section uses too: how many use it, and the rank of each that does not fit. */
  twins: Map<string, { copies: number; ranks: Set<number> }>;
}

/** Where a page section is (`["pages", 1, "sections", 0]`), from a place in it. */
const sectionAt = (place: InvariantPlace): string => JSON.stringify(place.path.slice(0, 4));

/**
 * For each id that more than one section uses: where each of them is, in the
 * order the site lists sections (the header, the footer, then each page's from
 * top to bottom), which is the order an operation naming the id searches them in.
 */
function sharedIds(problems: readonly InvariantProblem[]): Map<string, string[]> {
  const copies = new Map<string, string[]>();
  for (const problem of problems) {
    if (problem.code !== "id-taken") continue;
    const sections = problem.places.filter((place) => place.node?.kind === "section");
    const id = sections[0]?.node?.id;
    if (id !== undefined) copies.set(id, sections.map(sectionAt));
  }
  return copies;
}

/**
 * The sections that do not fit, whose links and pictures the check could not
 * look at: the header or footer by its slot, so whatever section holds the slot
 * afterwards (a replacement has a new id) is covered; a page section by its id;
 * and a page section whose id another section uses too by its rank among the
 * sections using that id. An operation naming the id reaches the first of them,
 * so a fix that keeps the id lands on the same rank, while the other one (which
 * fits) keeps its own rank and stays counted, even when sections added or
 * removed above them move both on the page. The one way round it: a page moved
 * in the same change so that the other one takes the rank (see "A site that is
 * not whole" in docs/site-model.md).
 */
function unlooked(problems: readonly InvariantProblem[]): Unlooked {
  const ids = new Set<string>();
  const slots = new Set<string>();
  const twins = new Map<string, { copies: number; ranks: Set<number> }>();
  const copies = sharedIds(problems);
  for (const problem of problems) {
    if (!sectionCodes.has(problem.code)) continue;
    for (const place of problem.places.length > 0 ? problem.places : [problem]) {
      if (place.path[0] === "shared" && typeof place.path[1] === "string") {
        slots.add(place.path[1]);
        continue;
      }
      if (place.node?.kind !== "section") continue;
      const list = copies.get(place.node.id);
      if (list === undefined) {
        ids.add(place.node.id);
        continue;
      }
      const twin = twins.get(place.node.id) ?? { copies: list.length, ranks: new Set<number>() };
      twin.ranks.add(list.indexOf(sectionAt(place)));
      twins.set(place.node.id, twin);
    }
  }
  return { ids, slots, twins };
}

/**
 * Where, in the site after a change, the page sections that did not fit and
 * shared their id are: while as many sections use the id, the ones of the same
 * ranks (`places`); once only one does, that one if it is a page section
 * (`alone`, by id). When the number changed but more than one still uses the
 * id, none. A section using the id is taken away only by a change the owner
 * confirms can't be undone, since no operation can put it back while another
 * holds the id.
 */
function twinsAfter(
  twins: Unlooked["twins"],
  after: readonly InvariantProblem[],
): { places: Set<string>; alone: Set<string> } {
  const places = new Set<string>();
  const alone = new Set<string>();
  const now = sharedIds(after);
  for (const [id, { copies, ranks }] of twins) {
    const list = now.get(id);
    if (list === undefined) alone.add(id);
    else if (list.length === copies) {
      for (const rank of ranks) {
        const at = list[rank];
        if (at !== undefined) places.add(`${id}|${at}`);
      }
    }
  }
  return { places, alone };
}

/**
 * The problems of `after` that `before` did not have, from complete lists (the
 * full check uncut, `allInvariantProblems`): a problem is new when one of its
 * counted places (by `placeKeys`) has more counted places of its key after than
 * places before. One kind of place is neither counted nor counts towards its
 * key: a link or picture problem in a section that did not fit its block in
 * `before` (the header or footer by its slot, a page section by its id, or,
 * when another section uses that id too, by its rank among them: see
 * `unlooked`), since its content was not looked at then, so whatever it held
 * was there already (fixing such a section shows its links and pictures, and
 * their problems are then ordinary ones). Two sections sharing an id share
 * keys, so a link that a fix shows in one must not make the same link in the
 * other look new. A page section added under a new id is new content, checked
 * like any other. Only a site that had a section that did not fit is affected;
 * on a whole `before` nothing changes.
 */
export function addedProblems(
  before: readonly InvariantProblem[],
  after: readonly InvariantProblem[],
): InvariantProblem[] {
  const known = placeCounts(before);
  const hidden = unlooked(before);
  const twins = twinsAfter(hidden.twins, after);
  const counted = (problem: InvariantProblem, index: number): boolean => {
    if (!contentCodes.has(problem.code)) return true;
    const places = problem.places.length > 0 ? problem.places : [problem];
    const place = places[index];
    if (place === undefined) return true;
    if (place.path[0] === "shared" && hidden.slots.has(String(place.path[1]))) return false;
    if (place.node?.kind !== "section") return true;
    const id = place.node.id;
    if (hidden.ids.has(id)) return false;
    if (place.path[0] === "pages" && twins.alone.has(id)) return false;
    return !twins.places.has(`${id}|${sectionAt(place)}`);
  };
  const now = placeCounts(after, counted);
  return after.filter((problem) =>
    placeKeys(problem).some(
      (key, index) => counted(problem, index) && (now.get(key) ?? 0) > (known.get(key) ?? 0),
    ),
  );
}
