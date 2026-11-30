import { describe, expect, it } from "vitest";

import { bakerySite, makeBakerySite, testRegistry } from "../fixtures";
import { checkInvariants } from "../invariants";
import { applyOp } from "../ops/apply";
import { readOperation } from "../ops/read-op";
import { freezeDeep, plainSentenceProblems } from "../ops/test-support";
import { isWithinScope } from "../scope";
import type { Site } from "../schema/site";
import { undo } from "./log";
import {
  addOperation,
  closeTransaction,
  openTransaction,
  stopTransaction,
  type OpenTransaction,
} from "./open";
import { inputOf, stampOf } from "./test-support";
import { applyTransaction } from "./transaction";

const meta = (n: number, label = `Build ${n}`) => ({ ...stampOf(n), label });

function opened(site: Site, actor: "owner" | "ai"): OpenTransaction {
  const open = openTransaction(site, testRegistry, actor);
  if (!open.ok) throw new Error(open.error.message);
  return open.value;
}

function add(open: OpenTransaction, op: unknown): OpenTransaction {
  const added = addOperation(open, op, testRegistry);
  if (!added.ok) throw new Error(added.error.message);
  return added.value.open;
}

const page = (id: string, sections: unknown[] = []) => ({
  type: "addPage",
  page: { id, slug: id.slice(3), title: id.slice(3), description: "", sections },
  index: 1,
});

const linkingTo = (id: string, pageId: string) => ({
  id,
  block: "test-showcase",
  layout: "split",
  props: {
    heading: "See more",
    body: "",
    picture: { alt: "" },
    style: { spacing: "normal", highlight: false },
    side: "left",
    action: { label: "More", to: { kind: "page", pageId } },
  },
});

describe("an open transaction, one operation at a time", () => {
  it("closes into the transaction applyTransaction makes from the same operations", () => {
    const ops = [
      { type: "setProp", sectionId: "sec_menubread", path: ["items", 0, "price"], value: 5 },
      { type: "setSiteName", name: "Crumb" },
    ];
    let open = opened(bakerySite, "owner");
    const first = addOperation(open, ops[0], testRegistry);
    expect(first.ok && first.value.ops).toStrictEqual([
      ops[0],
      { type: "confirmFact", factId: "fact_loafprice" },
    ]);
    if (!first.ok) return;
    open = add(first.value.open, ops[1]);
    expect(open.count).toBe(2);
    expect(open.start).toBe(bakerySite);
    const closed = closeTransaction(open, testRegistry, meta(1, "Change 1"));
    expect(closed).toStrictEqual(
      applyTransaction(bakerySite, inputOf(1, "owner", ops), testRegistry),
    );
  });

  it("returns the operations as applied as copies of its own", () => {
    const section = { ...linkingTo("sec_new", "pg_home") };
    const added = addOperation(
      opened(bakerySite, "owner"),
      { type: "addSection", pageId: "pg_about", section, index: 0 },
      testRegistry,
    );
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const op = added.value.ops[0] as { section: unknown };
    expect(op.section).toStrictEqual(added.value.open.site.pages[3]?.sections[0]);
    expect(op.section).not.toBe(added.value.open.site.pages[3]?.sections[0]);
  });

  it("refuses an operation without changing the open transaction, saying what it was", () => {
    const open = add(opened(bakerySite, "ai"), { type: "setSiteName", name: "Crumb" });
    const refused = addOperation(open, { type: "removePage", pageId: "pg_home2" }, testRegistry);
    expect(refused).toMatchObject({
      ok: false,
      error: { code: "op-refused", failed: { index: 1, does: "removing a page" } },
    });
    if (!refused.ok) {
      expect(refused.error.message).toBe(
        "This change (removing a page) wasn't made. That page isn't in your site. It may have been removed. Choose another page and try again.",
      );
    }
    expect(open.count).toBe(1);
    expect(add(open, { type: "setSiteLanguage", language: "cy" }).count).toBe(2);
  });

  it("checks a read operation against a scope and applies the same one", () => {
    const read = readOperation({
      type: "setProp",
      sectionId: "sec_homehero",
      path: ["heading"],
      value: "Warm bread",
    });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const scope = { kind: "section", sectionId: "sec_homehero" } as const;
    expect(isWithinScope(read.value, scope as never, bakerySite)).toMatchObject({
      ok: true,
      value: { within: true },
    });
    const open = add(opened(bakerySite, "ai"), read.value);
    expect(open.site.pages[0]?.sections[0]?.props).toMatchObject({ heading: "Warm bread" });
  });

  it("refuses to close while the site is not whole, and closes once a later operation repairs it", () => {
    let open = add(opened(bakerySite, "ai"), page("pg_new", [linkingTo("sec_new", "pg_later")]));
    const refused = closeTransaction(open, testRegistry, meta(1));
    expect(refused).toMatchObject({ ok: false, error: { code: "leaves-problems" } });
    if (!refused.ok) expect(plainSentenceProblems(refused.error.message)).toEqual([]);
    open = add(open, page("pg_later"));
    const closed = closeTransaction(open, testRegistry, meta(1));
    expect(closed.ok).toBe(true);
  });

  it("refuses to close with nothing added, or with what describes it wrong", () => {
    const open = opened(bakerySite, "owner");
    expect(closeTransaction(open, testRegistry, meta(1))).toMatchObject({
      ok: false,
      error: { code: "empty" },
    });
    expect(
      closeTransaction(add(open, { type: "setSiteName", name: "A" }), testRegistry, {
        ...meta(1),
        at: "now",
      }),
    ).toMatchObject({ ok: false, error: { code: "invalid-transaction" } });
  });

  it("cannot be forged", () => {
    const fake = { site: bakerySite, start: bakerySite, count: 0 } as unknown as OpenTransaction;
    expect(addOperation(fake, { type: "setSiteName", name: "A" }, testRegistry)).toMatchObject({
      ok: false,
      error: { code: "fault" },
    });
    expect(closeTransaction(fake, testRegistry, meta(1))).toMatchObject({
      ok: false,
      error: { code: "fault" },
    });
    expect(stopTransaction(fake, testRegistry, meta(1))).toMatchObject({
      ok: false,
      error: { code: "fault" },
    });
  });
});

describe("a build stopped half-way", () => {
  /** A build: a page linking to one not added yet (broken), that page (whole), then another broken link. */
  function build(): OpenTransaction {
    let open = opened(freezeDeep(makeBakerySite()), "ai");
    open = add(open, page("pg_new", [linkingTo("sec_new", "pg_later")]));
    open = add(open, { type: "setSiteName", name: "Kirkstall Crumb Bakery" });
    open = add(open, page("pg_later"));
    open = add(open, page("pg_third", [linkingTo("sec_third", "pg_fourth")]));
    return open;
  }

  it("keeps the operations up to the last point the site was whole, as one transaction undo reverses exactly", () => {
    const open = build();
    const stopped = stopTransaction(open, testRegistry, meta(1, "Built two pages"));
    expect(stopped.ok).toBe(true);
    if (!stopped.ok) return;
    const { site, transaction, kept, rolledBack } = stopped.value;
    expect(kept).toBe(3);
    expect(rolledBack.count).toBe(1);
    expect(rolledBack.reason?.code).toBe("leaves-problems");
    expect(checkInvariants(site, testRegistry)).toEqual([]);
    expect(site.pages.map((each) => each.id)).toEqual([
      "pg_home",
      "pg_later",
      "pg_new",
      "pg_menu",
      "pg_cakes",
      "pg_about",
      "pg_contact",
    ]);
    // What was taken back leads from what the browser has to what was kept.
    let back = open.site;
    expect(rolledBack.inverse).toBeDefined();
    for (const op of rolledBack.inverse ?? []) {
      const applied = applyOp(back, op, testRegistry, "owner");
      expect(applied.ok).toBe(true);
      if (applied.ok) back = applied.value.site;
    }
    expect(back).toStrictEqual(site);
    expect(transaction).toMatchObject({ kind: "change", actor: "ai", label: "Built two pages" });
    if (transaction === undefined) return;
    expect(transaction.ops).toHaveLength(3);
    const undone = undo(site, [transaction], testRegistry, stampOf(2));
    expect(undone.ok && undone.value.site).toStrictEqual(bakerySite);
  });

  it("keeps everything when the site is whole at the stop", () => {
    let open = opened(bakerySite, "ai");
    open = add(open, page("pg_new"));
    open = add(open, { type: "setSiteName", name: "Crumb" });
    const stopped = stopTransaction(open, testRegistry, meta(1));
    expect(stopped.ok && stopped.value).toMatchObject({
      kept: 2,
      rolledBack: { count: 0, inverse: [], reason: undefined },
    });
  });

  it("keeps nothing, and makes no transaction, when the site was never whole after the start", () => {
    let open = opened(bakerySite, "ai");
    open = add(open, page("pg_new", [linkingTo("sec_new", "pg_later")]));
    const stopped = stopTransaction(open, testRegistry, meta(1));
    expect(stopped.ok).toBe(true);
    if (!stopped.ok) return;
    expect(stopped.value.transaction).toBeUndefined();
    expect(stopped.value.site).toBe(bakerySite);
    expect(stopped.value.kept).toBe(0);
    expect(stopped.value.rolledBack.count).toBe(1);
  });

  it("does not keep a point where the AI took a flag away and kept the value", () => {
    const entry = (bakerySite.pages[1]?.sections[0]?.props as { items: unknown[] }).items[0];
    let open = opened(bakerySite, "ai");
    open = add(open, { type: "setSiteName", name: "Crumb" });
    open = add(open, { type: "removeItem", sectionId: "sec_menubread", path: ["items"], index: 0 });
    open = add(open, {
      type: "insertItem",
      sectionId: "sec_menubread",
      path: ["items"],
      index: 0,
      value: JSON.parse(JSON.stringify(entry)) as unknown,
    });
    const stopped = stopTransaction(open, testRegistry, meta(1));
    // Removing the entry for good was fine; writing it back without its flag was not.
    expect(stopped.ok && stopped.value).toMatchObject({
      kept: 2,
      rolledBack: { count: 1, reason: { code: "flag-removed" } },
    });
  });
});
