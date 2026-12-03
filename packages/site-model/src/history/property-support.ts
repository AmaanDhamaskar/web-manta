// The engine of the history's property test (`property-1.test.ts` to `property-4.test.ts`), kept apart
// from the test runner and from fast-check so it is an ordinary package file:
// fast-check generates plain choices (`StepChoice`), and `runSteps` turns each
// one into a transaction from the site as it stands, applies it, and checks the
// result against a simple model, a stack of sites. Nothing outside the tests
// uses it.
//
// Each choice is read against the current site (model-based): a kind of
// operation and a few numbers that pick what it acts on, so every operation is
// meant to be valid where it is applied. Removals bring the fixes they need
// (links and pictures that would point nowhere are changed in the same
// transaction). A transaction that is refused anyway is checked to have changed
// nothing, and a plain rename is made instead, so every step makes one change.

import type { FactId } from "../ids";
import { allInvariantProblems, checkInvariants } from "../invariants";
import { applyOp } from "../ops/apply";
import { opTypes, type Op } from "../ops/schema";
import { allSections, freezeDeep, plainSentenceProblems } from "../ops/test-support";
import type { BlockRegistry } from "../registry";
import type { Path } from "../schema/path";
import { sameValue } from "../schema/same-value";
import type { Section, Site, UnconfirmedFact } from "../schema/site";
import { historyCursor, redo, replayTransaction, undo } from "./log";
import { parseTransaction, type Transaction, type TransactionInput, type Version } from "./schema";
import { applyTransaction } from "./transaction";
import { addedProblems } from "./wholeness";
import { makeBakerySite, makeMinimalSite } from "../fixtures";
import { addOperation, closeTransaction, openTransaction, stopTransaction } from "./open";
import { transactionError, type TransactionError } from "./errors";
import { fail, ok, type Result } from "../schema/result";
import { createVersion, restoreVersion } from "./versions";

/** One operation to make: what kind, and numbers that choose what it acts on. */
export interface OpChoice {
  kind: number;
  a: number;
  b: number;
  c: number;
}

/** One step: a transaction of one or more operations, by the owner or the AI, then perhaps an undo, a redo or a version. */
export interface StepChoice {
  ops: OpChoice[];
  ai: boolean;
  then: number;
}

/** What the choices reached, across runs. */
export interface Tally {
  /** Accepted operations, by type (an owner's added `confirmFact` included). */
  ops: Record<string, number>;
  changes: number;
  refused: Record<string, number>;
  undos: number;
  redos: number;
  restores: number;
  versions: number;
  dodgesRefused: number;
  dodgesByOwner: number;
  ownerClears: number;
  comparisons: number;
  withProblems: number;
  recorded: number;
  replays: number;
  stops: number;
  rolledBack: number;
  runs: number;
}

export const newTally = (): Tally => ({
  ops: {},
  changes: 0,
  refused: {},
  undos: 0,
  redos: 0,
  restores: 0,
  versions: 0,
  dodgesRefused: 0,
  dodgesByOwner: 0,
  ownerClears: 0,
  comparisons: 0,
  withProblems: 0,
  recorded: 0,
  replays: 0,
  stops: 0,
  rolledBack: 0,
  runs: 0,
});

/** Transactions in each run (each step is one; undos, redos and versions come on top). */
export const stepsPerRun = 200;

/** The property test is split into this many files, so they run side by side. */
export const parts = 4;

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;

/**
 * Runs for one part: `HISTORY_RUNS` (1,000 when not set) shared between the
 * parts, the first parts taking any remainder.
 */
export function partRuns(part: number): number {
  return runsFor(env?.HISTORY_RUNS, part);
}

/** Runs for one part from a total as written on the command line; below one run a part, refused. */
export function runsFor(written: string | undefined, part: number): number {
  const total = Number(written ?? "1000");
  if (!Number.isInteger(total) || total < parts) {
    throw new Error(
      `HISTORY_RUNS must be a whole number of at least ${parts}, one run for each of the ${parts} parts; it is "${written ?? ""}".`,
    );
  }
  return Math.floor(total / parts) + (part <= total % parts ? 1 : 0);
}

/**
 * The sites runs start from, by number: the bakery (0–2) and the minimal site
 * (3–5), whole; then the bakery with a link to a page it does not have (6), a
 * detail to check about something not there (7), two details about one place
 * (8), and a detail about a section the site does not have (9), as a damaged
 * file might hold them. Runs from sites with problems cost about three times as
 * much (every check after them is the full one), so they are four in ten.
 */
export const startCount = 10;

export function startSite(n: number): Site {
  const which = n % startCount;
  const site = which >= 3 && which <= 5 ? makeMinimalSite() : makeBakerySite();
  const facts = site.unconfirmed as unknown[];
  switch (which) {
    case 6:
      (site.pages[0]?.sections[0]?.props as Record<string, unknown>).action = {
        label: "Old page",
        to: { kind: "page", pageId: "pg_gone" },
      };
      break;
    case 7:
      // A detail about something not there (the Christmas section has no entries).
      facts.push({
        id: "fact_dangling",
        sectionId: "sec_homexmas",
        path: ["items", 0, "title"],
        reason: "A guess.",
      });
      break;
    case 8:
      // Two details about the loaf's price.
      facts.push({
        id: "fact_twice",
        sectionId: "sec_menubread",
        path: ["items", 0, "price"],
        reason: "Twice.",
      });
      break;
    case 9:
      // A detail about a section the site does not have.
      facts.push({
        id: "fact_ghost",
        sectionId: "sec_nothere",
        path: ["heading"],
        reason: "Gone.",
      });
      break;
  }
  return site;
}

/** The seed for one part: from `HISTORY_SEED` to replay a reported failure, otherwise fast-check's own. */
export function partSeed(): number | undefined {
  const seed = env?.HISTORY_SEED;
  return seed === undefined ? undefined : Number(seed);
}

/** How often the costlier checks run in the property test. */
export const defaultCadence: Cadence = { compare: 8, determinism: 25 };

/** What a part's runs should have reached; empty when they did. */
export function tallyProblems(tally: Tally, runs: number): string[] {
  const problems: string[] = [];
  const want = (ok: boolean, what: string) => {
    if (!ok) problems.push(what);
  };
  want(tally.runs === runs, `ran ${tally.runs} of ${runs}`);
  want(tally.changes === runs * stepsPerRun, `made ${tally.changes} changes`);
  want(
    tally.replays === tally.recorded,
    `replayed ${tally.replays} of ${tally.recorded} logged transactions`,
  );
  // What a few runs cannot be expected to reach is asked of 25 runs or more.
  if (runs < 25) return problems;
  want(
    tally.withProblems >= runs / 4,
    `started ${tally.withProblems} runs from sites with problems`,
  );
  want(tally.refused["would-not-undo"] !== undefined, "refused no change that couldn't be undone");
  const least = Math.max(1, Math.floor(runs / 25));
  for (const type of opTypes) {
    want((tally.ops[type] ?? 0) >= least, `applied ${type} ${tally.ops[type] ?? 0} times`);
  }
  want(tally.undos >= runs * stepsPerRun, `undid ${tally.undos} times`);
  want(tally.redos >= runs * 5, `redid ${tally.redos} times`);
  want(tally.restores >= runs, `brought back ${tally.restores} versions`);
  want(tally.stops >= runs, `stopped ${tally.stops} transactions`);
  want(
    tally.dodgesRefused >= runs,
    `refused ${tally.dodgesRefused} ways round the rule about flags`,
  );
  want(tally.dodgesByOwner >= runs, `accepted ${tally.dodgesByOwner} of them from the owner`);
  want(tally.ownerClears >= runs, `cleared flags in ${tally.ownerClears} owner's edits`);
  // Compared after whole sites only: at least the whole runs' share.
  want(
    tally.comparisons >=
      Math.floor(((runs - tally.withProblems) * stepsPerRun) / defaultCadence.compare / 2),
    `compared the checks ${tally.comparisons} times`,
  );
  return problems;
}

/** How often the costlier checks run: every `n`th transaction (1 for all). */
export interface Cadence {
  /** The full check against the check of what changed, at the end of a transaction's operations. */
  compare: number;
  /** The same transaction applied twice; the stored transaction read back and replayed. */
  determinism: number;
}

const kinds = [
  "setProp",
  "setProp",
  "setProp",
  "setPropOptional",
  "insertItem",
  "insertItem",
  "removeItem",
  "moveItem",
  "setLayout",
  "flagUnconfirmed",
  "flagUnconfirmed",
  "confirmFact",
  "editFlagged",
  "dodge",
  "dodge",
  "setSiteName",
  "setSiteLanguage",
  "setBrief",
  "setBrand",
  "addPage",
  "removePage",
  "movePage",
  "updatePage",
  "addSection",
  "addSection",
  "removeSection",
  "moveSection",
  "duplicateSection",
  "setHidden",
  "replaceShared",
  "addAsset",
  "removeAsset",
] as const;
type Kind = (typeof kinds)[number];

export const kindCount = kinds.length;

const pick = <T>(list: readonly T[], n: number): T => list[n % list.length] as T;

/** Every path in a value, the value itself included. */
function pathsIn(value: unknown, prefix: Path = [], out: Path[] = []): Path[] {
  out.push(prefix);
  if (prefix.length >= 15) return out;
  if (Array.isArray(value)) value.forEach((item, index) => pathsIn(item, [...prefix, index], out));
  else if (typeof value === "object" && value !== null) {
    for (const [name, inner] of Object.entries(value)) pathsIn(inner, [...prefix, name], out);
  }
  return out;
}

/** The value at a path, or `undefined` where the path leads nowhere (a detail about nothing). */
function valueAt(root: unknown, path: Path): unknown {
  let current = root;
  for (const step of path) {
    if (typeof current !== "object" || current === null || !Object.hasOwn(current, step)) {
      return undefined;
    }
    current = (current as Record<string | number, unknown>)[step];
  }
  return current;
}

const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Ids, names and times made in order within one run. */
class Counter {
  n = 0;
  next(prefix: string): string {
    this.n += 1;
    return `${prefix}_g${this.n}`;
  }
  time(): string {
    this.n += 1;
    const seconds = this.n % 60;
    const minutes = Math.floor(this.n / 60) % 60;
    const hours = Math.floor(this.n / 3600) % 24;
    const two = (value: number) => String(value).padStart(2, "0");
    return `2026-11-30T${two(hours)}:${two(minutes)}:${two(seconds)}.000Z`;
  }
}

const pageSectionsOf = (site: Site): Section[] => site.pages.flatMap((page) => page.sections);

function randomLink(site: Site, n: number): unknown {
  const sections = pageSectionsOf(site);
  switch (n % 6) {
    case 0:
    case 1:
      return { label: "A page", to: { kind: "page", pageId: pick(site.pages, n >> 3).id } };
    case 2:
      return sections.length > 0
        ? { label: "A section", to: { kind: "section", sectionId: pick(sections, n >> 3).id } }
        : { label: "Call", to: { kind: "phone", number: "0113 496 0000" } };
    case 3:
      return { label: "Call", to: { kind: "phone", number: "0113 496 0000" } };
    case 4:
      return { label: "Write", to: { kind: "email", address: "hello@example.com" } };
    default:
      return { label: "Read", to: { kind: "url", href: "https://example.com/read" } };
  }
}

function randomPicture(site: Site, n: number): unknown {
  const assets = Object.keys(site.assets);
  switch (n % 4) {
    case 0:
      return assets.length > 0 ? { assetId: pick(assets, n >> 2), alt: "A photo" } : { alt: "" };
    case 1:
      return { alt: "", decorative: true };
    case 2:
      return { alt: "A described picture", wanted: "A photo of the shop" };
    default:
      return { alt: "" };
  }
}

function showcase(site: Site, id: string, n: number): Section {
  const shared = {
    heading: `Heading ${n % 1000}`,
    body: n % 3 === 0 ? "" : "Some words.",
    picture: randomPicture(site, n >> 2),
    style: { spacing: pick(["tight", "normal", "airy"], n >> 4), highlight: n % 2 === 0 },
    ...(n % 5 === 0 ? {} : { action: randomLink(site, n >> 5) }),
  };
  return (
    n % 2 === 0
      ? {
          id,
          block: "test-showcase",
          layout: "stacked",
          props: {
            ...shared,
            items: [{ title: "An item", detail: "", price: n % 50, tags: ["New"] }],
          },
        }
      : {
          id,
          block: "test-showcase",
          layout: "split",
          props: { ...shared, side: pick(["left", "right"], n >> 6) },
        }
  ) as Section;
}

const textKeys = new Set([
  "heading",
  "body",
  "alt",
  "wanted",
  "title",
  "detail",
  "label",
  "siteTitle",
  "note",
]);
const optionalKeys = new Set(["action", "contact", "messagesTo", "bookingPage", "price", "wanted"]);

/** A `setProp` for a path of a section, by what the path is. */
function setPropAt(site: Site, section: Section, path: Path, n: number): Op {
  const last = path.at(-1);
  const parent = path.at(-2);
  const current = valueAt(section.props, path);
  const base = { type: "setProp" as const, sectionId: section.id, path };
  if (typeof last === "string" && textKeys.has(last)) {
    return { ...base, value: `${last === "label" ? "Go" : "Words"} ${n % 1000}` };
  }
  if (last === "price") return n % 4 === 0 ? { ...base, value: null } : { ...base, value: n % 90 };
  if (last === "highlight") return { ...base, value: current !== true };
  if (last === "spacing") return { ...base, value: pick(["tight", "normal", "airy"], n) };
  if (last === "side") return { ...base, value: pick(["left", "right"], n) };
  if (last === "action" || last === "contact") {
    return n % 4 === 0 ? { ...base, value: null } : { ...base, value: randomLink(site, n >> 2) };
  }
  if (last === "picture") return { ...base, value: randomPicture(site, n) };
  if (last === "messagesTo" || last === "bookingPage") {
    return n % 2 === 0 ? { ...base, value: null } : base;
  }
  if (typeof last === "number" && parent === "tags") return { ...base, value: `Tag ${n % 100}` };
  if (typeof last === "number" && parent === "menu") {
    return { ...base, value: randomLink(site, n) };
  }
  if (typeof last === "number" && parent === "items") return base; // the list's starting entry
  if (Array.isArray(current)) {
    const copy = json(current);
    return { ...base, value: n % 3 === 0 ? copy.slice(1) : copy.reverse() };
  }
  // Anything else is written as it is: a write of the same value.
  return current === undefined ? base : { ...base, value: json(current) };
}

/** The lists in a section's content. */
const listsIn = (section: Section): Path[] =>
  pathsIn(section.props).filter((path) => Array.isArray(valueAt(section.props, path)));

/** The links in a value that lead to a page or a section, by shape, with their paths. */
function linksIn(
  value: unknown,
  prefix: Path = [],
  out: { path: Path; link: Record<string, unknown> }[] = [],
) {
  if (Array.isArray(value)) value.forEach((item, index) => linksIn(item, [...prefix, index], out));
  else if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    const to = record.to as Record<string, unknown> | undefined;
    if (typeof record.label === "string" && to !== undefined && typeof to === "object") {
      out.push({ path: prefix, link: record });
      return out;
    }
    for (const [name, inner] of Object.entries(record)) linksIn(inner, [...prefix, name], out);
  }
  return out;
}

/** Changes every link that leads to one of `ids` into a link to a web address, in every section except those in `skip`. */
function fixLinks(site: Site, ids: ReadonlySet<string>, skip: ReadonlySet<string>): Op[] {
  const ops: Op[] = [];
  for (const section of allSections(site)) {
    if (skip.has(section.id)) continue;
    for (const { path, link } of linksIn(section.props)) {
      const to = link.to as Record<string, unknown>;
      const target =
        to.kind === "page" ? to.pageId : to.kind === "section" ? to.sectionId : undefined;
      if (typeof target === "string" && ids.has(target)) {
        ops.push({
          type: "setProp",
          sectionId: section.id,
          path,
          value: { label: link.label, to: { kind: "url", href: "https://example.com/moved" } },
        });
      }
    }
  }
  return ops;
}

/** Changes every picture that shows `assetId` into one without a file. */
function fixPictures(site: Site, assetId: string): Op[] {
  const ops: Op[] = [];
  for (const section of allSections(site)) {
    for (const path of pathsIn(section.props)) {
      const value = valueAt(section.props, path) as Record<string, unknown> | undefined;
      if (typeof value === "object" && value !== null && value.assetId === assetId) {
        ops.push({ type: "setProp", sectionId: section.id, path, value: { alt: "" } });
      }
    }
  }
  return ops;
}

const factAt = (site: Site, sectionId: string, path: Path): UnconfirmedFact | undefined =>
  site.unconfirmed.find((fact) => fact.sectionId === sectionId && sameValue(fact.path, path));

/** What one choice makes: operations, and whether they are a way round the rule about flags. */
interface Made {
  ops: Op[];
  dodge?: boolean;
}

function make(site: Site, choice: OpChoice, ai: boolean, ids: Counter): Made {
  const kind: Kind = pick(kinds, choice.kind);
  const { a, b, c } = choice;
  const sections = allSections(site);
  const pageSections = pageSectionsOf(site);
  const section = pick(sections, a);
  switch (kind) {
    case "setProp": {
      const paths = pathsIn(section.props).slice(1);
      return { ops: [setPropAt(site, section, pick(paths, b), c)] };
    }
    case "setPropOptional": {
      const optional = pathsIn(section.props)
        .slice(1)
        .filter((path) => optionalKeys.has(String(path.at(-1))));
      const paths: Path[] =
        section.block === "test-showcase"
          ? [["action"], ["picture", "wanted"], ...optional]
          : section.block === "test-baseboard"
            ? [["contact"], ["messagesTo"], ["bookingPage"]]
            : [];
      if (paths.length === 0) return { ops: [{ type: "setSiteName", name: `Site ${c % 100}` }] };
      const path = pick(paths, b);
      return {
        ops: [
          c % 3 === 0
            ? { type: "setProp", sectionId: section.id, path, value: null }
            : { type: "setProp", sectionId: section.id, path },
        ],
      };
    }
    case "insertItem": {
      const lists = listsIn(section);
      if (lists.length === 0) return make(site, { ...choice, kind: 0 }, ai, ids);
      const path = pick(lists, b);
      const list = valueAt(section.props, path) as unknown[];
      const op: Op = {
        type: "insertItem",
        sectionId: section.id,
        path,
        index: c % (list.length + 1),
      };
      if (list.length > 0 && c % 3 === 0) op.value = json(pick(list, c >> 2));
      return { ops: [op] };
    }
    case "removeItem":
    case "moveItem": {
      const lists = listsIn(section).filter(
        (path) => (valueAt(section.props, path) as unknown[]).length > 0,
      );
      if (lists.length === 0) return make(site, { ...choice, kind: 4 }, ai, ids);
      const path = pick(lists, b);
      const length = (valueAt(section.props, path) as unknown[]).length;
      if (kind === "removeItem") {
        return { ops: [{ type: "removeItem", sectionId: section.id, path, index: c % length }] };
      }
      return {
        ops: [
          {
            type: "moveItem",
            sectionId: section.id,
            path,
            from: c % length,
            to: (c >> 4) % length,
          },
        ],
      };
    }
    case "setLayout": {
      const showcases = pageSections.filter((each) => each.block === "test-showcase");
      if (showcases.length === 0) return { ops: [{ type: "setSiteName", name: "Renamed" }] };
      const target = pick(showcases, a);
      const layout = target.layout === "split" ? "stacked" : "split";
      const same = showcases.filter((each) => each.layout === layout);
      if (same.length > 0 && b % 3 === 0) {
        return {
          ops: [
            { type: "setLayout", sectionId: target.id, layout, props: json(pick(same, c).props) },
          ],
        };
      }
      return { ops: [{ type: "setLayout", sectionId: target.id, layout }] };
    }
    case "flagUnconfirmed": {
      if (site.unconfirmed.length >= 12) return make(site, { ...choice, kind: 11 }, ai, ids);
      const paths = pathsIn(section.props)
        .slice(1)
        .filter((path) => factAt(site, section.id, path) === undefined);
      if (paths.length === 0) return { ops: [{ type: "setSiteName", name: "Renamed" }] };
      const op: Op = {
        type: "flagUnconfirmed",
        fact: {
          id: ids.next("fact") as FactId,
          sectionId: section.id,
          path: pick(paths, b),
          reason: `The brief didn't say, so the AI guessed ${c % 100}.`,
        },
      };
      if (c % 2 === 0) op.index = (c >> 1) % (site.unconfirmed.length + 1);
      return { ops: [op] };
    }
    case "confirmFact": {
      if (ai && site.unconfirmed.length >= 12) {
        return { ops: [{ type: "setSiteName", name: "Renamed" }] };
      }
      if (site.unconfirmed.length === 0 || ai) {
        return make(site, { ...choice, kind: 9 }, ai, ids);
      }
      return { ops: [{ type: "confirmFact", factId: pick(site.unconfirmed, a).id }] };
    }
    case "editFlagged": {
      // A write over flagged text (or above it): the owner's clears it, the AI's keeps it.
      if (site.unconfirmed.length === 0) return make(site, { ...choice, kind: 9 }, ai, ids);
      const fact = pick(site.unconfirmed, a);
      const found = sections.find((each) => each.id === fact.sectionId);
      if (found === undefined) return { ops: [{ type: "setSiteName", name: "Renamed" }] };
      const path = b % 4 === 0 && fact.path.length > 1 ? fact.path.slice(0, -1) : fact.path;
      return { ops: [setPropAt(site, found, path, c)] };
    }
    case "dodge":
      return dodge(site, choice, ids);
    case "setSiteName":
      return { ops: [{ type: "setSiteName", name: `Site ${a % 1000}` }] };
    case "setSiteLanguage":
      return { ops: [{ type: "setSiteLanguage", language: pick(["en", "en-GB", "cy", "fr"], a) }] };
    case "setBrief":
      return {
        ops: [
          {
            type: "setBrief",
            patch: pick(
              [
                { tone: "Calm" },
                { location: null },
                { location: "Leeds" },
                { goals: ["calls"] },
                { audience: null, businessType: "bakery" },
              ],
              a,
            ),
          },
        ],
      };
    case "setBrand":
      if (ai && site.brand.locked) return { ops: [{ type: "setSiteName", name: "Renamed" }] };
      return {
        ops: [
          {
            type: "setBrand",
            patch: pick(
              [
                { radius: pick(["none", "small", "large"], b) },
                { type: { heading: pick(["test-serif", "test-sans"], b) } },
                { color: { accent: pick(["#d9a441", "#123456"], b) } },
                ...(ai ? [] : [{ locked: b % 2 === 0 }]),
              ],
              a,
            ),
          },
        ],
      };
    case "addPage": {
      if (site.pages.length >= 7) return make(site, { ...choice, kind: 20 }, ai, ids);
      const id = ids.next("pg");
      const sectionsToAdd = Array.from({ length: b % 3 }, (_, index) =>
        showcase(site, ids.next("sec"), c + index),
      );
      return {
        ops: [
          {
            type: "addPage",
            page: {
              id,
              slug: id.replace("_", "-"),
              title: `Page ${a % 100}`,
              description: "",
              sections: sectionsToAdd,
            },
            index: c % (site.pages.length + 1),
          } as Op,
        ],
      };
    }
    case "removePage": {
      const removable = site.pages.filter((page) => page.slug !== "");
      if (removable.length === 0 || site.pages.length <= 2) {
        return make(site, { ...choice, kind: 19 }, ai, ids);
      }
      const page = pick(removable, a);
      const gone = new Set<string>([page.id, ...page.sections.map((each) => each.id)]);
      return {
        ops: [
          ...fixLinks(site, gone, new Set(page.sections.map((each) => each.id))),
          { type: "removePage", pageId: page.id },
        ],
      };
    }
    case "movePage": {
      const page = pick(site.pages, a);
      return { ops: [{ type: "movePage", pageId: page.id, index: b % site.pages.length }] };
    }
    case "updatePage": {
      const page = pick(site.pages, a);
      if (page.slug !== "" && b % 3 === 0) {
        return {
          ops: [{ type: "updatePage", pageId: page.id, patch: { slug: `${page.slug}-x` } }],
        };
      }
      return {
        ops: [
          {
            type: "updatePage",
            pageId: page.id,
            patch: b % 2 === 0 ? { title: `Title ${c % 100}` } : { description: `About ${c % 10}` },
          },
        ],
      };
    }
    case "addSection": {
      const page = pick(site.pages, a);
      if (page.sections.length >= 6) return make(site, { ...choice, kind: 25 }, ai, ids);
      return {
        ops: [
          {
            type: "addSection",
            pageId: page.id,
            section: showcase(site, ids.next("sec"), c),
            index: b % (page.sections.length + 1),
          },
        ],
      };
    }
    case "removeSection": {
      if (pageSections.length === 0) return make(site, { ...choice, kind: 23 }, ai, ids);
      const target = pick(pageSections, a);
      return {
        ops: [
          ...fixLinks(site, new Set([target.id]), new Set([target.id])),
          { type: "removeSection", sectionId: target.id },
        ],
      };
    }
    case "moveSection": {
      if (pageSections.length === 0) return make(site, { ...choice, kind: 23 }, ai, ids);
      const target = pick(pageSections, a);
      const page = pick(site.pages, b);
      const count = page.sections.length + (page.sections.includes(target) ? 0 : 1);
      if (count > 6) return { ops: [{ type: "setSiteName", name: "Renamed" }] };
      return {
        ops: [{ type: "moveSection", sectionId: target.id, toPageId: page.id, index: c % count }],
      };
    }
    case "duplicateSection": {
      if (pageSections.length === 0) return make(site, { ...choice, kind: 23 }, ai, ids);
      const target = pick(pageSections, a);
      const page = site.pages.find((each) => each.sections.includes(target));
      if (page === undefined || page.sections.length >= 6) {
        return make(site, { ...choice, kind: 25 }, ai, ids);
      }
      const facts = site.unconfirmed.filter((fact) => fact.sectionId === target.id);
      if (site.unconfirmed.length + facts.length > 16) {
        return { ops: [{ type: "setSiteName", name: "Renamed" }] };
      }
      return {
        ops: [
          {
            type: "duplicateSection",
            sectionId: target.id,
            newSectionId: ids.next("sec") as Section["id"],
            newFactIds: facts.map(() => ids.next("fact") as FactId),
          },
        ],
      };
    }
    case "setHidden":
      return {
        ops: [{ type: "setHidden", sectionId: section.id, hidden: pick([true, false, null], b) }],
      };
    case "replaceShared":
      return {
        ops: [
          a % 2 === 0
            ? {
                type: "replaceShared",
                slot: "header",
                section: {
                  id: ids.next("sec"),
                  block: "test-masthead",
                  layout: "bar",
                  props: {
                    siteTitle: `Name ${b % 100}`,
                    menu: site.pages.slice(0, 4).map((page) => ({
                      label: page.title,
                      to: { kind: "page", pageId: page.id },
                    })),
                  },
                },
              }
            : {
                type: "replaceShared",
                slot: "footer",
                section: {
                  id: ids.next("sec"),
                  block: "test-baseboard",
                  layout: "plain",
                  props: { note: `A note ${b % 100}`, contact: randomLink(site, c) },
                },
              },
        ] as Op[],
      };
    case "addAsset": {
      if (Object.keys(site.assets).length >= 4) return make(site, { ...choice, kind: 31 }, ai, ids);
      const id = ids.next("ast");
      return {
        ops: [
          {
            type: "addAsset",
            asset: {
              id,
              hash: "ab".repeat(32),
              type: "image/png",
              width: 10 + (a % 100),
              height: 10,
              bytes: 100,
              name: `photo-${a % 100}.png`,
            },
          } as Op,
        ],
      };
    }
    case "removeAsset": {
      const assets = Object.keys(site.assets);
      if (assets.length === 0) return make(site, { ...choice, kind: 30 }, ai, ids);
      const assetId = pick(assets, a);
      return {
        ops: [...fixPictures(site, assetId), { type: "removeAsset", assetId } as Op],
      };
    }
  }
}

/**
 * A way round the rule about flags: a flagged value removed and written again in
 * the same transaction (an entry removed and inserted, an optional field switched
 * off and on, the list around it replaced and put back, the section removed and
 * added again, the layout changed there and back).
 */
function dodge(site: Site, choice: OpChoice, ids: Counter): Made {
  const facts = site.unconfirmed;
  if (facts.length === 0) return make(site, { ...choice, kind: 9 }, false, ids);
  const fact = pick(facts, choice.a);
  const found = allSections(site).find((each) => each.id === fact.sectionId);
  if (found === undefined) return { ops: [{ type: "setSiteName", name: "Renamed" }] };
  const props = found.props;
  const at = valueAt(props, fact.path);
  if (at === undefined) return { ops: [{ type: "setSiteName", name: "Renamed" }] };
  const value = json(at);
  const listAt = fact.path.findIndex((step) => typeof step === "number");
  const ways: (() => Op[] | undefined)[] = [
    // An entry removed and inserted again.
    () => {
      if (listAt < 0) return undefined;
      const path = fact.path.slice(0, listAt);
      const index = fact.path[listAt] as number;
      const entry = json(valueAt(props, [...path, index]));
      return [
        { type: "removeItem", sectionId: found.id, path, index },
        { type: "insertItem", sectionId: found.id, path, index, value: entry },
      ];
    },
    // An optional field switched off and on again.
    () => {
      if (!optionalKeys.has(String(fact.path.at(-1)))) return undefined;
      return [
        { type: "setProp", sectionId: found.id, path: fact.path, value: null },
        { type: "setProp", sectionId: found.id, path: fact.path, value },
      ];
    },
    // The value around it replaced, then put back.
    () => {
      if (fact.path.length < 2) return undefined;
      const parent = fact.path.slice(0, 1);
      const old = json(valueAt(props, parent));
      const emptied = Array.isArray(old) ? [] : undefined;
      if (emptied === undefined) return undefined;
      return [
        { type: "setProp", sectionId: found.id, path: parent, value: emptied },
        { type: "setProp", sectionId: found.id, path: parent, value: old },
      ];
    },
    // The section removed and added again, with the same id.
    () => {
      const page = site.pages.find((each) => each.sections.includes(found));
      if (page === undefined) return undefined;
      return [
        { type: "removeSection", sectionId: found.id },
        {
          type: "addSection",
          pageId: page.id,
          section: json(found),
          index: page.sections.indexOf(found),
        },
      ];
    },
    // The layout changed there and back.
    () => {
      if (found.block !== "test-showcase") return undefined;
      return [
        {
          type: "setLayout",
          sectionId: found.id,
          layout: found.layout === "split" ? "stacked" : "split",
        },
        { type: "setLayout", sectionId: found.id, layout: found.layout, props: json(props) },
      ];
    },
  ];
  for (let attempt = 0; attempt < ways.length; attempt += 1) {
    const ops = (ways[(choice.b + attempt) % ways.length] as () => Op[] | undefined)();
    if (ops !== undefined) return { ops, dodge: true };
  }
  return { ops: [{ type: "setSiteName", name: "Renamed" }] };
}

/** Throws when `condition` is false: a failure of the property. */
function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** The model: the sites undo and redo walk through, with the labels of what they undo. */
interface Model {
  past: { site: Site; label: string }[];
  future: { site: Site; label: string }[];
}

/** Every object and list inside a value, by identity. */
function objectsOf(value: unknown, into: Set<unknown> = new Set()): Set<unknown> {
  if (typeof value === "object" && value !== null && !into.has(value)) {
    into.add(value);
    for (const inner of Object.values(value)) objectsOf(inner, into);
  }
  return into;
}

/** A gone detail whose exact place holds the same value again, unflagged: what the rule about flags forbids for the AI. */
function flagDodged(before: Site, after: Site): boolean {
  const still = new Set(after.unconfirmed.map((fact) => fact.id as string));
  for (const fact of before.unconfirmed) {
    if (still.has(fact.id)) continue;
    const was = allSections(before).find((each) => each.id === fact.sectionId);
    const now = allSections(after).find((each) => each.id === fact.sectionId);
    if (was === undefined || now === undefined) continue;
    let value: unknown;
    let again: unknown;
    let holder: unknown;
    try {
      value = valueAt(was.props, fact.path);
      again = valueAt(now.props, fact.path);
      holder = valueAt(now.props, fact.path.slice(0, -1));
    } catch {
      continue;
    }
    // A value that was simply there before (an entry shifted into the place of
    // one removed for good) is not the flagged value written again.
    const carried = fact.path.length > 1 && objectsOf(was.props).has(holder);
    if (
      !carried &&
      again !== undefined &&
      sameValue(value, again) &&
      !fact.path.some((_, end) => factAt(after, now.id, fact.path.slice(0, end + 1)) !== undefined)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Runs one sequence of steps from `start`, checking after every transaction,
 * undo, redo and version, and at the end undoes everything back to `start`.
 * Throws on the first failure.
 */
export function runSteps(
  start: Site,
  steps: readonly StepChoice[],
  registry: BlockRegistry,
  cadence: Cadence,
  tally: Tally,
): void {
  const ids = new Counter();
  let site = freezeDeep(start);
  // Whether the site as it stands is whole (each transaction says whether it ends with problems).
  let whole = checkInvariants(start, registry).length === 0;
  if (!whole) tally.withProblems += 1;
  const log: Transaction[] = [];
  const versions: Version[] = [];
  const model: Model = { past: [], future: [] };
  let transactions = 0;

  const record = (transaction: Transaction, before: Site, after: Site) => {
    // As M1-T04 stores it: through JSON.
    const stored = JSON.parse(JSON.stringify(transaction)) as Transaction;
    check(sameValue(stored, transaction), "a stored transaction does not survive JSON");
    tally.recorded += 1;
    // Replayed from the site before, it gives exactly the site returned with it.
    const replayed = replayTransaction(before, stored, registry);
    check(
      replayed.ok && sameValue(replayed.value, after),
      `replaying a stored ${stored.kind} did not give the site returned with it: ${replayed.ok ? "another site" : replayed.error.message}`,
    );
    tally.replays += 1;
    log.push(freezeDeep(stored));
    whole = transaction.endsWithProblems !== true;
  };

  const cursorMatches = (where: string) => {
    const cursor = historyCursor(log);
    check(cursor.ok, `${where}: the cursor could not be read`);
    check(
      cursor.value.undo?.label === model.past.at(-1)?.label,
      `${where}: undo would do "${cursor.value.undo?.label}", the model says "${model.past.at(-1)?.label}"`,
    );
    check(
      cursor.value.redo?.label === model.future.at(-1)?.label,
      `${where}: redo would do "${cursor.value.redo?.label}", the model says "${model.future.at(-1)?.label}"`,
    );
  };

  const doUndo = (where: string) => {
    const result = undo(site, log, registry, {
      id: ids.next("tx") as Transaction["id"],
      at: ids.time(),
    });
    const expected = model.past.pop();
    if (expected === undefined) {
      check(
        !result.ok && result.error.code === "nothing-to-undo",
        `${where}: undo with nothing to undo`,
      );
      return;
    }
    check(result.ok, `${where}: undo refused: ${result.ok ? "" : result.error.message}`);
    check(
      sameValue(result.value.site, expected.site),
      `${where}: undo did not give the site before`,
    );
    model.future.push({ site, label: expected.label });
    record(result.value.transaction, site, result.value.site);
    site = freezeDeep(result.value.site);
    tally.undos += 1;
  };

  const doRedo = (where: string) => {
    const result = redo(site, log, registry, {
      id: ids.next("tx") as Transaction["id"],
      at: ids.time(),
    });
    const expected = model.future.pop();
    if (expected === undefined) {
      check(
        !result.ok && result.error.code === "nothing-to-redo",
        `${where}: redo with nothing to redo`,
      );
      return;
    }
    check(result.ok, `${where}: redo refused: ${result.ok ? "" : result.error.message}`);
    check(
      sameValue(result.value.site, expected.site),
      `${where}: redo did not give the site after`,
    );
    model.past.push({ site, label: expected.label });
    record(result.value.transaction, site, result.value.site);
    site = freezeDeep(result.value.site);
    tally.redos += 1;
  };

  for (const [index, step] of steps.entries()) {
    const where = `step ${index}`;
    const before = site;
    const beforeWhole = whole;
    const actor = step.ai ? "ai" : "owner";
    const label = `Change ${index}`;
    const stop = step.ai && step.then % 20 === 8;
    // The operations, each made from the site as the ones before it leave it,
    // added one at a time to an open transaction (as the harness adds a model's).
    const opened = openTransaction(before, registry, actor);
    check(opened.ok, `${where}: the site could not be opened`);
    let open = opened.value;
    const ops: Op[] = [];
    let dodging = false;
    let refusal: TransactionError | undefined;
    for (const choice of step.ops) {
      if (refusal !== undefined) break;
      const made = make(open.site, choice, step.ai, ids);
      dodging ||= made.dodge === true;
      for (const op of made.ops) {
        ops.push(op);
        const added = addOperation(open, freezeDeep(json(op)), registry);
        if (!added.ok) {
          refusal = added.error;
          break;
        }
        open = added.value.open;
      }
    }
    transactions += 1;
    // The check of what changed is defined only after a whole site.
    if (beforeWhole && transactions % cadence.compare === 0) {
      // The check of what changed gives what the full check gives, broken or whole.
      const full = checkInvariants(open.site, registry);
      const limited = checkInvariants(open.site, registry, { since: before });
      check(
        sameValue(full, limited),
        `${where}: the check of what changed differs from the full check`,
      );
      tally.comparisons += 1;
    }
    let input: TransactionInput = freezeDeep({
      id: ids.next("tx") as Transaction["id"],
      at: ids.time(),
      actor,
      label,
      ops: json(ops),
    });
    const meta = { id: input.id, at: input.at, label };
    let result: Result<{ site: Site; transaction: Transaction }, TransactionError>;
    if (refusal !== undefined) result = fail(refusal);
    else if (stop) {
      // A build stopped here: it keeps what was whole, as one transaction.
      const stopped = stopTransaction(open, registry, meta);
      check(stopped.ok, `${where}: stopping failed`);
      const { kept, rolledBack } = stopped.value;
      check(kept + rolledBack.count === open.count, `${where}: stopping lost count of the changes`);
      // What was taken back leads to what was kept, when it is given (always, from a whole site).
      check(
        beforeWhole ? rolledBack.inverse !== undefined : true,
        `${where}: no way back given from a whole site`,
      );
      if (rolledBack.inverse !== undefined) {
        let back = open.site;
        for (const op of rolledBack.inverse) {
          const undone = applyOp(back, op, registry, "owner");
          check(undone.ok, `${where}: taking back a change failed`);
          back = undone.value.site;
        }
        check(
          sameValue(back, stopped.value.site),
          `${where}: what was taken back does not lead to what was kept`,
        );
      }
      // What was kept is whole, or, from a site with problems, adds none.
      const keptProblems = allInvariantProblems(stopped.value.site, registry);
      check(
        beforeWhole
          ? keptProblems.length === 0
          : addedProblems(allInvariantProblems(before, registry), keptProblems).length === 0,
        `${where}: what was kept is not whole`,
      );
      tally.stops += 1;
      result =
        stopped.value.transaction === undefined
          ? fail(transactionError("empty", "Nothing was kept. Nothing was changed."))
          : ok({ site: stopped.value.site, transaction: stopped.value.transaction });
      if (rolledBack.count > 0) tally.rolledBack += 1;
    } else result = closeTransaction(open, registry, meta);
    if (transactions % cadence.determinism === 0 && !stop) {
      // applyTransaction with the same operations gives what the open transaction gave.
      const direct = applyTransaction(before, input, registry);
      check(
        direct.ok === result.ok &&
          (direct.ok && result.ok
            ? sameValue(direct.value, result.value)
            : !direct.ok &&
              !result.ok &&
              direct.error.code === result.error.code &&
              direct.error.failed?.index === result.error.failed?.index),
        `${where}: applyTransaction differs from the open transaction`,
      );
    }
    if (dodging && result.ok && step.ai) {
      check(
        !flagDodged(before, result.value.site),
        `${where}: the AI took a flag away and kept the value: ${JSON.stringify(ops)} facts before ${JSON.stringify(before.unconfirmed)} after ${JSON.stringify(result.value.site.unconfirmed)}`,
      );
    }
    if (dodging && !result.ok && result.error.code === "flag-removed") tally.dodgesRefused += 1;
    if (dodging && step.ai === false && result.ok) tally.dodgesByOwner += 1;
    if (!result.ok) {
      // Refused: nothing changed (the site given is never changed), and the words are plain.
      tally.refused[result.error.code] = (tally.refused[result.error.code] ?? 0) + 1;
      check(
        result.error.code !== "fault",
        `${where}: a fault: ${JSON.stringify(ops).slice(0, 300)}`,
      );
      check(
        plainSentenceProblems(result.error.message).length === 0,
        `${where}: not plain: ${result.error.message} (${plainSentenceProblems(result.error.message).join(", ")})`,
      );
      // A rename instead, so the step makes one change.
      input = freezeDeep({
        id: ids.next("tx") as Transaction["id"],
        at: ids.time(),
        actor,
        label,
        ops: [{ type: "setSiteName", name: `Fallback ${index}` }],
      });
      result = applyTransaction(before, input, registry);
      check(result.ok, `${where}: the fallback rename was refused`);
    }
    const { transaction } = result.value;
    const after = result.value.site;
    if (transactions % cadence.determinism === 0) {
      // The same input on the same site: strictly equal results (a site and a
      // stored transaction, or the same refusal).
      const again = applyTransaction(before, input, registry);
      const twice = applyTransaction(before, input, registry);
      check(sameValue(again, twice), `${where}: the same transaction gave another result`);
      // The stored form posted again gives the same transaction.
      const posted = applyTransaction(before, { ...input, ops: json(transaction.ops) }, registry);
      check(
        posted.ok && sameValue(posted.value.transaction, transaction),
        `${where}: the stored form, posted again, gave another transaction`,
      );
      const replayed = replayTransaction(before, json(transaction), registry);
      check(
        replayed.ok && sameValue(replayed.value, after),
        `${where}: replaying the stored transaction differs`,
      );
      check(
        parseTransaction(json(transaction)).ok,
        `${where}: the stored transaction does not read back`,
      );
      const left = allInvariantProblems(after, registry);
      check(
        beforeWhole
          ? left.length === 0
          : addedProblems(allInvariantProblems(before, registry), left).length === 0,
        `${where}: an accepted transaction left a problem`,
      );
    }
    // An owner's edit of flagged text clears the flag, as stored operations.
    if (!step.ai) {
      const confirms = transaction.ops.filter((op) => op.type === "confirmFact").length;
      const asked = ops.filter((op) => op.type === "confirmFact").length;
      if (confirms > asked) tally.ownerClears += 1;
    }
    for (const op of transaction.ops) tally.ops[op.type] = (tally.ops[op.type] ?? 0) + 1;
    tally.changes += 1;
    model.past.push({ site: before, label: transaction.label });
    model.future = [];
    record(transaction, before, after);
    site = freezeDeep(after);

    // Then perhaps an undo, a redo, a version saved or brought back.
    const then = step.then % 20;
    if (then <= 2) doUndo(`${where} undo`);
    else if (then === 3) {
      doUndo(`${where} undo`);
      doUndo(`${where} undo again`);
    } else if (then === 4) {
      doUndo(`${where} undo`);
      doRedo(`${where} redo`);
    } else if (then === 5) doRedo(`${where} redo`);
    else if (then === 6 && versions.length < 5) {
      const saved = createVersion(site, {
        id: ids.next("ver") as Version["id"],
        name: `Version ${index}`,
        at: ids.time(),
      });
      check(saved.ok, `${where}: a version was not saved`);
      versions.push(json(saved.value));
      tally.versions += 1;
    } else if (then === 7 && versions.length > 0) {
      const version = pick(versions, step.ops[0]?.a ?? 0);
      const restored = restoreVersion(site, version, registry, {
        id: ids.next("tx") as Transaction["id"],
        at: ids.time(),
      });
      const wholeNow = whole && checkInvariants(version.site, registry).length === 0;
      if (sameValue(site, version.site)) {
        check(
          !restored.ok && restored.error.code === "no-change",
          `${where}: restoring the same site`,
        );
      } else if (!restored.ok && !wholeNow) {
        // A version with problems the site does not have, or one whose return
        // could not be undone, is refused in plain words, changing nothing.
        check(
          ["version-unfit", "would-not-undo"].includes(restored.error.code) &&
            plainSentenceProblems(restored.error.message).length === 0,
          `${where}: restore refused: ${restored.error.message}`,
        );
        tally.refused[restored.error.code] = (tally.refused[restored.error.code] ?? 0) + 1;
      } else {
        check(
          restored.ok,
          `${where}: restore refused: ${restored.ok ? "" : restored.error.message}`,
        );
        check(
          sameValue(restored.value.site, version.site),
          `${where}: restore did not give the version`,
        );
        model.past.push({ site, label: restored.value.transaction.label });
        model.future = [];
        record(restored.value.transaction, site, restored.value.site);
        site = freezeDeep(restored.value.site);
        tally.restores += 1;
      }
    }
    if (then <= 7) cursorMatches(where);
  }

  // Undo everything, back to the start.
  cursorMatches("the end");
  while (model.past.length > 0) doUndo("undoing everything");
  check(sameValue(site, start), "undoing everything did not give the starting site");
  const cursor = historyCursor(log);
  check(cursor.ok && cursor.value.undo === undefined, "the log does not fit together");
  tally.runs += 1;
}
