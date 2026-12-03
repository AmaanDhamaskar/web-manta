import { afterEach, describe, expect, it, vi } from "vitest";

import { bakerySite, makeBakerySite, testBlocks, testRegistry } from "../fixtures";
import type { InvariantProblem } from "../invariants";
import { createRegistry } from "../registry";
import { historyCursor, redo, undo } from "./log";
import { inputOf, stampOf, versionMeta } from "./test-support";
import { applyTransaction } from "./transaction";
import { createVersion, restoreVersion } from "./versions";
import { addedProblems } from "./wholeness";

const problem = (
  code: InvariantProblem["code"],
  nodes: string[],
  missing?: string,
): InvariantProblem => {
  const places = nodes.map((id) => ({
    path: [],
    node: { kind: "section" as const, id },
    field: ["action"],
  }));
  return {
    code,
    message: "A problem. Fix it.",
    path: [],
    places,
    ...(missing === undefined ? {} : { missing: { kind: "page" as const, id: missing } }),
  };
};

describe("which problems a transaction adds", () => {
  it("counts a problem new when one of its places, by node and what is missing, is new", () => {
    const before = [problem("broken-link", ["sec_a"], "pg_gone")];
    expect(addedProblems(before, before)).toEqual([]);
    // The same link moved within its section (another field) is not new.
    expect(
      addedProblems(before, [
        {
          ...problem("broken-link", ["sec_a"], "pg_gone"),
          places: [{ path: [1], node: { kind: "section", id: "sec_a" }, field: ["items", 0] }],
        },
      ]),
    ).toEqual([]);
    // Fixed: nothing added.
    expect(addedProblems(before, [])).toEqual([]);
    // Another section linking to the same missing page, or a link to another missing page, is new.
    expect(
      addedProblems(before, [problem("broken-link", ["sec_a", "sec_b"], "pg_gone")]),
    ).toHaveLength(1);
    expect(addedProblems(before, [problem("broken-link", ["sec_a"], "pg_lost")])).toHaveLength(1);
    // A cut list after an uncut one is new; the "more" entry of a cut list before is not compared.
    expect(addedProblems(before, [problem("more-problems", [])])).toHaveLength(1);
    expect(
      addedProblems([...before, problem("more-problems", [])], [problem("more-problems", [])]),
    ).toEqual([]);
  });
});

describe("the check used for a site", () => {
  it("gives a site the full check against a registry it has not been checked against", () => {
    // The same blocks without the heading's font: the bakery is not whole against it.
    const otherFonts = createRegistry({
      blocks: testBlocks,
      fonts: [{ id: "test-sans", label: "Test Sans" }],
    });
    const ops = [{ type: "setSiteName", name: "Crumb" }];
    const same = applyTransaction(bakerySite, inputOf(1, "owner", ops), testRegistry);
    const other = applyTransaction(bakerySite, inputOf(1, "owner", ops), otherFonts);
    expect(same.ok && same.value.transaction.startedWithProblems).toBeUndefined();
    expect(other.ok && other.value.transaction.startedWithProblems).toBe(true);
    // A new registry object with the same blocks is checked afresh, and agrees.
    const again = createRegistry({
      blocks: testBlocks,
      fonts: [
        { id: "test-serif", label: "Test Serif" },
        { id: "test-sans", label: "Test Sans" },
      ],
    });
    expect(applyTransaction(bakerySite, inputOf(1, "owner", ops), again)).toStrictEqual(same);
  });
});

describe("nothing in the history reads a clock or a random source", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function everything() {
    const site = makeBakerySite();
    const change = applyTransaction(
      site,
      inputOf(1, "owner", [
        { type: "setProp", sectionId: "sec_menubread", path: ["items", 0, "price"], value: 5 },
      ]),
      testRegistry,
    );
    if (!change.ok) throw new Error(change.error.message);
    const log = [change.value.transaction];
    const undone = undo(change.value.site, log, testRegistry, stampOf(2));
    if (!undone.ok) throw new Error(undone.error.message);
    const redone = redo(
      undone.value.site,
      [...log, undone.value.transaction],
      testRegistry,
      stampOf(3),
    );
    const version = createVersion(site, versionMeta(1));
    if (!version.ok) throw new Error(version.error.message);
    const restored = restoreVersion(change.value.site, version.value, testRegistry, stampOf(4));
    return [change, undone, redone, version, restored, historyCursor(log)];
  }

  it("gives the same answers with every clock and random source made to throw", () => {
    const before = everything();
    const boom = () => {
      throw new Error("A clock or a random source was read.");
    };
    vi.spyOn(Math, "random").mockImplementation(boom);
    vi.spyOn(Date, "now").mockImplementation(boom);
    const global = globalThis as unknown as Record<string, { now?: () => number } | undefined>;
    const performance = global.performance;
    if (performance?.now)
      vi.spyOn(performance as { now: () => number }, "now").mockImplementation(boom);
    const crypto = global.crypto as unknown as
      { getRandomValues: () => unknown; randomUUID: () => string } | undefined;
    if (crypto) {
      vi.spyOn(crypto, "getRandomValues").mockImplementation(boom);
      vi.spyOn(crypto, "randomUUID").mockImplementation(boom);
    }
    expect(everything()).toStrictEqual(before);
  });
});
