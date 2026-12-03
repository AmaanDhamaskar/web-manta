import { describe, expect, it } from "vitest";

import { bakerySite, makeBakerySite, testRegistry } from "../fixtures";
import { checkInvariants } from "../invariants";
import { readOperation } from "../ops/read-op";
import { freezeDeep, plainSentenceProblems } from "../ops/test-support";
import type { Site } from "../schema/site";
import { historyCursor, redo, undo } from "./log";
import type { Transaction } from "./schema";
import { inputOf, stampOf, viaJson } from "./test-support";
import { applyTransaction } from "./transaction";

const loaf = ["items", 0, "price"];
const menubread = "sec_menubread";

/** Applies a transaction that must be accepted. */
function accepted(site: Site, input: ReturnType<typeof inputOf>) {
  const result = applyTransaction(site, input, testRegistry);
  if (!result.ok) throw new Error(`refused: ${result.error.message}`);
  return result.value;
}

function refused(site: Site, input: ReturnType<typeof inputOf>) {
  const result = applyTransaction(site, input, testRegistry);
  if (result.ok) throw new Error("accepted");
  expect(plainSentenceProblems(result.error.message)).toEqual([]);
  return result.error;
}

describe("applyTransaction: all of its operations or none", () => {
  it("applies operations in order and stores them with their inverse", () => {
    const { site, transaction } = accepted(
      bakerySite,
      inputOf(1, "owner", [
        { type: "setSiteName", name: "Crumb" },
        { type: "updatePage", pageId: "pg_about", patch: { title: "Our story" } },
      ]),
    );
    expect(site.name).toBe("Crumb");
    expect(site.pages[3]?.title).toBe("Our story");
    expect(transaction).toStrictEqual({
      id: "tx_t1",
      at: "2026-11-30T10:00:01.000Z",
      actor: "owner",
      kind: "change",
      label: "Change 1",
      ops: [
        { type: "setSiteName", name: "Crumb" },
        { type: "updatePage", pageId: "pg_about", patch: { title: "Our story" } },
      ],
      inverse: [
        { type: "updatePage", pageId: "pg_about", patch: { title: "About us" } },
        { type: "setSiteName", name: "Kirkstall Crumb" },
      ],
    });
  });

  it("keeps an AI turn's summary and run", () => {
    const { transaction } = accepted(bakerySite, {
      ...inputOf(1, "ai", [{ type: "setSiteName", name: "Crumb" }]),
      summary: "Shortened the name.",
      runId: "run_42",
    });
    expect(transaction).toMatchObject({
      actor: "ai",
      summary: "Shortened the name.",
      runId: "run_42",
    });
  });

  it("leaves the site unchanged and says which operation failed when the third fails", () => {
    const site = freezeDeep(makeBakerySite());
    const error = refused(
      site,
      inputOf(1, "owner", [
        { type: "setSiteName", name: "Crumb" },
        { type: "updatePage", pageId: "pg_about", patch: { title: "Our story" } },
        { type: "removeSection", sectionId: "sec_gone" },
        { type: "setSiteLanguage", language: "cy" },
      ]),
    );
    expect(error.code).toBe("op-refused");
    expect(error.failed).toMatchObject({
      index: 2,
      does: "removing a section",
      error: { code: "unknown-node", node: { kind: "section", id: "sec_gone" } },
    });
    expect(error.message).toBe(
      "Nothing was changed: the third of its 4 changes (removing a section) couldn't be made. That section isn't in your site. It may have been removed. Choose another section and try again.",
    );
    expect(site).toStrictEqual(makeBakerySite());
  });

  it("names what the failing operation does in the interface's words", () => {
    const error = refused(
      bakerySite,
      inputOf(1, "ai", [
        { type: "setSiteName", name: "Crumb" },
        { type: "removeSection", sectionId: "sec_header" },
      ]),
    );
    expect(error.failed?.does).toBe("removing the section at the top of every page");
    const named = refused(
      bakerySite,
      inputOf(2, "owner", [
        { type: "setProp", sectionId: "sec_homehero", path: ["heading"], value: "" },
      ]),
    );
    // One operation: the operation's own message, as applyOp gives it.
    expect(named.failed?.does).toBe("changing the “Test showcase” section on the page “Home”");
    expect(named.message).toBe("“Heading” is empty. Write something in it.");
  });

  it("refuses a page another page links to, naming the links, and accepts it with a fix", () => {
    const error = refused(
      bakerySite,
      inputOf(1, "owner", [{ type: "removePage", pageId: "pg_cakes" }]),
    );
    expect(error.code).toBe("leaves-problems");
    expect(error.message).toContain(
      "the link “Cake orders” in the section at the top of every page",
    );
    expect(error.message).toContain(
      "the link “Order a cake” in the first “Test showcase” section on the page “Home”",
    );
    expect(error.problems.map((problem) => problem.code)).toEqual(["broken-link", "broken-link"]);
    // The same removal with the links changed in the same transaction.
    const url = (label: string) => ({
      label,
      to: { kind: "url", href: "https://example.com/cakes" },
    });
    const { site, transaction } = accepted(
      bakerySite,
      inputOf(2, "owner", [
        { type: "removeItem", sectionId: "sec_header", path: ["menu"], index: 2 },
        {
          type: "setProp",
          sectionId: "sec_homehero",
          path: ["action"],
          value: url("Order a cake"),
        },
        { type: "setProp", sectionId: menubread, path: ["action"], value: url("Order a cake") },
        { type: "removePage", pageId: "pg_cakes" },
      ]),
    );
    expect(site.pages.map((page) => page.id)).not.toContain("pg_cakes");
    expect(checkInvariants(site, testRegistry)).toEqual([]);
    const undone = undo(site, [transaction], testRegistry, stampOf(3));
    expect(undone.ok && undone.value.site).toStrictEqual(bakerySite);
  });

  it("accepts a transaction that breaks an invariant half-way and repairs it, and refuses one that ends broken", () => {
    // The home page loses its address, then another page takes it.
    const { site } = accepted(
      bakerySite,
      inputOf(1, "owner", [
        { type: "updatePage", pageId: "pg_home", patch: { slug: "welcome" } },
        { type: "updatePage", pageId: "pg_about", patch: { slug: "" } },
      ]),
    );
    expect(site.pages[3]?.slug).toBe("");
    const error = refused(
      bakerySite,
      inputOf(2, "owner", [{ type: "updatePage", pageId: "pg_home", patch: { slug: "welcome" } }]),
    );
    expect(error).toMatchObject({ code: "leaves-problems", problems: [{ code: "no-home-page" }] });
  });

  it("refuses a transaction with no operations, too many, or one that is not described properly", () => {
    expect(refused(bakerySite, inputOf(1, "owner", [])).code).toBe("invalid-transaction");
    // Too many is refused before anything is applied, even when the first would fail.
    const many = [
      { type: "removePage", pageId: "pg_none" },
      ...Array.from({ length: 10_000 }, () => ({ type: "setSiteName", name: "A" })),
    ];
    expect(refused(bakerySite, inputOf(2, "owner", many))).toMatchObject({
      code: "invalid-transaction",
      message:
        "This change is too big to save as one step, so nothing was changed. Make it in smaller steps.",
    });
    const badLabel = refused(
      bakerySite,
      inputOf(3, "owner", [{ type: "setSiteName", name: "A" }], "  "),
    );
    expect(badLabel.code).toBe("invalid-transaction");
    expect(badLabel.input?.[0]?.path).toEqual(["label"]);
    const badTime = refused(bakerySite, {
      ...inputOf(4, "owner", [{ type: "setSiteName", name: "A" }]),
      at: "yesterday",
    });
    expect(badTime.code).toBe("invalid-transaction");
    const extra = refused(bakerySite, {
      ...inputOf(5, "owner", [{ type: "setSiteName", name: "A" }]),
      colour: "red",
    } as never);
    expect(extra.input?.[0]).toMatchObject({ code: "extra", path: ["colour"] });
    for (const input of [
      null,
      42,
      "change",
      { ...inputOf(6, "owner", []), ops: "all" },
      { ...inputOf(7, "owner", [{ type: "setSiteName", name: "A" }]), actor: "admin" },
    ]) {
      const result = applyTransaction(bakerySite, input as never, testRegistry);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-transaction" } });
    }
  });
});

describe("what describes a transaction, and what it returns", () => {
  it("says which part the builder gave wrongly, in words the caller can act on", () => {
    const empty = refused(
      bakerySite,
      inputOf(1, "owner", [{ type: "setSiteName", name: "A" }], "  "),
    );
    expect(empty.message).toBe(
      "This change couldn't be saved because the builder gave its description in the history wrongly, not because of anything you did. Nothing was changed. Try again.",
    );
    const time = refused(bakerySite, {
      ...inputOf(2, "owner", [{ type: "setSiteName", name: "A" }]),
      at: "2026-02-30T10:00:00Z",
    });
    expect(time.message).toContain("gave its time wrongly");
  });

  it("refuses a stored transaction over the limit even when the operations sent are under it", () => {
    // 9,999 renames and one edit that also confirms the loaf's price: 10,001 stored.
    const ops = [
      ...Array.from({ length: 9_999 }, (_, index) => ({
        type: "setSiteName",
        name: `Name ${index}`,
      })),
      { type: "setProp", sectionId: menubread, path: loaf, value: 5 },
    ];
    expect(ops).toHaveLength(10_000);
    expect(refused(bakerySite, inputOf(1, "owner", ops))).toMatchObject({
      code: "invalid-transaction",
      message:
        "This change is too big to save as one step, so nothing was changed. Make it in smaller steps.",
    });
  }, 60_000);

  it("returns operations that share no object with the site returned beside them", () => {
    const section = { ...viaJson(bakerySite.pages[3]?.sections[0]), id: "sec_x" };
    const { site, transaction } = accepted(
      bakerySite,
      inputOf(1, "owner", [
        { type: "addSection", pageId: "pg_about", section, index: 0 },
        { type: "removeSection", sectionId: "sec_homexmas" },
      ]),
    );
    const added = transaction.ops[0] as { section: unknown };
    expect(added.section).toStrictEqual(site.pages[3]?.sections[0]);
    expect(added.section).not.toBe(site.pages[3]?.sections[0]);
    const putBack = transaction.inverse[0] as { section: unknown };
    expect(putBack.section).toStrictEqual(bakerySite.pages[0]?.sections[2]);
    expect(putBack.section).not.toBe(bakerySite.pages[0]?.sections[2]);
  });
});

describe("an owner's edit clears the facts it covers, as operations", () => {
  it("clears the flag on edited text; undo brings it back and redo clears it again, each exactly", () => {
    const start = freezeDeep(makeBakerySite());
    const edit = accepted(
      start,
      inputOf(1, "owner", [{ type: "setProp", sectionId: menubread, path: loaf, value: 5 }]),
    );
    expect(edit.site.unconfirmed).toEqual([]);
    expect(edit.transaction.ops).toStrictEqual([
      { type: "setProp", sectionId: menubread, path: loaf, value: 5 },
      { type: "confirmFact", factId: "fact_loafprice" },
    ]);
    const log: Transaction[] = [viaJson(edit.transaction)];
    const undone = undo(edit.site, log, testRegistry, stampOf(2));
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.value.site).toStrictEqual(start);
    log.push(viaJson(undone.value.transaction));
    const redone = redo(undone.value.site, log, testRegistry, stampOf(3));
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.value.site).toStrictEqual(edit.site);
    // Undo and redo add nothing: they replay exactly what was stored.
    expect(undone.value.transaction.ops).toStrictEqual(edit.transaction.inverse);
    expect(redone.value.transaction.ops).toStrictEqual(undone.value.transaction.inverse);
  });

  it("leaves the flag when the AI edits the same text", () => {
    const { site, transaction } = accepted(
      bakerySite,
      inputOf(1, "ai", [{ type: "setProp", sectionId: menubread, path: loaf, value: 5 }]),
    );
    expect(site.unconfirmed).toStrictEqual(bakerySite.unconfirmed);
    expect(transaction.ops).toHaveLength(1);
  });

  it("clears after each edit, on the site as it stands just before it", () => {
    // The first edit moves the flagged entry; the second writes over it at its new place.
    const { transaction } = accepted(
      bakerySite,
      inputOf(1, "owner", [
        { type: "moveItem", sectionId: menubread, path: ["items"], from: 0, to: 2 },
        {
          type: "setProp",
          sectionId: menubread,
          path: ["items", 2],
          value: { title: "Loaf", detail: "", tags: [] },
        },
        { type: "setSiteName", name: "Crumb" },
      ]),
    );
    expect(transaction.ops.map((op) => op.type)).toEqual(["moveItem", "setProp", "setSiteName"]);
    // The new entry has no price, so the flag went with the value it was about: nothing to confirm.
    const over = accepted(
      bakerySite,
      inputOf(2, "owner", [
        { type: "moveItem", sectionId: menubread, path: ["items"], from: 0, to: 2 },
        { type: "setProp", sectionId: menubread, path: ["items", 2, "price"], value: 3 },
        { type: "setSiteName", name: "Crumb" },
      ]),
    );
    expect(over.transaction.ops.map((op) => op.type)).toEqual([
      "moveItem",
      "setProp",
      "confirmFact",
      "setSiteName",
    ]);
  });

  it("gives the same transaction for its stored form posted again, without confirming twice", () => {
    const input = inputOf(1, "owner", [
      { type: "setProp", sectionId: menubread, path: loaf, value: 5 },
    ]);
    const first = accepted(bakerySite, input);
    const again = accepted(bakerySite, { ...input, ops: viaJson(first.transaction.ops) });
    expect(again).toStrictEqual(first);
    // An owner who also presses Confirm for the same detail in the same change.
    const both = accepted(bakerySite, {
      ...input,
      ops: [...input.ops, { type: "confirmFact", factId: "fact_loafprice" }],
    });
    expect(both).toStrictEqual(first);
  });
});

describe("the AI cannot make a flag disappear while the value stays", () => {
  const entry = viaJson((bakerySite.pages[1]?.sections[0]?.props as { items: unknown[] }).items[0]);
  const ways: [string, unknown[]][] = [
    [
      "a list entry removed and inserted again",
      [
        { type: "removeItem", sectionId: menubread, path: ["items"], index: 0 },
        { type: "insertItem", sectionId: menubread, path: ["items"], index: 0, value: entry },
      ],
    ],
    [
      "the entry inserted again at another place",
      [
        { type: "removeItem", sectionId: menubread, path: ["items"], index: 0 },
        { type: "insertItem", sectionId: menubread, path: ["items"], index: 2, value: entry },
      ],
    ],
    [
      "an optional field switched off and on",
      [
        { type: "setProp", sectionId: menubread, path: loaf, value: null },
        { type: "setProp", sectionId: menubread, path: loaf, value: 4.5 },
      ],
    ],
    [
      "the list around it replaced and put back",
      [
        { type: "setProp", sectionId: menubread, path: ["items"], value: [] },
        {
          type: "setProp",
          sectionId: menubread,
          path: ["items"],
          value: viaJson((bakerySite.pages[1]?.sections[0]?.props as { items: unknown[] }).items),
        },
      ],
    ],
    [
      "the layout changed there and back",
      [
        { type: "setLayout", sectionId: menubread, layout: "split" },
        {
          type: "setLayout",
          sectionId: menubread,
          layout: "stacked",
          props: viaJson(bakerySite.pages[1]?.sections[0]?.props),
        },
      ],
    ],
    [
      "the section removed and added again",
      [
        { type: "removeSection", sectionId: menubread },
        {
          type: "addSection",
          pageId: "pg_menu",
          section: viaJson(bakerySite.pages[1]?.sections[0]),
          index: 0,
        },
      ],
    ],
    [
      "the section removed and added again under another id",
      [
        { type: "removeSection", sectionId: menubread },
        {
          type: "addSection",
          pageId: "pg_cakes",
          section: { ...viaJson(bakerySite.pages[1]?.sections[0]), id: "sec_again" },
          index: 0,
        },
        // The link to the old section, changed so the site stays whole.
        { type: "setProp", sectionId: "sec_homehero", path: ["heading"], value: "Fresh bread" },
      ],
    ],
    [
      "a detail with the same id flagged elsewhere",
      [
        { type: "removeItem", sectionId: menubread, path: ["items"], index: 0 },
        { type: "insertItem", sectionId: menubread, path: ["items"], index: 0, value: entry },
        {
          type: "flagUnconfirmed",
          fact: {
            id: "fact_loafprice",
            sectionId: menubread,
            path: ["heading"],
            reason: "Another guess.",
          },
        },
      ],
    ],
  ];

  it.each(ways)("refuses %s from the AI and accepts it from the owner", (_, ops) => {
    const error = refused(bakerySite, inputOf(1, "ai", ops));
    expect(error.code).toBe("flag-removed");
    expect(error.message).toContain(
      "the detail to check “The brief didn't give prices, so the AI suggested a usual…”",
    );
    expect(error.failed?.index).toBe(0);
    expect(error.failed?.error.node).toEqual({ kind: "fact", id: "fact_loafprice" });
    const { site } = accepted(bakerySite, inputOf(2, "owner", ops));
    expect(
      site.unconfirmed.some((fact) => fact.id === "fact_loafprice" && fact.path.length === 3),
    ).toBe(false);
  });

  it("says what happened in words true for the owner and the AI alike", () => {
    const error = refused(bakerySite, inputOf(1, "ai", ways[0]?.[1] ?? []));
    expect(error.message).toBe(
      "This change wasn't made, because it would take away the detail to check “The brief didn't give prices, so the AI suggested a usual…” but keep the same value. A detail to check stays until the site's owner confirms it. Make the change with that value marked to check again, or leave it as it was.",
    );
    expect(error.failed?.error.message).toBe(error.message);
  });

  it("counts the value as flagged when a detail is on the entry or list holding it", () => {
    accepted(
      bakerySite,
      inputOf(1, "ai", [
        { type: "removeItem", sectionId: menubread, path: ["items"], index: 0 },
        { type: "insertItem", sectionId: menubread, path: ["items"], index: 0, value: entry },
        {
          type: "flagUnconfirmed",
          fact: {
            id: "fact_entry",
            sectionId: menubread,
            path: ["items", 0],
            reason: "The whole entry is a guess.",
          },
        },
      ]),
    );
  });

  it("accepts an honest change: a rewrite, a deletion for good, the flag kept on a copy, the value flagged again", () => {
    const honest: unknown[][] = [
      [{ type: "setProp", sectionId: menubread, path: loaf, value: 6 }],
      [{ type: "removeItem", sectionId: menubread, path: ["items"], index: 0 }],
      [{ type: "setProp", sectionId: menubread, path: loaf, value: null }],
      [
        {
          type: "duplicateSection",
          sectionId: menubread,
          newSectionId: "sec_copy",
          newFactIds: ["fact_copy"],
        },
        { type: "setProp", sectionId: "sec_homehero", path: ["heading"], value: "Fresh bread" },
      ],
      [
        { type: "removeItem", sectionId: menubread, path: ["items"], index: 0 },
        { type: "insertItem", sectionId: menubread, path: ["items"], index: 0, value: entry },
        {
          type: "flagUnconfirmed",
          fact: { id: "fact_again", sectionId: menubread, path: loaf, reason: "Still a guess." },
        },
      ],
    ];
    for (const ops of honest) accepted(bakerySite, inputOf(1, "ai", ops));
  });
  it("does not count a strictly equal value that was already there", () => {
    // Two loaves at one price: the flagged one removed for good, the other kept as it was.
    const twoPrices = accepted(
      bakerySite,
      inputOf(1, "owner", [
        { type: "setProp", sectionId: menubread, path: ["items", 1, "price"], value: 4.5 },
      ]),
    ).site;
    accepted(
      twoPrices,
      inputOf(2, "ai", [{ type: "removeItem", sectionId: menubread, path: ["items"], index: 0 }]),
    );
    // A heading flagged in one section, an equal heading in a section the AI edits elsewhere.
    const sameHeading = accepted(
      bakerySite,
      inputOf(3, "owner", [
        {
          type: "setProp",
          sectionId: "sec_homehero",
          path: ["heading"],
          value: "Baked this morning",
        },
      ]),
    ).site;
    const flagged = accepted(
      sameHeading,
      inputOf(4, "ai", [
        {
          type: "flagUnconfirmed",
          fact: {
            id: "fact_heading",
            sectionId: "sec_homebaked",
            path: ["heading"],
            reason: "A guess.",
          },
        },
      ]),
    ).site;
    accepted(
      flagged,
      inputOf(5, "ai", [
        { type: "removeSection", sectionId: "sec_homebaked" },
        { type: "setProp", sectionId: "sec_homehero", path: ["body"], value: "Warm bread." },
      ]),
    );
    // Writing that heading again in the section whose flag went is still refused.
    expect(
      refused(
        flagged,
        inputOf(6, "ai", [
          { type: "removeSection", sectionId: "sec_homebaked" },
          {
            type: "addSection",
            pageId: "pg_home",
            section: { ...viaJson(flagged.pages[0]?.sections[1]), id: "sec_baked2" },
            index: 1,
          },
        ]),
      ).code,
    ).toBe("flag-removed");
  });
});

describe("a site that is not whole", () => {
  /** The bakery with a link to a page it does not have: as one read from disk might be. */
  const broken = freezeDeep(
    (() => {
      const site = makeBakerySite();
      const hero = site.pages[0]?.sections[0]?.props as Record<string, unknown>;
      hero.action = { label: "Old page", to: { kind: "page", pageId: "pg_gone" } };
      return site;
    })(),
  );

  it("accepts a transaction that adds no problem, including one that fixes it, and undo of the fix", () => {
    expect(checkInvariants(broken, testRegistry).map((problem) => problem.code)).toEqual([
      "broken-link",
    ]);
    accepted(broken, inputOf(1, "owner", [{ type: "setSiteName", name: "Crumb" }]));
    accepted(
      broken,
      inputOf(2, "ai", [
        { type: "moveSection", sectionId: "sec_homehero", toPageId: "pg_about", index: 1 },
      ]),
    );
    const fix = accepted(
      broken,
      inputOf(3, "owner", [
        { type: "setProp", sectionId: "sec_homehero", path: ["action"], value: null },
      ]),
    );
    expect(checkInvariants(fix.site, testRegistry)).toEqual([]);
    const undone = undo(fix.site, [fix.transaction], testRegistry, stampOf(4));
    expect(undone.ok && undone.value.site).toStrictEqual(broken);
  });

  it("still knows the site has problems after a change elsewhere", () => {
    const first = accepted(broken, inputOf(1, "owner", [{ type: "setSiteName", name: "Crumb" }]));
    expect(first.transaction.startedWithProblems).toBe(true);
    const second = accepted(
      first.site,
      inputOf(2, "ai", [{ type: "setSiteName", name: "Crumbs" }]),
    );
    expect(second.transaction.startedWithProblems).toBe(true);
    expect(checkInvariants(second.site, testRegistry).map((problem) => problem.code)).toEqual([
      "broken-link",
    ]);
  });

  it("refuses a transaction that adds a problem, listing only what it adds", () => {
    const error = refused(
      broken,
      inputOf(1, "owner", [
        {
          type: "setProp",
          sectionId: menubread,
          path: ["action"],
          value: { label: "Gone", to: { kind: "page", pageId: "pg_lost" } },
        },
      ]),
    );
    expect(error.code).toBe("adds-problems");
    expect(error.problems).toHaveLength(1);
    expect(error.problems[0]?.missing).toEqual({ kind: "page", id: "pg_lost" });
  });

  it("refuses everything on a value that is not a site at all", () => {
    const notASite = { ...makeBakerySite(), pages: [] } as unknown as Site;
    const error = refused(notASite, inputOf(1, "owner", [{ type: "setSiteName", name: "Crumb" }]));
    expect(error.code).toBe("unreadable-site");
  });
});

describe("determinism, inputs left alone, and nothing thrown", () => {
  it("gives strictly equal results for the same inputs, twice", () => {
    const input = inputOf(1, "owner", [
      { type: "setProp", sectionId: menubread, path: loaf, value: 5 },
      {
        type: "addPage",
        page: { id: "pg_new", slug: "new", title: "New", description: "", sections: [] },
        index: 2,
      },
    ]);
    expect(applyTransaction(makeBakerySite(), input, testRegistry)).toStrictEqual(
      applyTransaction(makeBakerySite(), viaJson(input), testRegistry),
    );
  });

  it("changes nothing it is given", () => {
    const site = freezeDeep(makeBakerySite());
    const input = freezeDeep(
      inputOf(1, "owner", [
        { type: "setProp", sectionId: menubread, path: loaf, value: 5 },
        { type: "removeSection", sectionId: "sec_homexmas" },
      ]),
    );
    const result = applyTransaction(site, input, testRegistry);
    expect(result.ok).toBe(true);
    expect(site).toStrictEqual(makeBakerySite());
  });

  it("does not throw for input that throws when read, and reads each value once", () => {
    const throwing = {
      ...inputOf(1, "owner", []),
      get ops(): unknown[] {
        throw new Error("no");
      },
    };
    expect(applyTransaction(bakerySite, throwing, testRegistry)).toMatchObject({
      ok: false,
      error: { code: "fault" },
    });
    const opThrows = inputOf(2, "owner", [
      {
        type: "setSiteName",
        get name(): string {
          throw new Error("no");
        },
      },
    ]);
    expect(applyTransaction(bakerySite, opThrows, testRegistry)).toMatchObject({
      ok: false,
      error: { code: "op-refused", failed: { error: { code: "fault" } } },
    });
    const proxy = new Proxy(inputOf(3, "owner", [{ type: "setSiteName", name: "A" }]), {
      ownKeys() {
        throw new Error("no");
      },
    });
    expect(() => applyTransaction(bakerySite, proxy, testRegistry)).not.toThrow();
    let reads = 0;
    const counted = inputOf(4, "owner", [
      {
        type: "setSiteName",
        get name() {
          reads += 1;
          return reads <= 2 ? "Crumb" : "x".repeat(500);
        },
      },
    ]);
    const result = applyTransaction(bakerySite, counted, testRegistry);
    expect(result.ok && result.value.site.name).toBe("Crumb");
    expect(reads).toBe(2);
  });

  it("takes operations already read, using what was read", () => {
    const read = readOperation({ type: "setProp", sectionId: menubread, path: loaf, value: 5 });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const fromRead = applyTransaction(bakerySite, inputOf(1, "owner", [read.value]), testRegistry);
    const plain = applyTransaction(
      bakerySite,
      inputOf(1, "owner", [{ type: "setProp", sectionId: menubread, path: loaf, value: 5 }]),
      testRegistry,
    );
    expect(fromRead).toStrictEqual(plain);
  });

  it("gives a history whose cursor names the change", () => {
    const { transaction } = accepted(
      bakerySite,
      inputOf(1, "owner", [{ type: "setSiteName", name: "A" }], "Renamed the site"),
    );
    expect(historyCursor([transaction])).toStrictEqual({
      ok: true,
      value: { undo: { transactionId: "tx_t1", label: "Renamed the site" } },
    });
  });
});
