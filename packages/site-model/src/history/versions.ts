// Named versions: the whole site as it was, saved with a name, and brought back
// by a transaction undo can reverse.
//
// There is no operation that replaces a whole site, and none is added: bringing
// back a version computes the ordinary operations that turn the current site into
// the version's (`restoreOps`), and applies them like any transaction, through
// `applyOp`. So nothing goes round the operation layer: every section brought
// back is checked against today's blocks, the stored transaction holds the
// operations and their inverse like any other, and undo replays that inverse.

import type { Asset } from "../schema/asset";
import type { BlockRegistry } from "../registry";
import { allInvariantProblems, type InvariantProblem } from "../invariants";
import { isPlainObject } from "../ops/content";
import { pageName } from "../ops/locate";
import type { Op } from "../ops/schema";
import { readExactly } from "../schema/problems";
import { fail, ok, type Result } from "../schema/result";
import { sameValue } from "../schema/same-value";
import type { Page, Section, Site } from "../schema/site";
import {
  faultTransactionError,
  problemWordsOf,
  transactionError,
  type TransactionError,
} from "./errors";
import { describedWrongly, replayOps, undoable, wouldNotUndo } from "./open";
import {
  historyLimits,
  restoreStampSchema,
  versionMetaSchema,
  versionSchema,
  type RestoreStamp,
  type Transaction,
  type Version,
  type VersionMeta,
} from "./schema";
import { addedProblems, problemsOf, unreadable } from "./wholeness";

/**
 * Saves the site as a named version: its id, name and time (passed in) with the
 * site as it is now, whatever problems it has (a person can always save).
 * Saving changes nothing, so it is not a transaction. The
 * version holds the site itself (sites are never changed, so sharing it is
 * safe); M1-T04 writes it whole. Never throws.
 */
export function createVersion(site: Site, meta: VersionMeta): Result<Version, TransactionError> {
  try {
    const read = readExactly(versionMetaSchema, meta, "change", "save");
    if (!read.ok) {
      // The name is the person's own words; the id and the time are the builder's.
      const first = read.error[0];
      return fail(
        first?.path[0] === "name"
          ? transactionError("invalid-transaction", first.message, { input: read.error })
          : describedWrongly(read.error, "version"),
      );
    }
    const { id, name, at } = read.value.read as VersionMeta;
    return ok({ id, name, at, site });
  } catch {
    return fail(faultTransactionError());
  }
}

// ---------------------------------------------------------------------------
// The operations that turn one site into another
// ---------------------------------------------------------------------------

/** Deterministic names that neither site uses, for the moments between. */
function freshNames(used: ReadonlySet<string>, make: (n: number) => string): () => string {
  let n = 0;
  const taken = new Set(used);
  return () => {
    let name = make(n);
    while (taken.has(name)) {
      n += 1;
      name = make(n);
    }
    taken.add(name);
    n += 1;
    return name;
  };
}

function allSectionIds(site: Site): string[] {
  return [
    site.shared.header.id,
    site.shared.footer.id,
    ...site.pages.flatMap((page) => page.sections.map((section) => section.id)),
  ];
}

/**
 * The operations that, applied in order as the owner, turn `from` into `to` (two
 * readable sites of the same site, neither using an id twice: the steps find
 * pages, sections and details by id), each one valid where it is applied. The order
 * keeps every step inside what `applyOp` accepts: details to check are confirmed
 * first and flagged again last; pages and sections that go are removed before
 * those that come are added, so no id is in use twice and no list goes over its
 * limit; a page keeps at least one page in the site (the first page is kept for a
 * moment when every page goes); page addresses pass through names neither site
 * uses, so no two pages ever share one; the shared header and footer pass through
 * a section of their own when the id they need is in use. Pages and sections
 * that are the same in both are left alone.
 */
export function restoreOps(from: Site, to: Site): Op[] {
  const ops: Op[] = [];
  const toPageIds = new Set(to.pages.map((page) => page.id as string));
  const fromPage = new Map(from.pages.map((page) => [page.id as string, page]));
  const toPage = new Map(to.pages.map((page) => [page.id as string, page]));
  const sameFacts = sameValue(from.unconfirmed, to.unconfirmed);

  // Which pages keep their sections as they are, and which slots stay.
  const unchangedPage = (page: Page): boolean => sameValue(page, toPage.get(page.id));
  const sectionsKept = (page: Page): boolean =>
    sameValue(page.sections, toPage.get(page.id)?.sections);
  const slotKept = (slot: "header" | "footer"): boolean =>
    sameValue(from.shared[slot], to.shared[slot]);

  // Details to check: kept only when nothing about them changes.
  const factSections = new Set(from.unconfirmed.map((fact) => fact.sectionId as string));
  const factsUntouched =
    sameFacts &&
    from.pages.every(
      (page) =>
        sectionsKept(page) || !page.sections.some((section) => factSections.has(section.id)),
    ) &&
    (["header", "footer"] as const).every(
      (slot) => slotKept(slot) || !factSections.has(from.shared[slot].id),
    );
  if (!factsUntouched) {
    for (const fact of from.unconfirmed) ops.push({ type: "confirmFact", factId: fact.id });
  }

  // Page addresses neither site uses, for pages on their way to another address.
  const slugs = new Set([...from.pages, ...to.pages].map((page) => page.slug));
  const freshSlug = freshNames(slugs, (n) => `moving-page-${n + 1}`);

  // Pages that go. When every page goes, the first stays for a moment.
  const going = from.pages.filter((page) => !toPageIds.has(page.id));
  const anchor = going.length === from.pages.length ? going[0] : undefined;
  for (const page of going) {
    if (page !== anchor) ops.push({ type: "removePage", pageId: page.id });
  }
  if (anchor !== undefined) {
    for (const section of anchor.sections) {
      ops.push({ type: "removeSection", sectionId: section.id });
    }
    if (slugs.has(anchor.slug) && to.pages.some((page) => page.slug === anchor.slug)) {
      ops.push({ type: "updatePage", pageId: anchor.id, patch: { slug: freshSlug() } });
    }
  }

  // Pages that stay: their sections go if they change, and an address that
  // changes passes through a fresh one.
  const staying = from.pages.filter((page) => toPageIds.has(page.id));
  for (const page of staying) {
    if (unchangedPage(page)) continue;
    if (!sectionsKept(page)) {
      for (const section of page.sections) {
        ops.push({ type: "removeSection", sectionId: section.id });
      }
    }
    if (page.slug !== toPage.get(page.id)?.slug) {
      ops.push({ type: "updatePage", pageId: page.id, patch: { slug: freshSlug() } });
    }
  }

  // The shared header and footer. Every page section that goes has gone, so an
  // id they need can be in use only by the other slot, or by the slot itself
  // under another block; then the slot passes through a section of its own.
  const sectionIds = new Set([...allSectionIds(from), ...allSectionIds(to)]);
  const freshSectionId = freshNames(sectionIds, (n) => `sec_restoring${n + 1}`);
  const inUse = new Set([from.shared.header.id, from.shared.footer.id]);
  const later: { slot: "header" | "footer"; section: Section }[] = [];
  for (const slot of ["header", "footer"] as const) {
    if (slotKept(slot)) continue;
    const now = from.shared[slot];
    const wanted = to.shared[slot];
    if (now.id === wanted.id && now.block === wanted.block) {
      if (now.layout !== wanted.layout || !sameValue(now.props, wanted.props)) {
        ops.push({
          type: "setLayout",
          sectionId: now.id,
          layout: wanted.layout,
          props: wanted.props,
        });
      }
      if (now.hidden !== wanted.hidden) {
        ops.push({ type: "setHidden", sectionId: now.id, hidden: wanted.hidden ?? null });
      }
      continue;
    }
    if (inUse.has(wanted.id)) {
      const stand = { ...wanted, id: freshSectionId() } as Section;
      ops.push({ type: "replaceShared", slot, section: stand });
      inUse.delete(now.id);
      inUse.add(stand.id);
      later.push({ slot, section: wanted });
    } else {
      ops.push({ type: "replaceShared", slot, section: wanted });
      inUse.delete(now.id);
      inUse.add(wanted.id);
    }
  }
  for (const { slot, section } of later) ops.push({ type: "replaceShared", slot, section });

  // Sections of pages that stay, then the pages that come (the anchor goes once
  // the first has come), at the end of the menu for now.
  for (const page of staying) {
    const wanted = toPage.get(page.id);
    if (wanted === undefined || sectionsKept(page)) continue;
    wanted.sections.forEach((section, index) =>
      ops.push({ type: "addSection", pageId: page.id, section, index }),
    );
  }
  let count = from.pages.length - going.length + (anchor === undefined ? 0 : 1);
  let anchorGone = anchor === undefined;
  for (const page of to.pages) {
    if (fromPage.has(page.id)) continue;
    ops.push({ type: "addPage", page, index: count });
    count += 1;
    if (!anchorGone && anchor !== undefined) {
      ops.push({ type: "removePage", pageId: anchor.id });
      count -= 1;
      anchorGone = true;
    }
  }

  // Each staying page's own address, name and description, then the menu's order.
  for (const page of staying) {
    const wanted = toPage.get(page.id);
    if (wanted === undefined) continue;
    const patch: { slug?: string; title?: string; description?: string } = {};
    if (page.slug !== wanted.slug) patch.slug = wanted.slug;
    if (page.title !== wanted.title) patch.title = wanted.title;
    if (page.description !== wanted.description) patch.description = wanted.description;
    if (Object.keys(patch).length > 0) {
      ops.push({ type: "updatePage", pageId: page.id, patch });
    }
  }
  const order = [
    ...staying.map((page) => page.id as string),
    ...to.pages.filter((page) => !fromPage.has(page.id)).map((page) => page.id as string),
  ];
  to.pages.forEach((page, index) => {
    const at = order.indexOf(page.id);
    if (at !== index) {
      ops.push({ type: "movePage", pageId: page.id, index });
      order.splice(at, 1);
      order.splice(index, 0, page.id);
    }
  });

  // Pictures: those that go or change first, then those that come.
  const toAssets = to.assets as Record<string, Asset>;
  const fromAssets = from.assets as Record<string, Asset>;
  for (const [id, asset] of Object.entries(fromAssets)) {
    if (!sameValue(asset, toAssets[id])) ops.push({ type: "removeAsset", assetId: asset.id });
  }
  for (const [id, asset] of Object.entries(toAssets)) {
    if (!sameValue(asset, fromAssets[id])) ops.push({ type: "addAsset", asset });
  }

  // The site's own settings.
  if (from.name !== to.name) ops.push({ type: "setSiteName", name: to.name });
  if (from.language !== to.language) ops.push({ type: "setSiteLanguage", language: to.language });
  if (!sameValue(from.brief, to.brief)) {
    const patch: Record<string, unknown> = {};
    const keys = new Set([...Object.keys(from.brief), ...Object.keys(to.brief)]);
    for (const name of keys) {
      const was = (from.brief as Record<string, unknown>)[name];
      const wanted = (to.brief as Record<string, unknown>)[name];
      if (!sameValue(was, wanted)) patch[name] = wanted === undefined ? null : wanted;
    }
    ops.push({ type: "setBrief", patch });
  }
  if (!sameValue(from.brand, to.brand)) {
    const patch: Record<string, unknown> = {};
    for (const [name, wanted] of Object.entries(to.brand)) {
      const was = (from.brand as Record<string, unknown>)[name];
      if (!sameValue(was, wanted)) patch[name] = isPlainObject(wanted) ? { ...wanted } : wanted;
    }
    ops.push({ type: "setBrand", patch });
  }

  // Details to check, last, in the version's order.
  if (!factsUntouched) {
    for (const fact of to.unconfirmed) ops.push({ type: "flagUnconfirmed", fact });
  }
  return ops;
}

// ---------------------------------------------------------------------------
// Bringing a version back
// ---------------------------------------------------------------------------

/**
 * The pages sharing an id whose first copy is the only home page, with the
 * page that becomes the home page when that copy is removed, in the
 * invariants' words for the same site ("An id used twice"): removing the first
 * copy alone is refused, and so is a change that first makes another page the
 * home page by the id, which reaches the first copy. When every page uses the
 * id, the page made the home page in the same change is the next copy, which
 * the id reaches once the first is gone: "the other one" for two, named for
 * more. Otherwise it is "another page", or, for three or more copies, "a page
 * that isn't one of these", since a later copy picked would not be reached.
 */
function homeAfterRemoving(
  site: Site,
  twice: readonly InvariantProblem[],
): { copies: number; home: string } | undefined {
  for (const problem of twice) {
    const id = problem.places[0]?.node?.id;
    if (problem.places[0]?.node?.kind !== "page" || id === undefined) continue;
    const pages = site.pages.flatMap((page, index) => (page.id === id ? [index] : []));
    const first = pages[0];
    if (first === undefined || site.pages[first]?.slug !== "") continue;
    if (site.pages.some((page, index) => index !== first && page.slug === "")) continue;
    if (site.pages.every((page) => page.id === id)) {
      const second = site.pages[pages[1] ?? -1];
      const home =
        pages.length > 2 && second !== undefined
          ? `${pageName(second)}, the second of them in the menu,`
          : "the other one";
      return { copies: pages.length, home };
    }
    return {
      copies: pages.length,
      home: pages.length > 2 ? "a page that isn't one of these" : "another page",
    };
  }
  return undefined;
}

/**
 * What to do first about ids used twice, by the kind of node that uses them:
 * each step names the node by id, so it reaches the first of the two in the
 * order the site lists them, and is accepted with `final` (the one removed
 * cannot be put back while its twin holds the id). Removing the first of two
 * pages is refused when it is the only home page; the step is then the one the
 * invariants name for the same site, removing it and, in the same change,
 * making another page the home page (`homeAfterRemoving`).
 */
function firstStep(twice: readonly InvariantProblem[], site: Site): string {
  const kinds = new Set(
    twice.flatMap((problem) => problem.places.map((place) => place.node?.kind ?? "")),
  );
  const only = kinds.size === 1 ? [...kinds][0] : undefined;
  const home = homeAfterRemoving(site, twice);
  const sameTime = (made: string) => `and, at the same time, make ${made} the home page`;
  switch (only) {
    case "section":
      return "First remove one of the two sections, or, if one of them is the section at the top or bottom of every page, replace that one;";
    case "page": {
      const copies = home?.copies ?? twice[0]?.places.length ?? 2;
      const pages = copies > 2 ? "the pages the builder can't tell apart" : "the two pages";
      if (home === undefined) return `First remove one of ${pages};`;
      return `First remove one of ${pages} ${sameTime(home.home)};`;
    }
    case "fact":
      return "First confirm one of the two details to check;";
    default: {
      // A mix (or a picture, which its own key keeps from being used twice).
      const pages =
        home === undefined
          ? ""
          : ` (for the pages that include your home page, remove one of them ${sameTime(home.home)})`;
      return `First deal with each pair: remove one of two sections or pages${pages}, replace the section at the top or bottom of every page, or confirm one of two details to check;`;
    }
  }
}

/** What a version's name looks like in a sentence. */
const named = (version: Version) => `the version “${version.name}”`;

const notSaved = (problems: Parameters<typeof transactionError>[2]) =>
  transactionError(
    "invalid-transaction",
    "This couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.",
    problems,
  );

/**
 * Brings back a version, as a transaction undo can reverse (`kind: "restore"`,
 * the owner's, `versionId` the version's). The version is read through its
 * schema; one of another site is refused. Its site gets the full check against
 * today's blocks, and bringing it back follows the rule every change follows:
 * it is accepted when it adds no problem the site does not have now, and is
 * otherwise refused (`version-unfit`) with what the version has that needs
 * fixing, in plain words, and that the site has not changed. A version saved
 * with problems comes back only when the operations can put them back (a
 * broken link, a missing picture, a withdrawn font) or the site still has them
 * unchanged; otherwise it is refused as one that can't be put back as it was. Then the
 * operations that turn the current site into the version's (`restoreOps`) are
 * applied as the owner, and the result must be the version's site exactly
 * (every value, list order and absent key; not the order of an object's keys).
 * From a site with problems the restore must come back exactly when undone and
 * redone, or it is refused (`would-not-undo`) unless the owner confirmed it
 * can't be undone (`final`). `no-change` when the site already is the version.
 * Never throws.
 */
export function restoreVersion(
  site: Site,
  version: Version,
  registry: BlockRegistry,
  stamp: RestoreStamp,
): Result<{ site: Site; transaction: Transaction }, TransactionError> {
  try {
    const readStampValue = readExactly(restoreStampSchema, stamp, "change", "save");
    if (!readStampValue.ok) return fail(notSaved({ input: readStampValue.error }));
    const { id, at, final } = readStampValue.value.read as RestoreStamp;
    const readVersion = readExactly(versionSchema, version, "site", "open");
    if (!readVersion.ok) {
      return fail(
        transactionError(
          "version-unfit",
          "This version can't be brought back, because it couldn't be read. Your site hasn't changed. Choose another version.",
          { input: readVersion.error },
        ),
      );
    }
    const wanted = readVersion.value.read as Version;
    if (wanted.site.id !== site.id) {
      return fail(
        transactionError(
          "version-unfit",
          `${capital(named(wanted))} is a version of another site, so it can't be brought back here. Your site hasn't changed. Choose one of this site's versions.`,
        ),
      );
    }
    const now = problemsOf(site, registry);
    if (unreadable(now)) {
      return fail(
        transactionError(
          "unreadable-site",
          "Your site can't be changed right now, because it couldn't be opened properly. Nothing was changed. Reload the page; if that doesn't help, bring back a saved version.",
        ),
      );
    }
    const saved = allInvariantProblems(wanted.site, registry);
    // The steps that bring a version back find pages, sections and details by
    // id, so neither site may use an id twice. A version that does, onto a site
    // that does not, adds a problem and is refused just below.
    const twice = now.filter((problem) => problem.code === "id-taken");
    if (twice.length > 0) {
      return fail(
        transactionError(
          "version-unfit",
          `A saved version can't be brought back right now, because your site has two parts the builder can't tell apart. Your site hasn't changed. ${firstStep(twice, site)} then bring the version back.`,
          { problems: twice },
        ),
      );
    }
    const added = addedProblems(now, saved);
    if (added.length > 0) {
      return fail(
        transactionError(
          "version-unfit",
          `${capital(named(wanted))} has something that needs fixing that your site today doesn't: ${problemWordsOf(added[0])}${added.length > 1 ? `, and ${added.length - 1} more` : ""}. Your site hasn't changed. Choose another version.`,
          { problems: added },
        ),
      );
    }
    const ops = restoreOps(site, wanted.site);
    if (ops.length === 0) {
      return fail(
        transactionError(
          "no-change",
          `Your site is already the same as ${named(wanted)}, so nothing needed bringing back. Choose another version if you were looking for a different one.`,
        ),
      );
    }
    const replayed = replayOps(site, ops, registry);
    if (!replayed.ok) {
      return fail(
        transactionError(
          replayed.unreadable === true ? "unreadable-site" : "version-unfit",
          `${capital(named(wanted))} can't be brought back, because part of it can't be put back as it was. Your site hasn't changed. Choose another version.`,
          replayed.failed !== undefined
            ? { failed: replayed.failed, problems: replayed.problems }
            : { problems: replayed.problems },
        ),
      );
    }
    // What came back must be the version, exactly; anything else is a fault here.
    if (!sameValue(replayed.site, wanted.site)) return fail(faultTransactionError());
    if (replayed.ops.length > historyLimits.ops || replayed.inverse.length > historyLimits.ops) {
      return fail(faultTransactionError());
    }
    const transaction: Extract<Transaction, { kind: "restore" }> = {
      id,
      at,
      actor: "owner",
      kind: "restore",
      label: `Brought back ${named(wanted)}`,
      versionId: wanted.id,
      ops: replayed.ops,
      inverse: replayed.inverse,
    };
    if (replayed.startedWithProblems) transaction.startedWithProblems = true;
    if (replayed.endProblems.length > 0) transaction.endsWithProblems = true;
    if (
      replayed.startedWithProblems &&
      !undoable(site, replayed.site, replayed.inverse, registry)
    ) {
      if (final !== true) return fail(wouldNotUndo(now, replayed.endProblems));
      transaction.final = true;
    }
    return ok({ site: replayed.site, transaction });
  } catch {
    return fail(faultTransactionError());
  }
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
