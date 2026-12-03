// A seeded random walk over the operations, weighted towards those inside a
// section: each step applies an operation (by the owner or the AI), checks the
// result is a valid site whose details to check all point somewhere, one per
// place, and that `touches` reported every node that changed; then the whole walk
// is replayed for determinism and undone in reverse, which must give back the
// starting site strictly. M1-T03 adds a property-based version over transactions.

import { describe, expect, it } from "vitest";

import { makeBakerySite, makeMinimalSite, testRegistry } from "../fixtures";
import { newId, seededRandom } from "../ids";
import { validateSection } from "../registry";
import { parseSite } from "../schema/parse-site";
import { sameValue as isDeepStrictEqual } from "../schema/same-value";
import type { Path } from "../schema/path";
import type { Section, Site } from "../schema/site";
import { applyOp } from "./apply";
import { factsClearedBy } from "./clears";
import type { Actor } from "./schema";
import { allSections, freezeDeep, strayFacts } from "./test-support";
import { touches, type NodeRef } from "./touches";

type Random = () => number;
const below = (random: Random, n: number) => Math.floor(random() * n);
const pick = <T>(random: Random, list: readonly T[]): T => list[below(random, list.length)] as T;
const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Every path in a value, the value itself included, as far as a path can go. */
function pathsIn(value: unknown, prefix: Path = [], out: Path[] = []): Path[] {
  out.push(prefix);
  if (prefix.length >= 15) return out;
  if (Array.isArray(value)) value.forEach((item, index) => pathsIn(item, [...prefix, index], out));
  else if (typeof value === "object" && value !== null) {
    for (const [key, inner] of Object.entries(value)) pathsIn(inner, [...prefix, key], out);
  }
  return out;
}

function valueAt(root: unknown, path: Path): unknown {
  let current = root;
  for (const step of path) current = (current as Record<string | number, unknown>)[step];
  return current;
}

/** Optional fields of the test blocks, by block, that a walk may switch on or off. */
const optional: Record<string, Path[]> = {
  "test-showcase": [["action"], ["picture", "wanted"]],
  "test-baseboard": [["contact"], ["messagesTo"], ["bookingPage"]],
  "test-masthead": [],
};

function ids(site: Site): Set<string> {
  return new Set([
    ...allSections(site).map((section) => section.id as string),
    ...site.pages.map((page) => page.id as string),
    ...site.unconfirmed.map((fact) => fact.id as string),
    ...Object.keys(site.assets),
  ]);
}

/** A new operation for `site`: mostly inside a section, sometimes not. */
function nextOp(random: Random, site: Site): { op: Record<string, unknown>; actor: Actor } {
  const actor: Actor = random() < 0.3 ? "ai" : "owner";
  const sections = allSections(site);
  const section = pick(random, sections);
  const props = section.props;
  const paths = pathsIn(props);
  const lists = paths.filter((path) => Array.isArray(valueAt(props, path)));
  const filled = lists.filter((path) => (valueAt(props, path) as unknown[]).length > 0);
  const roll = below(random, 20);
  const sectionId = section.id;
  if (roll < 5) {
    const path = pick(random, paths);
    const current = valueAt(props, path);
    let value: unknown;
    const how = below(random, 6);
    if (how === 0) value = null;
    else if (how === 1) value = undefined;
    else if (typeof current === "string") value = `Words ${below(random, 1000)}`;
    else if (typeof current === "number") value = below(random, 200);
    else if (typeof current === "boolean") value = !current;
    else value = json(valueAt(props, pick(random, paths)));
    const op: Record<string, unknown> = { type: "setProp", sectionId, path };
    if (value !== undefined) op.value = value;
    return { op, actor };
  }
  if (roll < 7) {
    const choices = optional[section.block] ?? [];
    if (choices.length > 0) {
      const path = pick(random, choices);
      const op: Record<string, unknown> = { type: "setProp", sectionId, path };
      if (random() < 0.4) op.value = null;
      return { op, actor };
    }
  }
  if (roll < 10 && lists.length > 0) {
    const path = pick(random, lists);
    const list = valueAt(props, path) as unknown[];
    const op: Record<string, unknown> = {
      type: "insertItem",
      sectionId,
      path,
      index: below(random, list.length + 2),
    };
    if (list.length > 0 && random() < 0.4) op.value = json(pick(random, list));
    return { op, actor };
  }
  if (roll < 12 && filled.length > 0) {
    const path = pick(random, filled);
    const list = valueAt(props, path) as unknown[];
    return {
      op: { type: "removeItem", sectionId, path, index: below(random, list.length + 1) },
      actor,
    };
  }
  if (roll < 14 && filled.length > 0) {
    const path = pick(random, filled);
    const length = (valueAt(props, path) as unknown[]).length;
    return {
      op: {
        type: "moveItem",
        sectionId,
        path,
        from: below(random, length),
        to: below(random, length),
      },
      actor,
    };
  }
  if (roll < 16 && section.block === "test-showcase") {
    const layout = random() < 0.5 ? "split" : "stacked";
    const op: Record<string, unknown> = { type: "setLayout", sectionId, layout };
    const same = sections.filter(
      (other) => other.block === section.block && other.layout === layout,
    );
    if (same.length > 0 && random() < 0.3) op.props = json(pick(random, same).props);
    return { op, actor };
  }
  if (roll < 18) {
    const path = pick(random, paths);
    const op: Record<string, unknown> = {
      type: "flagUnconfirmed",
      fact: { id: newId("fact", random, ids(site)), sectionId, path, reason: "A guess." },
    };
    if (random() < 0.5) op.index = below(random, site.unconfirmed.length + 1);
    return { op, actor };
  }
  if (roll < 19 && site.unconfirmed.length > 0) {
    return { op: { type: "confirmFact", factId: pick(random, site.unconfirmed).id }, actor };
  }
  const pageSections = site.pages.flatMap((page) => page.sections);
  const target = pick(random, pageSections.length > 0 ? pageSections : sections);
  switch (below(random, 4)) {
    case 0: {
      const facts = site.unconfirmed.filter((fact) => fact.sectionId === target.id);
      const taken = ids(site);
      const newSectionId = newId("section", random, taken);
      taken.add(newSectionId);
      const newFactIds = facts.map(() => {
        const id = newId("fact", random, taken);
        taken.add(id);
        return id;
      });
      return {
        op: { type: "duplicateSection", sectionId: target.id, newSectionId, newFactIds },
        actor,
      };
    }
    case 1:
      return { op: { type: "removeSection", sectionId: target.id }, actor };
    case 2: {
      const page = pick(random, site.pages);
      return {
        op: {
          type: "moveSection",
          sectionId: target.id,
          toPageId: page.id,
          index: below(random, page.sections.length + 1),
        },
        actor,
      };
    }
    default:
      return {
        op: { type: "setHidden", sectionId: target.id, hidden: pick(random, [true, false, null]) },
        actor,
      };
  }
}

/** What a node reference is called, to compare with what changed. */
function key(ref: NodeRef): string {
  switch (ref.kind) {
    case "section":
      return `section:${ref.sectionId}@${ref.place}`;
    case "fact":
      return `fact:${ref.factId}`;
    case "page":
      return `page:${ref.pageId}`;
    default:
      return ref.kind;
  }
}

/** The sections and details that differ between two sites, as `key` names them. */
function changed(before: Site, after: Site): string[] {
  const placed = (site: Site) => {
    const map = new Map<string, Section>();
    map.set(`section:${site.shared.header.id}@header`, site.shared.header);
    map.set(`section:${site.shared.footer.id}@footer`, site.shared.footer);
    for (const page of site.pages) {
      for (const section of page.sections) map.set(`section:${section.id}@${page.id}`, section);
    }
    return map;
  };
  const out: string[] = [];
  const a = placed(before);
  const b = placed(after);
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    if (!isDeepStrictEqual(a.get(name), b.get(name))) out.push(name);
  }
  const factsA = new Map(before.unconfirmed.map((fact) => [fact.id as string, fact]));
  const factsB = new Map(after.unconfirmed.map((fact) => [fact.id as string, fact]));
  for (const id of new Set([...factsA.keys(), ...factsB.keys()])) {
    if (!isDeepStrictEqual(factsA.get(id), factsB.get(id))) out.push(`fact:${id}`);
  }
  return out;
}

function problemsWith(site: Site): string[] {
  const problems: string[] = [];
  if (!parseSite(site).ok) problems.push("not a site");
  for (const section of allSections(site)) {
    const placement =
      section === site.shared.header
        ? "header"
        : section === site.shared.footer
          ? "footer"
          : "page";
    const valid = validateSection(section, testRegistry, { placement });
    if (!valid.ok) problems.push(`section ${section.id}: ${valid.error.message}`);
  }
  const stray = strayFacts(site);
  if (stray.length > 0) problems.push(`details pointing nowhere: ${stray.join(", ")}`);
  const places = site.unconfirmed.map((fact) => `${fact.sectionId}:${JSON.stringify(fact.path)}`);
  if (new Set(places).size !== places.length) problems.push("two details at one place");
  return problems;
}

interface Step {
  op: Record<string, unknown>;
  actor: Actor;
  before: Site;
  inverse: unknown[];
}

function walk(start: Site, seed: number, length: number, counts: Record<string, number>): string[] {
  const random = seededRandom(seed);
  const failures: string[] = [];
  let site = freezeDeep(json(start));
  const steps: Step[] = [];
  for (let index = 0; index < length; index += 1) {
    const { op, actor } = nextOp(random, site);
    const frozenOp = freezeDeep(json(op));
    const applied = applyOp(site, frozenOp, testRegistry, actor);
    const name = String(op.type);
    if (!applied.ok) {
      counts[`refused ${name}`] = (counts[`refused ${name}`] ?? 0) + 1;
      if (applied.error.code === "fault")
        failures.push(`${seed}/${index} fault ${JSON.stringify(op)}`);
      continue;
    }
    counts[name] = (counts[name] ?? 0) + 1;
    const after = applied.value.site;
    for (const problem of problemsWith(after))
      failures.push(`${seed}/${index} ${name}: ${problem}`);
    const reported = touches(frozenOp, site);
    if (!reported.ok) failures.push(`${seed}/${index} ${name}: touches refused`);
    else {
      const names = new Set(reported.value.map(key));
      const missed = changed(site, after).filter((node) => !names.has(node));
      if (missed.length > 0)
        failures.push(`${seed}/${index} ${name}: touches missed ${missed.join(", ")}`);
    }
    // What an owner's edit clears confirms cleanly after it.
    const confirms = factsClearedBy(frozenOp, site, testRegistry);
    if (!confirms.ok) failures.push(`${seed}/${index} ${name}: factsClearedBy refused`);
    else {
      let confirmed = after;
      for (const confirm of confirms.value) {
        const done = applyOp(confirmed, confirm, testRegistry, "owner");
        if (!done.ok) failures.push(`${seed}/${index} ${name}: clearing refused`);
        else confirmed = done.value.site;
      }
    }
    steps.push({ op: frozenOp, actor, before: site, inverse: json(applied.value.inverse) });
    site = freezeDeep(after);
  }
  // The same operations from the same start give the same sites and inverses.
  let replay = json(start);
  for (const [index, step] of steps.entries()) {
    const again = applyOp(replay, step.op, testRegistry, step.actor);
    const target = steps[index + 1]?.before ?? site;
    if (!again.ok || !isDeepStrictEqual(again.value.site, target)) {
      failures.push(`${seed}/${index} replay differs`);
      break;
    }
    if (JSON.stringify(again.value.inverse) !== JSON.stringify(step.inverse)) {
      failures.push(`${seed}/${index} replay gives another inverse`);
    }
    replay = again.value.site;
  }
  // Undo everything, newest first, as the owner.
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index] as Step;
    for (const inverse of step.inverse) {
      const undone = applyOp(site, inverse, testRegistry, "owner");
      if (!undone.ok) {
        failures.push(
          `${seed}/${index} undo refused: ${undone.error.message} ${JSON.stringify(inverse).slice(0, 200)}`,
        );
        return failures;
      }
      site = undone.value.site;
    }
    if (!isDeepStrictEqual(site, step.before)) {
      failures.push(`${seed}/${index} undo of ${JSON.stringify(step.op).slice(0, 200)} differs`);
      return failures;
    }
  }
  return failures;
}

describe("a seeded random walk over the operations", () => {
  it("keeps every site valid, every detail true, touches complete, and undoes exactly", () => {
    const counts: Record<string, number> = {};
    const failures: string[] = [];
    for (let seed = 1; seed <= 120; seed += 1) {
      failures.push(...walk(makeBakerySite(), seed, 30, counts));
      if (seed % 4 === 0) failures.push(...walk(makeMinimalSite(), 10_000 + seed, 20, counts));
    }
    expect(failures.slice(0, 10)).toEqual([]);
    // The walk reached every operation inside a section, many times.
    for (const type of ["setProp", "insertItem", "removeItem", "moveItem", "setLayout"]) {
      expect(counts[type] ?? 0).toBeGreaterThan(100);
    }
  }, 120_000);
});
