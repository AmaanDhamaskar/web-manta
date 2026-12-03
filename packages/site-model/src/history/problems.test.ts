import { describe, expect, it } from "vitest";
import * as z from "zod";

import {
  bakerySite,
  makeBakerySite,
  makeMinimalSite,
  minimalSite,
  testBlocks,
  testBaseboardBlock,
  testFonts,
  testMastheadBlock,
  testMastheadSchema,
  testRegistry,
  testShowcaseBlock,
  testShowcaseSplitSchema,
} from "../fixtures";
import { checkInvariants } from "../invariants";
import { createRegistry } from "../registry";
import { field } from "../schema/labels";
import { freezeDeep, plainSentenceProblems } from "../ops/test-support";
import type { Site } from "../schema/site";
import { historyCursor, redo, replayTransaction, undo } from "./log";
import { addOperation, closeTransaction, openTransaction, stopTransaction } from "./open";
import type { Transaction } from "./schema";
import { inputOf, stampOf, versionMeta, viaJson } from "./test-support";
import { applyTransaction } from "./transaction";
import { createVersion, restoreVersion } from "./versions";

/** The bakery with details to check added as a damaged file might hold them. */
function withFacts(...facts: unknown[]): Site {
  const site = makeBakerySite();
  (site.unconfirmed as unknown[]).push(...facts);
  return freezeDeep(site);
}

/** A detail about something not there (the Christmas section has no entries). */
const dangling = {
  id: "fact_dangling",
  sectionId: "sec_homexmas",
  path: ["items", 0, "title"],
  reason: "A guess.",
};
/** A second detail about the loaf's price, which already has one. */
const repeated = {
  id: "fact_twice",
  sectionId: "sec_menubread",
  path: ["items", 0, "price"],
  reason: "Twice.",
};
/** A detail about an entry the "Find us" section does not have. */
const farDangling = {
  id: "fact_far",
  sectionId: "sec_contactvisit",
  path: ["items", 5, "title"],
  reason: "A guess.",
};
/** A detail about a section the site does not have. */
const ghost = { id: "fact_ghost", sectionId: "sec_nothere", path: ["heading"], reason: "Gone." };

/** The bakery with a link to a page it does not have. */
function brokenLink(): Site {
  const site = makeBakerySite();
  (site.pages[0]?.sections[0]?.props as Record<string, unknown>).action = {
    label: "Old page",
    to: { kind: "page", pageId: "pg_gone" },
  };
  return freezeDeep(site);
}

function accepted(site: Site, input: ReturnType<typeof inputOf>) {
  const result = applyTransaction(site, input, testRegistry);
  if (!result.ok) throw new Error(`refused: ${result.error.message}`);
  return result.value;
}

/** Applies, undoes and redoes, as M1-T04 would (the log through JSON); each must be exact. */
function roundTrip(start: Site, transaction: Transaction, after: Site) {
  const log = [viaJson(transaction)];
  const undone = undo(after, log, testRegistry, stampOf(50));
  if (!undone.ok) throw new Error(`undo refused: ${undone.error.message}`);
  expect(undone.value.site).toStrictEqual(start);
  log.push(viaJson(undone.value.transaction));
  const redone = redo(undone.value.site, log, testRegistry, stampOf(51));
  if (!redone.ok) throw new Error(`redo refused: ${redone.error.message}`);
  expect(redone.value.site).toStrictEqual(after);
  return { undone: undone.value, redone: redone.value };
}

describe("a change on a site with problems comes back exactly, or is not made", () => {
  const cannotComeBack: [string, Site, unknown[]][] = [
    [
      "a section holding a detail about nothing removed",
      withFacts(dangling),
      [{ type: "removeSection", sectionId: "sec_homexmas" }],
    ],
    [
      "a detail about nothing confirmed",
      withFacts(dangling),
      [{ type: "confirmFact", factId: "fact_dangling" }],
    ],
    [
      "the page holding it removed",
      withFacts(farDangling),
      [
        { type: "removeItem", sectionId: "sec_header", path: ["menu"], index: 4 },
        { type: "removePage", pageId: "pg_contact" },
      ],
    ],
    [
      "an entry with two details removed",
      withFacts(repeated),
      [{ type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 0 }],
    ],
    [
      "a value with two details edited",
      withFacts(repeated),
      [{ type: "setProp", sectionId: "sec_menubread", path: ["items", 0, "price"], value: 3 }],
    ],
    [
      "a detail about a missing section confirmed",
      withFacts(ghost),
      [{ type: "confirmFact", factId: "fact_ghost" }],
    ],
  ];

  it.each(cannotComeBack)("refuses %s, saying it couldn't be undone", (_, start, ops) => {
    const result = applyTransaction(start, inputOf(1, "owner", ops), testRegistry);
    expect(result).toMatchObject({ ok: false, error: { code: "would-not-undo" } });
    if (result.ok) return;
    expect(plainSentenceProblems(result.error.message)).toEqual([]);
    expect(result.error.message).toMatch(
      /^Nothing was changed, because this change couldn't be undone afterwards: it changes something in your site that needs fixing \(.+\)\. Only the site's owner can make a change like this, by confirming it can't be undone; confirming also means nothing done before it can be undone any more\.$/u,
    );
  });

  it.each(cannotComeBack)(
    "makes %s when the owner confirms it can't be undone; undo stops there",
    (_, start, ops) => {
      const { site, transaction } = accepted(start, { ...inputOf(1, "owner", ops), final: true });
      expect(transaction).toMatchObject({ kind: "change", final: true, startedWithProblems: true });
      const log = [viaJson(transaction)];
      expect(historyCursor(log)).toStrictEqual({ ok: true, value: {} });
      expect(undo(site, log, testRegistry, stampOf(2))).toMatchObject({
        ok: false,
        error: { code: "nothing-to-undo" },
      });
      expect(replayTransaction(start, viaJson(transaction), testRegistry)).toStrictEqual({
        ok: true,
        value: site,
      });
    },
  );

  it("names the problem the change fixes", () => {
    const result = applyTransaction(
      withFacts(ghost),
      inputOf(1, "owner", [{ type: "confirmFact", factId: "fact_ghost" }]),
      testRegistry,
    );
    expect(!result.ok && result.error.message).toContain(
      "(a detail to check about a section that isn't there)",
    );
  });

  it("stops undo at a change made knowing it can't be undone, earlier changes included", () => {
    const start = withFacts(ghost);
    const first = accepted(start, inputOf(1, "owner", [{ type: "setSiteName", name: "A" }]));
    const final = accepted(first.site, {
      ...inputOf(2, "owner", [{ type: "confirmFact", factId: "fact_ghost" }]),
      final: true,
    });
    const later = accepted(final.site, inputOf(3, "owner", [{ type: "setSiteName", name: "B" }]));
    const log = [first.transaction, final.transaction, later.transaction].map(viaJson);
    expect(historyCursor(log)).toMatchObject({
      ok: true,
      value: { undo: { transactionId: "tx_t3" } },
    });
    const undone = undo(later.site, log, testRegistry, stampOf(4));
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const after = [...log, viaJson(undone.value.transaction)];
    expect(historyCursor(after)).toMatchObject({
      ok: true,
      value: { redo: { transactionId: "tx_t4" } },
    });
    expect(historyCursor(after).ok && historyCursor(after)).not.toHaveProperty("value.undo");
  });

  it("does not store a change as final when it can be undone, and lets only the owner confirm one", () => {
    const { transaction } = accepted(withFacts(dangling), {
      ...inputOf(1, "owner", [{ type: "setSiteName", name: "A" }]),
      final: true,
    });
    expect(transaction).not.toHaveProperty("final");
    expect(transaction.startedWithProblems).toBe(true);
    const ai = applyTransaction(
      withFacts(ghost),
      { ...inputOf(2, "ai", [{ type: "setSiteName", name: "A" }]), final: true },
      testRegistry,
    );
    expect(ai).toMatchObject({ ok: false, error: { code: "invalid-transaction" } });
    if (!ai.ok) expect(plainSentenceProblems(ai.error.message)).toEqual([]);
  });

  it.each([
    ["a detail about nothing", withFacts(dangling)],
    ["two details on one place", withFacts(repeated)],
    ["a detail about a missing section", withFacts(ghost)],
    ["a broken link", brokenLink()],
  ])(
    "accepts what does not touch the problem on a site with %s, and undoes and redoes it exactly",
    (_, start) => {
      const ops = [
        { type: "movePage", pageId: "pg_about", index: 1 },
        { type: "setProp", sectionId: "sec_aboutstory", path: ["heading"], value: "Our story" },
        {
          type: "addSection",
          pageId: "pg_contact",
          section: { ...viaJson(bakerySite.pages[3]?.sections[0]), id: "sec_new" },
          index: 0,
        },
      ];
      for (const actor of ["owner", "ai"] as const) {
        const { site, transaction } = accepted(start, inputOf(1, actor, ops));
        expect(transaction).toMatchObject({ startedWithProblems: true, endsWithProblems: true });
        roundTrip(start, transaction, site);
      }
    },
  );

  it("checks a stopped build the same way", () => {
    const start = withFacts(ghost);
    let open = openTransaction(start, testRegistry, "owner");
    if (!open.ok) throw new Error("not opened");
    for (const op of [
      { type: "setSiteName", name: "A" },
      { type: "confirmFact", factId: "fact_ghost" },
    ]) {
      const added = addOperation(open.value, op, testRegistry);
      if (!added.ok) throw new Error(added.error.message);
      open = { ok: true, value: added.value.open };
    }
    expect(
      closeTransaction(open.value, testRegistry, { ...stampOf(1), label: "Build" }),
    ).toMatchObject({
      ok: false,
      error: { code: "would-not-undo" },
    });
    const stopped = stopTransaction(open.value, testRegistry, { ...stampOf(1), label: "Build" });
    expect(stopped.ok && stopped.value).toMatchObject({
      kept: 1,
      rolledBack: { count: 1, reason: { code: "would-not-undo" } },
    });
  });
});

describe("a build stopped on a site with details about nothing", () => {
  it("gives the operations that take back what it did not keep only when they bring the site back exactly", () => {
    const start = withFacts(repeated);
    const open = openTransaction(start, testRegistry, "owner");
    if (!open.ok) throw new Error("not opened");
    let current = open.value;
    for (const op of [
      { type: "setSiteName", name: "A" },
      { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 0 },
    ]) {
      const added = addOperation(current, op, testRegistry);
      if (!added.ok) throw new Error(added.error.message);
      current = added.value.open;
    }
    const stopped = stopTransaction(current, testRegistry, { ...stampOf(1), label: "Build" });
    expect(stopped.ok).toBe(true);
    if (!stopped.ok) return;
    expect(stopped.value.kept).toBe(1);
    // Putting back two details about one place is something no operation can do.
    expect(stopped.value.rolledBack).not.toHaveProperty("inverse");
    expect(stopped.value.site.name).toBe("A");
  });
});

describe("replayTransaction gives exactly the site that was returned, for every kind", () => {
  it("for a change, an undo, a redo, a restore, its undo and a stopped build, from whole sites and sites with problems", () => {
    const steps: { before: Site; after: Site; transaction: Transaction }[] = [];
    const keep = (before: Site, result: { site: Site; transaction: Transaction }) => {
      steps.push({ before, after: result.site, transaction: viaJson(result.transaction) });
      return result.site;
    };
    for (const start of [makeBakerySite(), brokenLink()]) {
      let site = freezeDeep(start);
      const log: Transaction[] = [];
      const record = (before: Site, result: { site: Site; transaction: Transaction }) => {
        log.push(viaJson(result.transaction));
        site = keep(before, result);
      };
      let n = 0;
      const next = () => (n += 1);
      record(site, accepted(site, inputOf(next(), "owner", [{ type: "setSiteName", name: "A" }])));
      if (checkInvariants(start, testRegistry).length > 0) {
        // A fix, then its undo, which returns to the site with problems.
        record(
          site,
          accepted(
            site,
            inputOf(next(), "owner", [
              { type: "setProp", sectionId: "sec_homehero", path: ["action"], value: null },
            ]),
          ),
        );
      }
      for (const step of ["undo", "redo", "undo"] as const) {
        const result = (step === "undo" ? undo : redo)(site, log, testRegistry, stampOf(next()));
        if (!result.ok) throw new Error(result.error.message);
        record(site, result.value);
      }
      const saved = accepted(
        bakerySite,
        inputOf(90, "owner", [{ type: "setSiteName", name: "Saved" }]),
      ).site;
      const version = createVersion(saved, versionMeta(next()));
      if (!version.ok) throw new Error("no version");
      const restored = restoreVersion(site, version.value, testRegistry, stampOf(next()));
      if (!restored.ok) throw new Error(restored.error.message);
      record(site, restored.value);
      const undone = undo(site, log, testRegistry, stampOf(next()));
      if (!undone.ok) throw new Error(undone.error.message);
      record(site, undone.value);
      // A stopped build.
      const open = openTransaction(site, testRegistry, "ai");
      if (!open.ok) throw new Error("not opened");
      const added = addOperation(
        open.value,
        { type: "setSiteLanguage", language: "cy" },
        testRegistry,
      );
      if (!added.ok) throw new Error(added.error.message);
      const stopped = stopTransaction(added.value.open, testRegistry, {
        ...stampOf(next()),
        label: "Build",
      });
      if (!stopped.ok || stopped.value.transaction === undefined) throw new Error("not stopped");
      record(site, { site: stopped.value.site, transaction: stopped.value.transaction });
    }
    const kinds = new Set(
      steps.map(
        (step) =>
          `${step.transaction.kind}${step.transaction.startedWithProblems === true ? " from problems" : ""}${step.transaction.endsWithProblems === true ? " to problems" : ""}`,
      ),
    );
    expect([...kinds].sort()).toEqual([
      "change",
      "change from problems",
      "change from problems to problems",
      "redo",
      "redo from problems",
      "restore",
      "restore from problems",
      "undo",
      "undo to problems",
    ]);
    for (const { before, after, transaction } of steps) {
      expect(replayTransaction(viaJson(before), transaction, testRegistry)).toStrictEqual({
        ok: true,
        value: after,
      });
    }
  });

  it("brings a site forward whatever today's blocks are, leaving their problems to the full check", () => {
    const { site, transaction } = accepted(
      bakerySite,
      inputOf(1, "owner", [{ type: "setBrand", patch: { type: { body: "test-serif" } } }]),
    );
    // After a restart, the heading's and text's font is no longer offered.
    const today = createRegistry({
      blocks: testBlocks,
      fonts: [{ id: "test-sans", label: "Test Sans" }],
    });
    expect(replayTransaction(bakerySite, viaJson(transaction), today)).toStrictEqual({
      ok: true,
      value: site,
    });
    expect(checkInvariants(site, today).map((problem) => problem.code)).toContain("unknown-font");
  });
});

describe("a version saved while the site had problems", () => {
  it("is saved, and comes back onto the same problems exactly, with undo and redo exact", () => {
    const broken = brokenLink();
    const version = createVersion(broken, versionMeta(1, "With the old link"));
    expect(version.ok).toBe(true);
    if (!version.ok) return;
    const changed = accepted(
      broken,
      inputOf(1, "owner", [{ type: "setSiteName", name: "Crumb" }]),
    ).site;
    const restored = restoreVersion(changed, viaJson(version.value), testRegistry, stampOf(2));
    if (!restored.ok) throw new Error(restored.error.message);
    expect(restored.value.site).toStrictEqual(broken);
    expect(restored.value.transaction).toMatchObject({
      startedWithProblems: true,
      endsWithProblems: true,
    });
    roundTrip(changed, restored.value.transaction, restored.value.site);
  });

  it("is refused onto a whole site, saying what it has that needs fixing", () => {
    const version = createVersion(brokenLink(), versionMeta(1, "With the old link"));
    if (!version.ok) throw new Error("no version");
    const result = restoreVersion(bakerySite, version.value, testRegistry, stampOf(2));
    expect(result).toMatchObject({
      ok: false,
      error: { code: "version-unfit", problems: [{ code: "broken-link" }] },
    });
    if (result.ok) return;
    expect(result.error.message).toBe(
      "The version “With the old link” has something that needs fixing that your site today doesn't: a link to a page or section that isn't there. Your site hasn't changed. Choose another version.",
    );
    expect(plainSentenceProblems(result.error.message)).toEqual([]);
  });

  it("brings a whole version back onto a site with details about nothing only when the owner confirms it can't be undone", () => {
    const start = withFacts(ghost);
    const version = createVersion(bakerySite, versionMeta(1));
    if (!version.ok) throw new Error("no version");
    expect(restoreVersion(start, version.value, testRegistry, stampOf(2))).toMatchObject({
      ok: false,
      error: { code: "would-not-undo" },
    });
    const restored = restoreVersion(start, version.value, testRegistry, {
      ...stampOf(3),
      final: true,
    });
    expect(restored.ok && restored.value.site).toStrictEqual(bakerySite);
    expect(restored.ok && restored.value.transaction).toMatchObject({
      kind: "restore",
      final: true,
    });
    expect(checkInvariants(restored.ok ? restored.value.site : start, testRegistry)).toEqual([]);
  });
});

describe("the words of a change that couldn't be undone", () => {
  it("are true for the AI too, which cannot confirm one", () => {
    const result = applyTransaction(
      withFacts(ghost),
      inputOf(1, "ai", [
        { type: "setSiteName", name: "A" },
        { type: "removeSection", sectionId: "sec_homexmas" },
      ]),
      testRegistry,
    );
    expect(result.ok).toBe(true);
    const ai = applyTransaction(
      withFacts(dangling),
      inputOf(2, "ai", [{ type: "removeSection", sectionId: "sec_homexmas" }]),
      testRegistry,
    );
    expect(ai).toMatchObject({ ok: false, error: { code: "would-not-undo" } });
    if (!ai.ok) {
      expect(ai.error.message).toContain("Only the site's owner can make a change like this");
      expect(ai.error.message).toContain("nothing done before it can be undone any more");
    }
  });

  it("refuse a stop the AI asks to make final, keeping the build open", () => {
    const open = openTransaction(withFacts(ghost), testRegistry, "ai");
    if (!open.ok) throw new Error("not opened");
    const added = addOperation(open.value, { type: "setSiteName", name: "A" }, testRegistry);
    if (!added.ok) throw new Error(added.error.message);
    expect(
      stopTransaction(added.value.open, testRegistry, {
        ...stampOf(1),
        label: "Build",
        final: true,
      }),
    ).toMatchObject({
      ok: false,
      error: { code: "invalid-transaction" },
    });
    expect(
      stopTransaction(added.value.open, testRegistry, { ...stampOf(1), label: "Build" }),
    ).toMatchObject({
      ok: true,
      value: { kept: 1 },
    });
  });
});

describe("an undo returning to a site with problems, after the blocks changed", () => {
  // The look's heading font, offered when the change was made and withdrawn since.
  const withdrawn = createRegistry({
    blocks: testBlocks,
    fonts: [{ id: "test-sans", label: "Test Sans" }],
  });
  const toSans = [{ type: "setBrand", patch: { type: { heading: "test-sans" } } }];

  it("is not checked at its end: it brings back the site the change started from, whatever today's blocks make of it", () => {
    const start = brokenLink();
    const { site, transaction } = accepted(start, inputOf(1, "owner", toSans));
    expect(checkInvariants(site, withdrawn).map((p) => p.code)).toEqual(["broken-link"]);
    const undone = undo(site, [viaJson(transaction)], withdrawn, stampOf(2));
    expect(undone.ok && undone.value.site).toStrictEqual(start);
    expect(checkInvariants(start, withdrawn).map((p) => p.code)).toEqual([
      "unknown-font",
      "broken-link",
    ]);
  });

  it("from a change that started whole, is refused when it would bring back what no longer fits", () => {
    const { site, transaction } = accepted(bakerySite, inputOf(1, "owner", toSans));
    expect(undo(site, [viaJson(transaction)], withdrawn, stampOf(2))).toMatchObject({
      ok: false,
      error: { code: "cannot-undo", problems: [{ code: "unknown-font" }] },
    });
  });
});

describe("a site with more problems than a check lists", () => {
  /** The bakery with 105 details to check about sections it does not have. */
  const manyFacts = withFacts(
    ...Array.from({ length: 105 }, (_, n) => ({
      id: `fact_many${n}`,
      sectionId: "sec_nothere",
      path: ["heading"],
      reason: `Guess ${n}`,
    })),
  );

  it("lists 100 but compares complete lists", () => {
    expect(checkInvariants(manyFacts, testRegistry)).toHaveLength(100);
    const fix = (n: number, id: string) =>
      applyTransaction(
        manyFacts,
        { ...inputOf(n, "owner", [{ type: "confirmFact", factId: id }]), final: true },
        testRegistry,
      );
    expect(fix(1, "fact_many0").ok).toBe(true); // listed
    expect(fix(2, "fact_many104").ok).toBe(true); // not listed
    const elsewhere = accepted(
      manyFacts,
      inputOf(3, "owner", [{ type: "movePage", pageId: "pg_about", index: 1 }]),
    );
    expect(
      undo(elsewhere.site, [viaJson(elsewhere.transaction)], testRegistry, stampOf(4)).ok,
    ).toBe(true);
    const worse = applyTransaction(
      manyFacts,
      inputOf(5, "owner", [
        {
          type: "setProp",
          sectionId: "sec_menubread",
          path: ["action"],
          value: { label: "Lost", to: { kind: "page", pageId: "pg_lost" } },
        },
      ]),
      testRegistry,
    );
    expect(worse).toMatchObject({
      ok: false,
      error: { code: "adds-problems", problems: [{ missing: { kind: "page", id: "pg_lost" } }] },
    });
  });

  it("lets a site with 110 sections of a kind the builder no longer has be changed and fixed", () => {
    const extraBlock = { ...testShowcaseBlock, type: "test-extra", label: "Test extra" };
    const then = createRegistry({ blocks: [...testBlocks, extraBlock], fonts: testFonts });
    const site = makeBakerySite();
    const template = viaJson(site.pages[3]?.sections[0]);
    for (let p = 0; p < 3; p += 1) {
      site.pages.push({
        id: `pg_old${p}` as never,
        slug: `old-${p}`,
        title: `Old ${p}`,
        description: "",
        sections: Array.from(
          { length: p < 2 ? 40 : 30 },
          (_, i) => ({ ...template, id: `sec_old${p}x${i}`, block: "test-extra" }) as never,
        ),
      });
    }
    freezeDeep(site);
    expect(checkInvariants(site, then)).toEqual([]);
    expect(checkInvariants(site, testRegistry)).toHaveLength(100);
    const moved = accepted(
      site,
      inputOf(1, "owner", [{ type: "movePage", pageId: "pg_about", index: 1 }]),
    );
    roundTrip(site, moved.transaction, moved.site);
    // Removing a listed broken section cannot be undone (no operation adds a section of a missing kind): the owner confirms it.
    const removing = inputOf(2, "owner", [{ type: "removeSection", sectionId: "sec_old0x0" }]);
    expect(applyTransaction(site, removing, testRegistry)).toMatchObject({
      ok: false,
      error: { code: "would-not-undo" },
    });
    expect(applyTransaction(site, { ...removing, final: true }, testRegistry).ok).toBe(true);
  });
});

describe("a problem counted by its places", () => {
  /** The bakery whose menu has a link to a page it does not have. */
  const menuLink = freezeDeep(
    (() => {
      const site = makeBakerySite();
      (site.shared.header.props as { menu: unknown[] }).menu.push({
        label: "Gone",
        to: { kind: "page", pageId: "pg_gone" },
      });
      return site;
    })(),
  );

  it("refuses a second link from the same section to the same missing page, and accepts moving the first", () => {
    const second = applyTransaction(
      menuLink,
      inputOf(1, "owner", [
        {
          type: "insertItem",
          sectionId: "sec_header",
          path: ["menu"],
          index: 0,
          value: { label: "Also gone", to: { kind: "page", pageId: "pg_gone" } },
        },
      ]),
      testRegistry,
    );
    expect(second).toMatchObject({ ok: false, error: { code: "adds-problems" } });
    const moved = accepted(
      menuLink,
      inputOf(2, "owner", [
        { type: "moveItem", sectionId: "sec_header", path: ["menu"], from: 5, to: 0 },
      ]),
    );
    roundTrip(menuLink, moved.transaction, moved.site);
  });
});

describe("bringing a version back when an id is used twice", () => {
  /** The bakery with the "About us" section on the contact page too, under the same id. */
  const twice = freezeDeep(
    (() => {
      const site = makeBakerySite();
      site.pages[4]?.sections.push(viaJson(site.pages[3]?.sections[0]) as never);
      return site;
    })(),
  );

  it("refuses onto a site using an id twice, saying what to do, even with final; the duplicate can be removed, then the version comes back", () => {
    const version = createVersion(bakerySite, versionMeta(1));
    if (!version.ok) throw new Error("no version");
    for (const stamp of [stampOf(2), { ...stampOf(3), final: true as const }]) {
      const result = restoreVersion(twice, version.value, testRegistry, stamp);
      expect(result).toMatchObject({
        ok: false,
        error: { code: "version-unfit", problems: [{ code: "id-taken" }] },
      });
      if (!result.ok) {
        expect(plainSentenceProblems(result.error.message)).toEqual([]);
        expect(result.error.message).toContain("First remove one of the two sections");
      }
    }
    const removing = inputOf(4, "owner", [{ type: "removeSection", sectionId: "sec_aboutstory" }]);
    expect(applyTransaction(twice, removing, testRegistry)).toMatchObject({
      ok: false,
      error: { code: "would-not-undo" },
    });
    const removed = accepted(twice, { ...removing, final: true });
    expect(checkInvariants(removed.site, testRegistry).map((p) => p.code)).not.toContain(
      "id-taken",
    );
    const restored = restoreVersion(removed.site, version.value, testRegistry, stampOf(5));
    expect(restored.ok && restored.value.site).toStrictEqual(bakerySite);
  });

  it("when a page section reuses the header's id, says to replace the header, which is accepted with final", () => {
    const site = makeBakerySite();
    site.pages[4]?.sections.push({
      ...viaJson(site.pages[3]?.sections[0]),
      id: "sec_header",
    } as never);
    freezeDeep(site);
    const version = createVersion(bakerySite, versionMeta(1));
    if (!version.ok) throw new Error("no version");
    const refused = restoreVersion(site, version.value, testRegistry, stampOf(2));
    expect(!refused.ok && refused.error.message).toContain(
      "if one of them is the section at the top or bottom of every page, replace that one",
    );
    // Removing "one of the two" reaches the header, which is never removed.
    expect(
      applyTransaction(
        site,
        inputOf(3, "owner", [{ type: "removeSection", sectionId: "sec_header" }]),
        testRegistry,
      ),
    ).toMatchObject({
      ok: false,
      error: { code: "op-refused", failed: { error: { code: "shared-section" } } },
    });
    const header = { ...viaJson(site.shared.header), id: "sec_newhead" };
    const replacing = inputOf(4, "owner", [
      { type: "replaceShared", slot: "header", section: header },
    ]);
    expect(applyTransaction(site, replacing, testRegistry)).toMatchObject({
      ok: false,
      error: { code: "would-not-undo" },
    });
    const replaced = accepted(site, { ...replacing, final: true });
    expect(checkInvariants(replaced.site, testRegistry).map((p) => p.code)).not.toContain(
      "id-taken",
    );
    const restored = restoreVersion(replaced.site, version.value, testRegistry, stampOf(5));
    expect(restored.ok && restored.value.site).toStrictEqual(bakerySite);
  });

  it("refuses a version that uses an id twice", () => {
    const version = createVersion(twice, versionMeta(1, "Twice"));
    if (!version.ok) throw new Error("no version");
    const renamed = accepted(
      twice,
      inputOf(1, "owner", [{ type: "setSiteName", name: "Other" }]),
    ).site;
    for (const site of [bakerySite, renamed]) {
      const result = restoreVersion(site, version.value, testRegistry, stampOf(2));
      expect(result).toMatchObject({ ok: false, error: { code: "version-unfit" } });
      if (!result.ok) expect(plainSentenceProblems(result.error.message)).toEqual([]);
    }
  });
});

describe("a section that no longer fits its block, whose links the check could not look at", () => {
  // The cake page goes, with the menu's link and the menu section's button; the
  // hero's button "Order a cake" still leads there.
  const removeCakes = [
    { type: "removeItem", sectionId: "sec_header", path: ["menu"], index: 2 },
    { type: "setProp", sectionId: "sec_menubread", path: ["action"], value: null },
    { type: "removePage", pageId: "pg_cakes" },
  ];
  const noSplit = createRegistry({
    blocks: testBlocks.map((block) =>
      block.type === "test-showcase"
        ? { ...block, layouts: block.layouts.filter((layout) => layout.id !== "split") }
        : block,
    ),
    fonts: testFonts,
  });
  const tight = createRegistry({
    blocks: testBlocks.map((block) =>
      block.type === "test-showcase"
        ? {
            ...block,
            layouts: block.layouts.map((layout) =>
              layout.id === "split"
                ? {
                    ...layout,
                    schema: testShowcaseSplitSchema.extend({
                      heading: field(z.string().min(1).max(13), {
                        label: "Heading",
                        help: "Short.",
                      }),
                    }),
                  }
                : layout,
            ),
            defaults: (layout: string) => ({
              ...(block.defaults(layout) as Record<string, unknown>),
              heading: "A section",
            }),
          }
        : block,
    ),
    fonts: testFonts,
  });
  const stacked = (site: Site, page: number) => {
    const props = viaJson(site.pages[page]?.sections[0]?.props) as Record<string, unknown>;
    delete props.side;
    return { ...props, items: [] };
  };
  const codes = (site: Site, registry: typeof testRegistry) =>
    checkInvariants(site, registry).map((problem) => problem.code);

  it("leaves a whole site untouched: removing the page is refused there", () => {
    expect(
      applyTransaction(bakerySite, inputOf(1, "owner", removeCakes), testRegistry),
    ).toMatchObject({
      ok: false,
      error: { code: "leaves-problems", problems: [{ code: "broken-link" }] },
    });
  });

  it.each([
    [
      "a layout withdrawn",
      noSplit,
      (site: Site) => ({
        type: "setLayout",
        sectionId: "sec_homehero",
        layout: "stacked",
        props: stacked(site, 0),
      }),
      (site: Site) => ({
        type: "setLayout",
        sectionId: "sec_aboutstory",
        layout: "stacked",
        props: stacked(site, 3),
      }),
      ["unknown-layout", "unknown-layout"],
    ],
    [
      "a content rule tightened",
      tight,
      () => ({ type: "setProp", sectionId: "sec_homehero", path: ["heading"], value: "Cakes" }),
      () => ({
        type: "setProp",
        sectionId: "sec_aboutstory",
        path: ["heading"],
        value: "Our bakery",
      }),
      ["invalid-props", "invalid-props"],
    ],
  ] as const)(
    "with %s, is fixed by accepted changes down to a whole site, never sent round",
    (_, registry, fixHero, fixAbout, start) => {
      expect(codes(bakerySite, registry)).toEqual(start);
      // Removing the page is let through: the hero's link was never looked at (from the AI too).
      expect(applyTransaction(bakerySite, inputOf(1, "ai", removeCakes), registry).ok).toBe(true);
      const removed = applyTransaction(bakerySite, inputOf(1, "owner", removeCakes), registry);
      if (!removed.ok) throw new Error(removed.error.message);
      expect(codes(removed.value.site, registry)).toEqual(start);
      const undone = undo(
        removed.value.site,
        [viaJson(removed.value.transaction)],
        registry,
        stampOf(9),
      );
      expect(undone.ok && undone.value.site).toStrictEqual(bakerySite);
      // Fixing the hero, as its problem asks, is not refused for its hidden link:
      // only because no operation can put its old form back.
      const hero = inputOf(2, "owner", [fixHero(removed.value.site)]);
      expect(applyTransaction(removed.value.site, hero, registry)).toMatchObject({
        ok: false,
        error: { code: "would-not-undo" },
      });
      const fixed = applyTransaction(removed.value.site, { ...hero, final: true }, registry);
      if (!fixed.ok) throw new Error(fixed.error.message);
      // The link now shows as an ordinary problem, with its own fix.
      const linkProblem = checkInvariants(fixed.value.site, registry).find(
        (p) => p.code === "broken-link",
      );
      expect(linkProblem?.message).toContain("The link “Order a cake”");
      const unlinked = applyTransaction(
        fixed.value.site,
        inputOf(3, "owner", [
          { type: "setProp", sectionId: "sec_homehero", path: ["action"], value: null },
        ]),
        registry,
      );
      if (!unlinked.ok) throw new Error(unlinked.error.message);
      roundTrip(fixed.value.site, unlinked.value.transaction, unlinked.value.site);
      const about = applyTransaction(
        unlinked.value.site,
        { ...inputOf(4, "owner", [fixAbout(unlinked.value.site)]), final: true },
        registry,
      );
      if (!about.ok) throw new Error(about.error.message);
      expect(codes(about.value.site, registry)).toEqual([]);
      // Undo stops at the change made knowing it can't be undone.
      const log = [
        removed.value.transaction,
        fixed.value.transaction,
        unlinked.value.transaction,
        about.value.transaction,
      ].map(viaJson);
      expect(undo(about.value.site, log, registry, stampOf(5))).toMatchObject({
        ok: false,
        error: { code: "nothing-to-undo" },
      });
    },
  );

  it("still refuses a new problem elsewhere on such a site", () => {
    const worse = applyTransaction(
      bakerySite,
      inputOf(1, "owner", [
        {
          type: "setProp",
          sectionId: "sec_menubread",
          path: ["action"],
          value: { label: "Lost", to: { kind: "page", pageId: "pg_lost" } },
        },
      ]),
      noSplit,
    );
    expect(worse).toMatchObject({ ok: false, error: { code: "adds-problems" } });
  });
});

describe("a header or footer that no longer fits, fixed by replacing it", () => {
  // Another kind of header, so the masthead's definition can be withdrawn.
  const bannerBlock = { ...testMastheadBlock, type: "test-banner", label: "Test banner" };
  const noMasthead = createRegistry({
    blocks: [bannerBlock, testBaseboardBlock, testShowcaseBlock],
    fonts: testFonts,
  });
  const url = (label: string) => ({
    label,
    to: { kind: "url", href: "https://example.com/cakes" },
  });
  // The cake page goes, with every link the check can see changed.
  const removeCakes = [
    { type: "setProp", sectionId: "sec_menubread", path: ["action"], value: null },
    { type: "setProp", sectionId: "sec_homehero", path: ["action"], value: url("Order a cake") },
    { type: "removePage", pageId: "pg_cakes" },
  ];
  const codes = (site: Site, registry: typeof testRegistry) =>
    checkInvariants(site, registry).map((problem) => problem.code);

  it("with its block withdrawn, is replaced carrying its menu, and the link it hid then shows and is fixed", () => {
    expect(codes(bakerySite, noMasthead)).toEqual(["unknown-block"]);
    const r1 = applyTransaction(bakerySite, inputOf(1, "owner", removeCakes), noMasthead);
    if (!r1.ok) throw new Error(r1.error.message);
    const banner = { ...viaJson(bakerySite.shared.header), id: "sec_banner", block: "test-banner" };
    const replacing = inputOf(2, "owner", [
      { type: "replaceShared", slot: "header", section: banner },
    ]);
    expect(applyTransaction(r1.value.site, replacing, noMasthead)).toMatchObject({
      ok: false,
      error: { code: "would-not-undo" },
    });
    const replaced = applyTransaction(r1.value.site, { ...replacing, final: true }, noMasthead);
    if (!replaced.ok) throw new Error(replaced.error.message);
    const link = checkInvariants(replaced.value.site, noMasthead);
    expect(link.map((p) => p.code)).toEqual(["broken-link"]);
    expect(link[0]?.message).toContain(
      "The link “Cake orders” in the section at the top of every page",
    );
    const unlinked = applyTransaction(
      replaced.value.site,
      inputOf(3, "owner", [
        { type: "removeItem", sectionId: "sec_banner", path: ["menu"], index: 2 },
      ]),
      noMasthead,
    );
    if (!unlinked.ok) throw new Error(unlinked.error.message);
    expect(codes(unlinked.value.site, noMasthead)).toEqual([]);
    const undone = undo(
      unlinked.value.site,
      [viaJson(unlinked.value.transaction)],
      noMasthead,
      stampOf(4),
    );
    expect(undone.ok && undone.value.site).toStrictEqual(replaced.value.site);
  });

  it("in a place it can't go, is replaced carrying its link, and the link then shows and is fixed", () => {
    // The footer slot holds a header kind of section, with the menu.
    const start = makeBakerySite();
    start.shared.footer = { ...viaJson(start.shared.header), id: "sec_footer" } as never;
    freezeDeep(start);
    expect(codes(start, testRegistry)).toEqual(["wrong-placement"]);
    const ops = [
      { type: "removeItem", sectionId: "sec_header", path: ["menu"], index: 2 },
      ...removeCakes,
    ];
    const r1 = applyTransaction(start, inputOf(1, "owner", ops), testRegistry);
    if (!r1.ok) throw new Error(r1.error.message);
    const footer = {
      id: "sec_newfoot",
      block: "test-baseboard",
      layout: "plain",
      props: {
        note: "Leeds.",
        contact: { label: "Cake orders", to: { kind: "page", pageId: "pg_cakes" } },
      },
    };
    const replaced = applyTransaction(
      r1.value.site,
      {
        ...inputOf(2, "owner", [{ type: "replaceShared", slot: "footer", section: footer }]),
        final: true,
      },
      testRegistry,
    );
    if (!replaced.ok) throw new Error(replaced.error.message);
    expect(codes(replaced.value.site, testRegistry)).toEqual(["broken-link"]);
    const unlinked = applyTransaction(
      replaced.value.site,
      inputOf(3, "owner", [
        { type: "setProp", sectionId: "sec_newfoot", path: ["contact"], value: null },
      ]),
      testRegistry,
    );
    expect(unlinked.ok && codes(unlinked.value.site, testRegistry)).toEqual([]);
  });

  it("still checks a new page section's links: one leading nowhere is refused", () => {
    const section = {
      ...viaJson(bakerySite.pages[3]?.sections[0]),
      id: "sec_new",
      props: {
        ...(viaJson(bakerySite.pages[3]?.sections[0]?.props) as object),
        action: { label: "Gone", to: { kind: "page", pageId: "pg_gone" } },
      },
    };
    expect(
      applyTransaction(
        bakerySite,
        inputOf(1, "owner", [{ type: "addSection", pageId: "pg_about", section, index: 0 }]),
        noMasthead,
      ),
    ).toMatchObject({
      ok: false,
      error: { code: "adds-problems" },
    });
  });
});

describe("what the exemption covers, and what it does not", () => {
  const noSplit = createRegistry({
    blocks: testBlocks.map((block) =>
      block.type === "test-showcase"
        ? { ...block, layouts: block.layouts.filter((layout) => layout.id !== "split") }
        : block,
    ),
    fonts: testFonts,
  });
  const heroStacked = (site: Site) => {
    const props = viaJson(site.pages[0]?.sections[0]?.props) as Record<string, unknown>;
    delete props.side;
    return {
      type: "setLayout",
      sectionId: "sec_homehero",
      layout: "stacked",
      props: { ...props, items: [] },
    };
  };
  const fixHero = (site: Site) =>
    applyTransaction(site, { ...inputOf(9, "owner", [heroStacked(site)]), final: true }, noSplit);
  const withHero = (change: (props: Record<string, unknown>, site: Site) => void): Site => {
    const site = makeBakerySite();
    change(site.pages[0]?.sections[0]?.props as Record<string, unknown>, site);
    return freezeDeep(site);
  };

  it("covers a picture the hidden section shows: its file removed, the section fixed", () => {
    const removed = applyTransaction(
      bakerySite,
      inputOf(1, "owner", [{ type: "removeAsset", assetId: "ast_shopfront" }]),
      noSplit,
    );
    if (!removed.ok) throw new Error(removed.error.message);
    const fixed = fixHero(removed.value.site);
    expect(fixed.ok).toBe(true);
    expect(fixed.ok && checkInvariants(fixed.value.site, noSplit).map((p) => p.code)).toContain(
      "missing-picture",
    );
  });

  it("covers a link to the section at the top of every page the hidden section held", () => {
    const start = withHero((props) => {
      props.action = { label: "Top", to: { kind: "section", sectionId: "sec_header" } };
    });
    const fixed = fixHero(start);
    expect(fixed.ok).toBe(true);
    expect(fixed.ok && checkInvariants(fixed.value.site, noSplit).map((p) => p.code)).toContain(
      "link-to-shared",
    );
  });

  it("counts each place by its own section, when a problem has places in a section that fits and one that doesn't", () => {
    // The menu (which fits) and the hero (which doesn't) both lead to a page that isn't there.
    const start = withHero((props, site) => {
      props.action = { label: "Gone", to: { kind: "page", pageId: "pg_gone" } };
      (site.shared.header.props as { menu: unknown[] }).menu.unshift({
        label: "Gone",
        to: { kind: "page", pageId: "pg_gone" },
      });
    });
    const fixed = fixHero(start);
    expect(fixed.ok).toBe(true);
    const problem = fixed.ok
      ? checkInvariants(fixed.value.site, noSplit).find((p) => p.code === "broken-link")
      : undefined;
    expect(problem?.places.map((place) => place.node?.id)).toEqual(["sec_header", "sec_homehero"]);
  });

  it("does not reach a section that fits and shares its id with one that doesn't", () => {
    // A stacked copy of "About us" on the home page, under the same id as the original, which no longer fits.
    const site = makeBakerySite();
    const copy = { ...viaJson(site.pages[0]?.sections[1]), id: "sec_aboutstory" };
    site.pages[0]?.sections.splice(0, 0, copy as never);
    freezeDeep(site);
    const lost = inputOf(1, "owner", [
      {
        type: "setProp",
        sectionId: "sec_aboutstory",
        path: ["action"],
        value: { label: "Lost", to: { kind: "page", pageId: "pg_lost" } },
      },
    ]);
    expect(applyTransaction(site, lost, noSplit)).toMatchObject({
      ok: false,
      error: { code: "adds-problems" },
    });
  });
});

describe("the first step for an id used twice, by what uses it", () => {
  it("for two pages: remove one, accepted with final, then the version comes back", () => {
    const site = makeBakerySite();
    site.pages.push({ ...viaJson(site.pages[3]), slug: "about-again", sections: [] } as never);
    freezeDeep(site);
    const version = createVersion(bakerySite, versionMeta(1));
    if (!version.ok) throw new Error("no version");
    const refused = restoreVersion(site, version.value, testRegistry, stampOf(2));
    expect(!refused.ok && refused.error.message).toBe(
      "A saved version can't be brought back right now, because your site has two parts the builder can't tell apart. Your site hasn't changed. First remove one of the two pages; then bring the version back.",
    );
    const removed = accepted(site, {
      ...inputOf(3, "owner", [{ type: "removePage", pageId: "pg_about" }]),
      final: true,
    });
    const restored = restoreVersion(removed.site, version.value, testRegistry, stampOf(4));
    expect(restored.ok && restored.value.site).toStrictEqual(bakerySite);
  });

  it("for two details to check: confirm one, accepted with final, then the version comes back", () => {
    const site = withFacts({
      id: "fact_loafprice",
      sectionId: "sec_header",
      path: ["siteTitle"],
      reason: "Again.",
    });
    const version = createVersion(bakerySite, versionMeta(1));
    if (!version.ok) throw new Error("no version");
    const refused = restoreVersion(site, version.value, testRegistry, stampOf(2));
    expect(!refused.ok && refused.error.message).toBe(
      "A saved version can't be brought back right now, because your site has two parts the builder can't tell apart. Your site hasn't changed. First confirm one of the two details to check; then bring the version back.",
    );
    const confirmed = accepted(site, {
      ...inputOf(3, "owner", [{ type: "confirmFact", factId: "fact_loafprice" }]),
      final: true,
    });
    const restored = restoreVersion(confirmed.site, version.value, testRegistry, stampOf(4));
    expect(restored.ok && restored.value.site).toStrictEqual(bakerySite);
  });

  it("for a mix: a general step naming each", () => {
    const site = makeBakerySite();
    site.pages.push({ ...viaJson(site.pages[3]), slug: "about-again", sections: [] } as never);
    (site.unconfirmed as unknown[]).push({
      id: "fact_loafprice",
      sectionId: "sec_header",
      path: ["siteTitle"],
      reason: "Again.",
    });
    const version = createVersion(bakerySite, versionMeta(1));
    if (!version.ok) throw new Error("no version");
    const refused = restoreVersion(freezeDeep(site), version.value, testRegistry, stampOf(2));
    expect(!refused.ok && refused.error.message).toContain(
      "First deal with each pair: remove one of two sections or pages, replace the section at the top or bottom of every page, or confirm one of two details to check; then bring the version back.",
    );
  });
});

describe("a section that does not fit, sharing its id with one that does", () => {
  const noSplit = createRegistry({
    blocks: testBlocks.map((block) =>
      block.type === "test-showcase"
        ? { ...block, layouts: block.layouts.filter((layout) => layout.id !== "split") }
        : block,
    ),
    fonts: testFonts,
  });
  // The cake page goes, with the menu's link and the menu section's button; the
  // hero's button "Order a cake" still leads there, unseen while the hero doesn't fit.
  const removeCakes = [
    { type: "removeItem", sectionId: "sec_header", path: ["menu"], index: 2 },
    { type: "setProp", sectionId: "sec_menubread", path: ["action"], value: null },
    { type: "removePage", pageId: "pg_cakes" },
  ];
  /** The bakery with a copy of "Baked this morning" (which fits, and links to the menu) under `id`, put on page `page` at `index`. */
  const withCopy = (id: string, page: number, index: number): Site => {
    const site = makeBakerySite();
    const copy = { ...viaJson(site.pages[0]?.sections[1]), id };
    site.pages[page]?.sections.splice(index, 0, copy as never);
    return freezeDeep(site);
  };
  /** Choosing the stacked layout for the section at `index` on the page `pageId`, keeping what it says. */
  const stackedAt = (site: Site, pageId: string, index: number) => {
    const section = site.pages.find((page) => page.id === pageId)?.sections[index];
    const props = viaJson(section?.props) as Record<string, unknown>;
    delete props.side;
    return {
      type: "setLayout",
      sectionId: section?.id,
      layout: "stacked",
      props: { ...props, items: [] },
    };
  };
  const codes = (site: Site) => checkInvariants(site, noSplit).map((problem) => problem.code);
  const lostLink = (sectionId: string) => ({
    type: "setProp",
    sectionId,
    path: ["action"],
    value: { label: "Lost", to: { kind: "page", pageId: "pg_lost" } },
  });
  let n = 100;
  /** Applies a change as `actor`; with `confirm`, it must first be refused as one that can't be undone, then is sent with `final`. */
  const apply = (site: Site, actor: "owner" | "ai", ops: unknown[], confirm = false) => {
    n += 1;
    const input = inputOf(n, actor, ops);
    const first = applyTransaction(site, input, noSplit);
    if (!confirm) return first;
    expect(first).toMatchObject({ ok: false, error: { code: "would-not-undo" } });
    return applyTransaction(site, { ...input, id: stampOf(n + 500).id, final: true }, noSplit);
  };
  const step = (site: Site, ops: unknown[], confirm = false) => {
    const result = apply(site, "owner", ops, confirm);
    if (!result.ok) throw new Error(`refused: ${result.error.message}`);
    if (confirm) expect(result.value.transaction).toMatchObject({ final: true });
    else expect(result.value.transaction).not.toHaveProperty("final");
    return result.value;
  };
  /** Undo gives the site before exactly, and redo the site after (the log through JSON). */
  const exact = (before: Site, made: { site: Site; transaction: Transaction }) => {
    const log = [viaJson(made.transaction)];
    const undone = undo(made.site, log, noSplit, stampOf(90));
    expect(undone.ok && undone.value.site).toStrictEqual(before);
    if (!undone.ok) return;
    log.push(viaJson(undone.value.transaction));
    const redone = redo(undone.value.site, log, noSplit, stampOf(91));
    expect(redone.ok && redone.value.site).toStrictEqual(made.site);
  };
  /** Refused as adding a problem, whether or not the owner confirms it can't be undone. */
  const addsEvenWithFinal = (site: Site, ops: unknown[]) => {
    n += 1;
    const input = inputOf(n, "owner", ops);
    const plain = applyTransaction(site, input, noSplit);
    const confirmed = applyTransaction(site, { ...input, final: true }, noSplit);
    expect(plain).toMatchObject({ ok: false, error: { code: "adds-problems" } });
    expect(confirmed).toMatchObject({ ok: false, error: { code: "adds-problems" } });
    return confirmed.ok ? "" : confirmed.error.message;
  };
  const message = (site: Site, code: string) =>
    checkInvariants(site, noSplit).find((problem) => problem.code === code)?.message ?? "";

  it("listed first in the site, is fixed by accepted changes down to a whole site, never sent round", () => {
    // The hero no longer fits; the copy on "Find us" uses its id.
    const start = withCopy("sec_homehero", 4, 1);
    expect(codes(start)).toEqual(["id-taken", "unknown-layout", "unknown-layout"]);
    const removed = step(start, removeCakes);
    exact(start, removed);
    // The hero's problem: "Choose one of its layouts". Its hidden link then shows.
    expect(message(removed.site, "unknown-layout")).toContain("Choose one of its layouts.");
    const fixed = step(removed.site, [stackedAt(removed.site, "pg_home", 0)], true);
    expect(codes(fixed.site)).toEqual(["id-taken", "unknown-layout", "broken-link"]);
    const link = message(fixed.site, "broken-link");
    expect(link).toContain("The link “Order a cake” in the first “Test showcase” section");
    expect(link).toContain("Choose another page for it, or remove the link.");
    const unlinked = step(fixed.site, [
      { type: "setProp", sectionId: "sec_homehero", path: ["action"], value: null },
    ]);
    exact(fixed.site, unlinked);
    // The id's problem: "Remove one of them". Removing reaches the first, the hero.
    expect(message(unlinked.site, "id-taken")).toContain("Remove one of them and add it again.");
    const apart = step(unlinked.site, [{ type: "removeSection", sectionId: "sec_homehero" }], true);
    expect(codes(apart.site)).toEqual(["unknown-layout"]);
    const about = step(apart.site, [stackedAt(apart.site, "pg_about", 0)], true);
    expect(codes(about.site)).toEqual([]);
  });

  it("listed after the one that fits, is fixed by accepted changes down to a whole site, never sent round", () => {
    // A copy under the hero's id comes first on the home page; the hero, which no longer fits, after it.
    const start = withCopy("sec_homehero", 0, 0);
    expect(codes(start)).toEqual(["id-taken", "unknown-layout", "unknown-layout"]);
    const removed = step(start, removeCakes);
    exact(start, removed);
    // An operation naming the id reaches the copy first, so the id's own advice
    // comes first: "Remove one of them".
    expect(message(removed.site, "id-taken")).toContain("Remove one of them and add it again.");
    const apart = step(removed.site, [{ type: "removeSection", sectionId: "sec_homehero" }], true);
    expect(codes(apart.site)).toEqual(["unknown-layout", "unknown-layout"]);
    const fixed = step(apart.site, [stackedAt(apart.site, "pg_home", 0)], true);
    expect(codes(fixed.site)).toEqual(["unknown-layout", "broken-link"]);
    expect(message(fixed.site, "broken-link")).toContain("The link “Order a cake”");
    const unlinked = step(fixed.site, [
      { type: "setProp", sectionId: "sec_homehero", path: ["action"], value: null },
    ]);
    exact(fixed.site, unlinked);
    const about = step(unlinked.site, [stackedAt(unlinked.site, "pg_about", 0)], true);
    expect(codes(about.site)).toEqual([]);
    // Both in one change: the copy removed and the hero fixed, its link then showing.
    const both = step(
      removed.site,
      [{ type: "removeSection", sectionId: "sec_homehero" }, stackedAt(removed.site, "pg_home", 1)],
      true,
    );
    expect(codes(both.site)).toEqual(["unknown-layout", "broken-link"]);
  });

  it("does not let a link leading nowhere into the one that fits, for the owner or the AI", () => {
    // The copy that fits first (round 4's case), then after the one that doesn't.
    for (const start of [withCopy("sec_homehero", 0, 0), withCopy("sec_homehero", 4, 1)]) {
      const first = start.pages[0]?.sections[0]?.layout === "stacked";
      for (const actor of ["owner", "ai"] as const) {
        if (first) {
          expect(apply(start, actor, [lostLink("sec_homehero")])).toMatchObject({
            ok: false,
            error: { code: "adds-problems", problems: [{ code: "broken-link" }] },
          });
        }
        // The page the copy links to removed, with every other link to it fixed.
        const menuGone = apply(start, actor, [
          { type: "removeItem", sectionId: "sec_header", path: ["menu"], index: 1 },
          { type: "setProp", sectionId: "sec_homebaked", path: ["action"], value: null },
          { type: "removePage", pageId: "pg_menu" },
        ]);
        expect(menuGone).toMatchObject({ ok: false, error: { code: "adds-problems" } });
        expect(!menuGone.ok && menuGone.error.message).toContain("The link “See the menu”");
      }
    }
  });

  it("knows the one that doesn't fit by its rank among the two, not by its place on the page", () => {
    // A section added above both moves the copy that fits to where the hero was.
    const start = withCopy("sec_homehero", 0, 0);
    const fresh = { ...viaJson(bakerySite.pages[0]?.sections[1]), id: "sec_fresh" };
    delete (fresh.props as Record<string, unknown>).action;
    const added = { type: "addSection", pageId: "pg_home", index: 0, section: fresh };
    for (const actor of ["owner", "ai"] as const) {
      for (const ops of [
        [added, lostLink("sec_homehero")],
        [lostLink("sec_homehero"), added],
      ]) {
        expect(apply(start, actor, ops)).toMatchObject({
          ok: false,
          error: { code: "adds-problems", problems: [{ code: "broken-link" }] },
        });
      }
    }
    // A section added above both, the hero then fixed: its hidden link is still its own.
    const moved = step(withCopy("sec_homehero", 4, 1), [
      ...removeCakes,
      { type: "addSection", pageId: "pg_home", index: 0, section: fresh },
    ]);
    const fixed = step(moved.site, [stackedAt(moved.site, "pg_home", 1)], true);
    expect(codes(fixed.site)).toEqual(["id-taken", "unknown-layout", "broken-link"]);
  });

  it("with three using the id, gives the exemption to none once one of them is gone", () => {
    // Copies on the home page and on "Find us", the hero (which doesn't fit) between them.
    const site = makeBakerySite();
    const copy = { ...viaJson(site.pages[0]?.sections[1]), id: "sec_homehero" };
    site.pages[0]?.sections.splice(0, 0, viaJson(copy) as never);
    site.pages[4]?.sections.push(viaJson(copy) as never);
    freezeDeep(site);
    // The first copy removed and the menu page gone: the last copy's link to it is counted.
    expect(
      addsEvenWithFinal(site, [
        { type: "removeSection", sectionId: "sec_homehero" },
        { type: "removeItem", sectionId: "sec_header", path: ["menu"], index: 1 },
        { type: "setProp", sectionId: "sec_homebaked", path: ["action"], value: null },
        { type: "removePage", pageId: "pg_menu" },
      ]),
    ).toContain(
      "The link “See the menu” in the second “Test showcase” section on the page “Find us”",
    );
  });

  it("gives it to no section in the header's place: the header left with the id is checked as before", () => {
    // A copy of the hero (which doesn't fit) on "Find us" uses the header's id.
    const site = makeBakerySite();
    site.pages[4]?.sections.push({
      ...viaJson(site.pages[0]?.sections[0]),
      id: "sec_header",
    } as never);
    freezeDeep(site);
    expect(codes(site)).toEqual(["id-taken", "unknown-layout", "unknown-layout", "unknown-layout"]);
    // Removing "Find us" takes the copy away, and the header's link to the page leads nowhere.
    expect(addsEvenWithFinal(site, [{ type: "removePage", pageId: "pg_contact" }])).toContain(
      "The link “Find us” in the section at the top of every page",
    );
  });

  /** The site with what `damage` does to it, as a file might hold it. */
  const damaged = (site: Site, damage: (raw: Site) => void): Site => {
    const raw = viaJson(site);
    damage(raw);
    return freezeDeep(raw);
  };

  it("when both lead to the same missing page, is fixed down to a whole site, never sent round", () => {
    // The copy on "Find us" links to the cake page too; the file no longer has it.
    const start = damaged(withCopy("sec_homehero", 4, 1), (raw) => {
      raw.pages = raw.pages.filter((page) => page.id !== "pg_cakes");
      const header = raw.shared.header.props as { menu: { to: { pageId?: string } }[] };
      header.menu = header.menu.filter((entry) => entry.to.pageId !== "pg_cakes");
      delete (raw.pages[1]?.sections[0]?.props as Record<string, unknown>).action;
      (raw.pages[3]?.sections[1]?.props as Record<string, unknown>).action = {
        label: "Order a cake",
        to: { kind: "page", pageId: "pg_cakes" },
      };
    });
    expect(codes(start)).toEqual(["id-taken", "unknown-layout", "unknown-layout", "broken-link"]);
    // The hero's problem: "Choose one of its layouts". Its link then shows beside the copy's.
    const fixed = step(start, [stackedAt(start, "pg_home", 0)], true);
    expect(codes(fixed.site)).toEqual(["id-taken", "unknown-layout", "broken-link"]);
    const links = message(fixed.site, "broken-link");
    expect(links).toContain("The link “Order a cake” in the first “Test showcase” section");
    expect(links).toContain("Choose another page for it, or remove the link.");
    const unlinked = step(fixed.site, [
      { type: "setProp", sectionId: "sec_homehero", path: ["action"], value: null },
    ]);
    exact(fixed.site, unlinked);
    expect(codes(unlinked.site)).toEqual(["id-taken", "unknown-layout", "broken-link"]);
    // The copy's link is reached once the id's own advice is followed: "Remove one of them".
    const apart = step(unlinked.site, [{ type: "removeSection", sectionId: "sec_homehero" }], true);
    expect(codes(apart.site)).toEqual(["unknown-layout", "broken-link"]);
    const copyUnlinked = step(apart.site, [
      { type: "setProp", sectionId: "sec_homehero", path: ["action"], value: null },
    ]);
    exact(apart.site, copyUnlinked);
    const about = step(copyUnlinked.site, [stackedAt(copyUnlinked.site, "pg_about", 0)], true);
    expect(codes(about.site)).toEqual([]);
  });

  it("when both show the same missing picture, is fixed down to a whole site, never sent round", () => {
    // The copy on "Find us" shows the shop front too; the file no longer has it.
    const start = damaged(withCopy("sec_homehero", 4, 1), (raw) => {
      delete (raw.assets as Record<string, unknown>).ast_shopfront;
      (raw.pages[4]?.sections[1]?.props as Record<string, unknown>).picture = {
        assetId: "ast_shopfront",
        alt: "The shop front",
      };
    });
    expect(codes(start)).toEqual([
      "id-taken",
      "unknown-layout",
      "unknown-layout",
      "missing-picture",
    ]);
    const placeholder = { alt: "", wanted: "The shop front" };
    const fixed = step(start, [stackedAt(start, "pg_home", 0)], true);
    expect(codes(fixed.site)).toEqual(["id-taken", "unknown-layout", "missing-picture"]);
    expect(message(fixed.site, "missing-picture")).toContain("isn't in your site any more");
    const replaced = step(fixed.site, [
      { type: "setProp", sectionId: "sec_homehero", path: ["picture"], value: placeholder },
    ]);
    exact(fixed.site, replaced);
    const apart = step(replaced.site, [{ type: "removeSection", sectionId: "sec_homehero" }], true);
    expect(codes(apart.site)).toEqual(["unknown-layout", "missing-picture"]);
    const copyReplaced = step(apart.site, [
      { type: "setProp", sectionId: "sec_homehero", path: ["picture"], value: placeholder },
    ]);
    exact(apart.site, copyReplaced);
    const about = step(copyReplaced.site, [stackedAt(copyReplaced.site, "pg_about", 0)], true);
    expect(codes(about.site)).toEqual([]);
  });
});

describe("a header that does not fit, whose id a page section also uses", () => {
  const bannerBlock = { ...testMastheadBlock, type: "test-banner", label: "Test banner" };
  const noMasthead = createRegistry({
    blocks: [bannerBlock, testBaseboardBlock, testShowcaseBlock],
    fonts: testFonts,
  });
  // A copy of "Baked this morning" (which fits, and links to the menu) on "Find us", under the header's id.
  const start = freezeDeep(
    (() => {
      const site = makeBakerySite();
      site.pages[4]?.sections.push({
        ...viaJson(site.pages[0]?.sections[1]),
        id: "sec_header",
      } as never);
      return site;
    })(),
  );
  const codes = (site: Site) => checkInvariants(site, noMasthead).map((problem) => problem.code);

  it("keeps the header's exemption: replaced carrying its menu, the link it hid shows and is fixed", () => {
    expect(codes(start)).toEqual(["id-taken", "unknown-block"]);
    // The cake page goes with every link the check can see changed; the header's stays hidden.
    const removed = applyTransaction(
      start,
      inputOf(1, "owner", [
        { type: "setProp", sectionId: "sec_menubread", path: ["action"], value: null },
        {
          type: "setProp",
          sectionId: "sec_homehero",
          path: ["action"],
          value: { label: "Order a cake", to: { kind: "url", href: "https://example.com/cakes" } },
        },
        { type: "removePage", pageId: "pg_cakes" },
      ]),
      noMasthead,
    );
    if (!removed.ok) throw new Error(removed.error.message);
    const banner = { ...viaJson(start.shared.header), id: "sec_banner", block: "test-banner" };
    const replacing = inputOf(2, "owner", [
      { type: "replaceShared", slot: "header", section: banner },
    ]);
    expect(applyTransaction(removed.value.site, replacing, noMasthead)).toMatchObject({
      ok: false,
      error: { code: "would-not-undo" },
    });
    const replaced = applyTransaction(
      removed.value.site,
      { ...replacing, final: true },
      noMasthead,
    );
    if (!replaced.ok) throw new Error(replaced.error.message);
    expect(codes(replaced.value.site)).toEqual(["broken-link"]);
    expect(checkInvariants(replaced.value.site, noMasthead)[0]?.message).toContain(
      "The link “Cake orders” in the section at the top of every page",
    );
    const unlinked = applyTransaction(
      replaced.value.site,
      inputOf(3, "owner", [
        { type: "removeItem", sectionId: "sec_banner", path: ["menu"], index: 2 },
      ]),
      noMasthead,
    );
    expect(unlinked.ok && codes(unlinked.value.site)).toEqual([]);
  });

  it("still counts the page section's links, for the owner and the AI", () => {
    for (const actor of ["owner", "ai"] as const) {
      const result = applyTransaction(
        start,
        inputOf(4, actor, [
          { type: "setProp", sectionId: "sec_homebaked", path: ["action"], value: null },
          { type: "removePage", pageId: "pg_menu" },
        ]),
        noMasthead,
      );
      expect(result).toMatchObject({ ok: false, error: { code: "adds-problems" } });
      expect(!result.ok && result.error.message).toContain(
        "The link “See the menu” in the second “Test showcase” section on the page “Find us”",
      );
    }
  });

  it("fixed in place, when the page section leads to the same missing page, is fixed down to a whole site, never sent round", () => {
    // A rule tightened since: the menu may hold four entries, and has five.
    const shortMenu = testMastheadSchema.extend({
      menu: field(z.array(testMastheadSchema.shape.menu.element).max(4), {
        label: "Menu",
        help: "Short.",
      }),
    });
    const tightMenu = createRegistry({
      blocks: testBlocks.map((block) =>
        block.type === "test-masthead"
          ? { ...block, layouts: [{ id: "bar", label: "Test bar", schema: shortMenu }] }
          : block,
      ),
      fonts: testFonts,
    });
    const codesNow = (site: Site) =>
      checkInvariants(site, tightMenu).map((problem) => problem.code);
    // The file has no cake page; the header's menu (hidden) and the page section under its id still lead there.
    const raw = viaJson(start);
    raw.pages = raw.pages.filter((page) => page.id !== "pg_cakes");
    delete (raw.pages[1]?.sections[0]?.props as Record<string, unknown>).action;
    (raw.pages[0]?.sections[0]?.props as Record<string, unknown>).action = {
      label: "Order a cake",
      to: { kind: "phone", number: "0113 496 0000" },
    };
    (raw.pages[3]?.sections[1]?.props as Record<string, unknown>).action = {
      label: "Order a cake",
      to: { kind: "page", pageId: "pg_cakes" },
    };
    const site = freezeDeep(raw);
    expect(codesNow(site)).toEqual(["id-taken", "invalid-props", "broken-link"]);
    let n = 200;
    const change = (from: Site, ops: unknown[], final?: true) => {
      n += 1;
      const input = inputOf(n, "owner", ops);
      if (final) {
        expect(applyTransaction(from, input, tightMenu)).toMatchObject({
          ok: false,
          error: { code: "would-not-undo" },
        });
      }
      const result = applyTransaction(from, final ? { ...input, final } : input, tightMenu);
      if (!result.ok) throw new Error(`refused: ${result.error.message}`);
      if (!final) {
        const undone = undo(
          result.value.site,
          [viaJson(result.value.transaction)],
          tightMenu,
          stampOf(n + 500),
        );
        expect(undone.ok && undone.value.site).toStrictEqual(from);
      }
      return result.value.site;
    };
    // The header's problem: "Remove some so there are 4 or fewer". Its link to the cake page then shows.
    const shortened = change(
      site,
      [{ type: "removeItem", sectionId: "sec_header", path: ["menu"], index: 4 }],
      true,
    );
    expect(codesNow(shortened)).toEqual(["id-taken", "broken-link"]);
    const unlinked = change(shortened, [
      { type: "removeItem", sectionId: "sec_header", path: ["menu"], index: 2 },
    ]);
    expect(codesNow(unlinked)).toEqual(["id-taken", "broken-link"]);
    // Removing reaches the header, which says to choose another kind of section for it: a replacement, under a new id.
    const removing = applyTransaction(
      unlinked,
      inputOf(250, "owner", [{ type: "removeSection", sectionId: "sec_header" }]),
      tightMenu,
    );
    expect(!removing.ok && removing.error.message).toContain(
      "choose another kind of section for it",
    );
    const header = { ...viaJson(unlinked.shared.header), id: "sec_newhead" };
    const replaced = change(
      unlinked,
      [{ type: "replaceShared", slot: "header", section: header }],
      true,
    );
    expect(codesNow(replaced)).toEqual(["broken-link"]);
    const whole = change(replaced, [
      { type: "setProp", sectionId: "sec_header", path: ["action"], value: null },
    ]);
    expect(codesNow(whole)).toEqual([]);
  });
});

describe("the first step for two pages sharing an id, the first being the home page", () => {
  // A copy of the home page, with an address of its own and no sections.
  const start = freezeDeep(
    (() => {
      const site = makeBakerySite();
      site.pages.push({ ...viaJson(site.pages[0]), slug: "home-again", sections: [] } as never);
      return site;
    })(),
  );
  const version = createVersion(bakerySite, versionMeta(1));

  it("says to make another page the home page first, which is accepted; the step it names then is, and the version comes back", () => {
    if (!version.ok) throw new Error("no version");
    const refused = restoreVersion(start, version.value, testRegistry, stampOf(2));
    expect(!refused.ok && refused.error.message).toBe(
      "A saved version can't be brought back right now, because your site has two parts the builder can't tell apart. Your site hasn't changed. First remove one of the two pages and, at the same time, make another page the home page; then bring the version back.",
    );
    expect(!refused.ok && plainSentenceProblems(refused.error.message)).toEqual([]);
    // Removing first would leave no home page.
    const removing = inputOf(3, "owner", [{ type: "removePage", pageId: "pg_home" }]);
    for (const input of [removing, { ...removing, final: true as const }]) {
      expect(applyTransaction(start, input, testRegistry)).toMatchObject({
        ok: false,
        error: { code: "adds-problems", problems: [{ code: "no-home-page" }] },
      });
    }
    // Another page made the home page: both addresses in one change, which can be undone.
    const home = accepted(
      start,
      inputOf(4, "owner", [
        { type: "updatePage", pageId: "pg_home", patch: { slug: "old-home" } },
        { type: "updatePage", pageId: "pg_contact", patch: { slug: "" } },
      ]),
    );
    expect(home.transaction).not.toHaveProperty("final");
    roundTrip(start, home.transaction, home.site);
    const removed = accepted(home.site, { ...inputOf(5, "owner", removing.ops), final: true });
    expect(checkInvariants(removed.site, testRegistry)).toEqual([]);
    const restored = restoreVersion(removed.site, version.value, testRegistry, stampOf(6));
    expect(restored.ok && restored.value.site).toStrictEqual(bakerySite);
  });

  it("is also done in one change that removes the page and makes the other one the home page", () => {
    if (!version.ok) throw new Error("no version");
    const removed = accepted(start, {
      ...inputOf(7, "owner", [
        { type: "removePage", pageId: "pg_home" },
        { type: "updatePage", pageId: "pg_home", patch: { slug: "" } },
      ]),
      final: true,
    });
    expect(checkInvariants(removed.site, testRegistry)).toEqual([]);
    const restored = restoreVersion(removed.site, version.value, testRegistry, stampOf(8));
    expect(restored.ok && restored.value.site).toStrictEqual(bakerySite);
  });

  it("needs no other step when the second of the two is the home page", () => {
    if (!version.ok) throw new Error("no version");
    const site = makeBakerySite();
    (site.pages[0] as { slug: string }).slug = "old-home";
    site.pages.push({ ...viaJson(site.pages[0]), slug: "", sections: [] } as never);
    freezeDeep(site);
    const removed = accepted(site, {
      ...inputOf(10, "owner", [{ type: "removePage", pageId: "pg_home" }]),
      final: true,
    });
    expect(checkInvariants(removed.site, testRegistry)).toEqual([]);
    const restored = restoreVersion(removed.site, version.value, testRegistry, stampOf(11));
    expect(restored.ok && restored.value.site).toStrictEqual(bakerySite);
  });

  it("words the step for a mix plainly", () => {
    if (!version.ok) throw new Error("no version");
    const site = makeBakerySite();
    site.pages.push({ ...viaJson(site.pages[3]), slug: "about-again", sections: [] } as never);
    site.pages[4]?.sections.push(viaJson(site.pages[3]?.sections[0]) as never);
    const refused = restoreVersion(freezeDeep(site), version.value, testRegistry, stampOf(9));
    expect(!refused.ok && refused.error.message).toContain("First deal with each pair:");
    expect(!refused.ok && plainSentenceProblems(refused.error.message)).toEqual([]);
  });

  it("names the step the site's own problem names, in the same words, whatever else is on the site", () => {
    const copy = (site: Site, title: string, slug: string) =>
      ({ ...viaJson(site.pages[0]), title, slug, sections: [] }) as never;
    const twin = makeMinimalSite();
    twin.pages.push(copy(twin, "Home again", "again"));
    const triplets = makeMinimalSite();
    triplets.pages.push(copy(triplets, "Two", "two"), copy(triplets, "Three", "three"));
    const threeAmongOthers = makeBakerySite();
    threeAmongOthers.pages.push(
      copy(threeAmongOthers, "Two", "two"),
      copy(threeAmongOthers, "Three", "three"),
    );
    const mixed = makeBakerySite();
    mixed.pages.push(copy(mixed, "Home again", "again"));
    (mixed.unconfirmed as unknown[]).push({
      id: "fact_loafprice",
      sectionId: "sec_header",
      path: ["siteTitle"],
      reason: "Again.",
    });
    const cases: [Site, string, string][] = [
      [
        twin,
        "the other one",
        "First remove one of the two pages and, at the same time, make the other one the home page; then bring the version back.",
      ],
      [
        triplets,
        "the page “Two”, the second of them in the menu,",
        "First remove one of the pages the builder can't tell apart and, at the same time, make the page “Two”, the second of them in the menu, the home page; then bring the version back.",
      ],
      [
        threeAmongOthers,
        "a page that isn't one of these",
        "First remove one of the pages the builder can't tell apart and, at the same time, make a page that isn't one of these the home page; then bring the version back.",
      ],
      [
        mixed,
        "another page",
        "First deal with each pair: remove one of two sections or pages (for the pages that include your home page, remove one of them and, at the same time, make another page the home page), replace the section at the top or bottom of every page, or confirm one of two details to check; then bring the version back.",
      ],
    ];
    for (const [site, made, words] of cases) {
      freezeDeep(site);
      const step = `and, at the same time, make ${made} the home page`;
      const own = checkInvariants(site, testRegistry).find(
        (problem) => problem.code === "id-taken" && problem.places[0]?.node?.kind === "page",
      );
      expect(own?.message).toContain(`Remove one of them ${step}.`);
      const saved = createVersion(
        site.id === bakerySite.id ? bakerySite : minimalSite,
        versionMeta(1),
      );
      if (!saved.ok) throw new Error("no version");
      const refused = restoreVersion(site, saved.value, testRegistry, stampOf(12));
      expect(!refused.ok && refused.error.message).toContain(` ${words}`);
      expect(!refused.ok && plainSentenceProblems(refused.error.message)).toEqual([]);
    }
    // Three copies of a page that isn't the home page: no home page step, and not "the two pages".
    const threeAbout = makeBakerySite();
    threeAbout.pages.push(
      { ...viaJson(threeAbout.pages[3]), slug: "about-2", sections: [] } as never,
      { ...viaJson(threeAbout.pages[3]), slug: "about-3", sections: [] } as never,
    );
    const bakeryVersion = createVersion(bakerySite, versionMeta(1));
    if (!bakeryVersion.ok) throw new Error("no version");
    const threeRefused = restoreVersion(
      freezeDeep(threeAbout),
      bakeryVersion.value,
      testRegistry,
      stampOf(15),
    );
    expect(!threeRefused.ok && threeRefused.error.message).toContain(
      " First remove one of the pages the builder can't tell apart; then bring the version back.",
    );
    // The step works in one change where every page uses the id: the version then comes back.
    const removed = accepted(twin, {
      ...inputOf(13, "owner", [
        { type: "removePage", pageId: "pg_only" },
        { type: "updatePage", pageId: "pg_only", patch: { slug: "" } },
      ]),
      final: true,
    });
    expect(checkInvariants(removed.site, testRegistry)).toEqual([]);
    const version = createVersion(minimalSite, versionMeta(1));
    if (!version.ok) throw new Error("no version");
    const restored = restoreVersion(removed.site, version.value, testRegistry, stampOf(14));
    expect(restored.ok && restored.value.site).toStrictEqual(minimalSite);
  });
});
