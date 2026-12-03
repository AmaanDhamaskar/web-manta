import { describe, expect, it } from "vitest";

import {
  bakerySite,
  makeBakerySite,
  testBlocks,
  testFonts,
  testRegistry,
  testShowcaseBlock,
} from "../fixtures";
import { seededRandom } from "../ids";
import { freezeDeep, plainSentenceProblems } from "../ops/test-support";
import { createRegistry, type BlockRegistry } from "../registry";
import type { Section, Site } from "../schema/site";
import { historyCursor, redo, replayTransaction, undo } from "./log";
import type { Transaction } from "./schema";
import { inputOf, stampOf, viaJson } from "./test-support";
import { applyTransaction } from "./transaction";

/** A project's history as M1-T04 keeps it: the site after the log, and the log through JSON. */
class Project {
  site: Site;
  log: Transaction[] = [];
  n = 0;
  constructor(
    site: Site,
    readonly registry: BlockRegistry = testRegistry,
  ) {
    this.site = freezeDeep(site);
  }
  private keep(result: { site: Site; transaction: Transaction }) {
    this.log.push(freezeDeep(viaJson(result.transaction)));
    this.site = freezeDeep(result.site);
    return result.transaction;
  }
  change(ops: unknown[], actor: "owner" | "ai" = "owner", label?: string) {
    this.n += 1;
    const result = applyTransaction(this.site, inputOf(this.n, actor, ops, label), this.registry);
    if (!result.ok) throw new Error(result.error.message);
    return this.keep(result.value);
  }
  undo() {
    this.n += 1;
    const result = undo(this.site, this.log, this.registry, stampOf(this.n));
    if (result.ok) this.keep(result.value);
    return result;
  }
  redo() {
    this.n += 1;
    const result = redo(this.site, this.log, this.registry, stampOf(this.n));
    if (result.ok) this.keep(result.value);
    return result;
  }
  cursor() {
    const cursor = historyCursor(this.log);
    if (!cursor.ok) throw new Error(cursor.error.message);
    return cursor.value;
  }
}

const rename = (name: string) => [{ type: "setSiteName", name }];

describe("undo and redo in a log that is never rewritten", () => {
  it("says what undo and redo would do next, from the log alone", () => {
    const project = new Project(makeBakerySite());
    expect(project.cursor()).toStrictEqual({});
    project.change(rename("A"), "owner", "Renamed the site");
    project.change(
      [{ type: "updatePage", pageId: "pg_about", patch: { title: "Story" } }],
      "ai",
      "Renamed a page",
    );
    expect(project.cursor()).toStrictEqual({
      undo: { transactionId: "tx_t2", label: "Renamed a page" },
    });
    project.undo();
    expect(project.cursor()).toStrictEqual({
      undo: { transactionId: "tx_t1", label: "Renamed the site" },
      redo: { transactionId: "tx_t3", label: "Renamed a page" },
    });
  });

  it("walks further back with each undo and forward with each redo, exactly", () => {
    const project = new Project(makeBakerySite());
    const sites = [project.site];
    for (const name of ["A", "B", "C"]) {
      project.change(rename(name));
      sites.push(project.site);
    }
    for (const index of [2, 1, 0]) {
      expect(project.undo().ok).toBe(true);
      expect(project.site).toStrictEqual(sites[index]);
    }
    expect(project.undo()).toMatchObject({ ok: false, error: { code: "nothing-to-undo" } });
    for (const index of [1, 2, 3]) {
      expect(project.redo().ok).toBe(true);
      expect(project.site).toStrictEqual(sites[index]);
    }
    expect(project.redo()).toMatchObject({ ok: false, error: { code: "nothing-to-redo" } });
  });

  it("ends the redo side with a new change, keeping everything in the log", () => {
    const project = new Project(makeBakerySite());
    project.change(rename("A"));
    project.change(rename("B"));
    project.undo();
    expect(project.cursor().redo).toBeDefined();
    const before = project.log.length;
    project.change(rename("C"));
    expect(project.log).toHaveLength(before + 1);
    expect(project.log.map((transaction) => transaction.kind)).toEqual([
      "change",
      "change",
      "undo",
      "change",
    ]);
    expect(project.cursor()).toStrictEqual({ undo: { transactionId: "tx_t4", label: "Change 4" } });
    // Undo walks back over the new change, then to the change before the one undone.
    project.undo();
    expect(project.site.name).toBe("A");
    project.undo();
    expect(project.site).toStrictEqual(bakerySite);
  });

  it("treats undoing an undo as redo, and undoing a redo as undoing the change again", () => {
    const project = new Project(makeBakerySite());
    project.change(rename("A"), "owner", "Renamed the site");
    const undone = project.undo();
    const redone = project.redo();
    expect(undone.ok && redone.ok).toBe(true);
    if (!undone.ok || !redone.ok) return;
    expect(undone.value.transaction).toMatchObject({
      kind: "undo",
      undoes: "tx_t1",
      actor: "owner",
      label: "Renamed the site",
    });
    expect(redone.value.transaction).toMatchObject({
      kind: "redo",
      undoes: "tx_t2",
      label: "Renamed the site",
    });
    expect(project.cursor()).toStrictEqual({
      undo: { transactionId: "tx_t3", label: "Renamed the site" },
    });
    const again = project.undo();
    expect(again.ok && again.value.transaction).toMatchObject({ kind: "undo", undoes: "tx_t3" });
    expect(project.site).toStrictEqual(bakerySite);
  });

  it("matches a stack of sites over long mixed sequences, and never rewrites the log", () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const random = seededRandom(seed);
      const project = new Project(makeBakerySite());
      const past: { site: Site; label: string }[] = [];
      let future: { site: Site; label: string }[] = [];
      for (let step = 0; step < 120; step += 1) {
        const before = viaJson(project.log);
        const roll = random();
        if (roll < 0.45) {
          const prior = project.site;
          const label = `Step ${step}`;
          project.change(
            random() < 0.5
              ? rename(`Name ${step}`)
              : [
                  {
                    type: "setProp",
                    sectionId: "sec_homehero",
                    path: ["heading"],
                    value: `Heading ${step}`,
                  },
                ],
            random() < 0.5 ? "ai" : "owner",
            label,
          );
          past.push({ site: prior, label });
          future = [];
        } else if (roll < 0.8) {
          const expected = past.pop();
          const prior = project.site;
          const result = project.undo();
          expect(result.ok).toBe(expected !== undefined);
          if (expected !== undefined) {
            expect(project.site).toStrictEqual(expected.site);
            future.push({ site: prior, label: expected.label });
          }
        } else {
          const expected = future.pop();
          const prior = project.site;
          const result = project.redo();
          expect(result.ok).toBe(expected !== undefined);
          if (expected !== undefined) {
            expect(project.site).toStrictEqual(expected.site);
            past.push({ site: prior, label: expected.label });
          }
        }
        // What was in the log is still there, unchanged.
        expect(project.log.slice(0, before.length)).toStrictEqual(before);
        const cursor = project.cursor();
        expect([cursor.undo?.label, cursor.redo?.label]).toEqual([
          past.at(-1)?.label,
          future.at(-1)?.label,
        ]);
      }
    }
  });

  it("replays as the owner: an AI's flag is undone with a confirmation only the owner may make", () => {
    const project = new Project(makeBakerySite());
    project.change(
      [
        {
          type: "flagUnconfirmed",
          fact: {
            id: "fact_hours",
            sectionId: "sec_contactvisit",
            path: ["items", 0, "detail"],
            reason: "A guess.",
          },
        },
      ],
      "ai",
    );
    expect(project.undo().ok).toBe(true);
    expect(project.site).toStrictEqual(bakerySite);
  });

  it("refuses a log that does not fit together, with plain words", () => {
    const project = new Project(makeBakerySite());
    project.change(rename("A"));
    project.change(rename("B"));
    const forged = viaJson(project.log);
    forged.push({
      ...viaJson(forged[1] as Transaction),
      id: "tx_x",
      kind: "undo",
      actor: "owner",
      undoes: (forged[0] as Transaction).id,
    } as unknown as Transaction);
    for (const log of [forged, [...viaJson(project.log), viaJson(project.log[0] as Transaction)]]) {
      const cursor = historyCursor(log);
      expect(cursor).toMatchObject({ ok: false, error: { code: "damaged-history" } });
      if (!cursor.ok) expect(plainSentenceProblems(cursor.error.message)).toEqual([]);
      expect(undo(project.site, log, testRegistry, stampOf(9))).toMatchObject({
        ok: false,
        error: { code: "damaged-history" },
      });
    }
    // A redo of something that was not the last undo.
    const redone = new Project(makeBakerySite());
    redone.change(rename("A"));
    redone.undo();
    const wrongRedo = viaJson(redone.log);
    wrongRedo.push({
      ...viaJson(wrongRedo[1] as Transaction),
      id: "tx_y",
      kind: "redo",
      undoes: (wrongRedo[0] as Transaction).id,
    } as unknown as Transaction);
    expect(historyCursor(wrongRedo)).toMatchObject({
      ok: false,
      error: { code: "damaged-history" },
    });
    expect(historyCursor("nonsense" as never)).toMatchObject({
      ok: false,
      error: { code: "damaged-history" },
    });
  });
});

describe("ids already in the log", () => {
  it("refuses an undo or redo given an id the log already holds, so the log stays whole", () => {
    const project = new Project(makeBakerySite());
    project.change(rename("A"));
    const reused = undo(project.site, project.log, testRegistry, stampOf(1));
    expect(reused).toMatchObject({ ok: false, error: { code: "invalid-transaction" } });
    if (!reused.ok) expect(plainSentenceProblems(reused.error.message)).toEqual([]);
    expect(project.undo().ok).toBe(true);
    expect(redo(project.site, project.log, testRegistry, stampOf(2))).toMatchObject({
      ok: false,
      error: { code: "invalid-transaction" },
    });
    expect(historyCursor(project.log).ok).toBe(true);
  });
});

describe("a block that changed between a change and its undo", () => {
  // A registry with one more block, and today's registry without it.
  const extraBlock = { ...testShowcaseBlock, type: "test-extra", label: "Test extra" };
  const then = createRegistry({ blocks: [...testBlocks, extraBlock], fonts: testFonts });
  const extra: Section = {
    ...(viaJson(bakerySite.pages[3]?.sections[0]) as Section),
    id: "sec_extra" as Section["id"],
    block: "test-extra",
  };

  it("refuses the undo with a plain message, changes nothing, and leaves the history usable", () => {
    const start = makeBakerySite();
    start.pages[3]?.sections.push(extra);
    const project = new Project(start, then);
    project.change(
      [{ type: "removeSection", sectionId: "sec_extra" }],
      "owner",
      "Removed a section",
    );
    // The block's definition is gone from today's registry.
    const today = new Project(project.site, testRegistry);
    today.log = project.log;
    today.n = project.n;
    const site = today.site;
    const result = today.undo();
    expect(result).toMatchObject({
      ok: false,
      error: { code: "cannot-undo", failed: { index: 0 } },
    });
    if (!result.ok) {
      expect(plainSentenceProblems(result.error.message)).toEqual([]);
      expect(result.error.message).toBe(
        "“Removed a section” can't be undone, because it would mean adding a section to the page “About us”, which no longer fits your site. Nothing was changed. You can keep working, or bring back a saved version.",
      );
    }
    expect(today.site).toBe(site);
    // A new change, its undo and redo all still work; the old undo stays refused.
    today.change(rename("A"));
    expect(today.undo().ok).toBe(true);
    expect(today.redo().ok).toBe(true);
    expect(today.undo().ok).toBe(true);
    expect(today.undo()).toMatchObject({ ok: false, error: { code: "cannot-undo" } });
  });
});

describe("a site read from disk with problems", () => {
  it("undoes a fix back to the site it started from, problems and all", () => {
    const start = makeBakerySite();
    (start.pages[0]?.sections[0]?.props as Record<string, unknown>).action = {
      label: "Old page",
      to: { kind: "page", pageId: "pg_gone" },
    };
    const project = new Project(start);
    const fix = project.change([
      { type: "setProp", sectionId: "sec_homehero", path: ["action"], value: null },
    ]);
    expect(fix.startedWithProblems).toBe(true);
    const undone = project.undo();
    expect(undone.ok).toBe(true);
    expect(project.site).toStrictEqual(start);
    expect(project.redo().ok).toBe(true);
  });

  it("does not let an undo break a whole site", () => {
    const project = new Project(makeBakerySite());
    project.change(rename("A"));
    // A log whose inverse would leave a link to a page that is not there.
    const forged = viaJson(project.log);
    (forged[0] as Transaction).inverse = [
      {
        type: "setProp",
        sectionId: "sec_homehero",
        path: ["action"],
        value: { label: "Gone", to: { kind: "page", pageId: "pg_gone" } },
      } as Transaction["inverse"][number],
    ];
    const result = undo(project.site, forged, testRegistry, stampOf(5));
    expect(result).toMatchObject({
      ok: false,
      error: { code: "cannot-undo", problems: [{ code: "broken-link" }] },
    });
  });
});

describe("replayTransaction", () => {
  it("brings a site forward along its own log, exactly", () => {
    const project = new Project(makeBakerySite());
    const first = project.change([
      { type: "setProp", sectionId: "sec_menubread", path: ["items", 0, "price"], value: 5 },
    ]);
    const replayed = replayTransaction(bakerySite, first, testRegistry);
    expect(replayed).toStrictEqual({ ok: true, value: project.site });
  });

  it("refuses a transaction that does not apply, and one that is not a transaction", () => {
    const project = new Project(makeBakerySite());
    const first = project.change([{ type: "removeSection", sectionId: "sec_homexmas" }]);
    expect(replayTransaction(project.site, first, testRegistry)).toMatchObject({
      ok: false,
      error: { code: "op-refused" },
    });
    expect(
      replayTransaction(bakerySite, { ...first, kind: "other" } as never, testRegistry),
    ).toMatchObject({
      ok: false,
      error: { code: "invalid-transaction" },
    });
  });
});
