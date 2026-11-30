import { describe, expect, it } from "vitest";

import { bakerySite, testRegistry } from "../fixtures";
import { historyCursor, redo } from "./log";
import { isoTimeSchema, parseTransaction, type Transaction } from "./schema";
import { inputOf, stampOf, viaJson } from "./test-support";
import { applyTransaction } from "./transaction";

function stored(): Record<string, unknown> {
  const result = applyTransaction(
    bakerySite,
    inputOf(1, "owner", [{ type: "setSiteName", name: "A" }]),
    testRegistry,
  );
  if (!result.ok) throw new Error(result.error.message);
  return viaJson(result.value.transaction);
}

describe("a stored transaction has exactly the fields of its kind", () => {
  it("reads each kind with its own fields", () => {
    const change = stored();
    expect(parseTransaction(change).ok).toBe(true);
    expect(parseTransaction({ ...change, kind: "undo", undoes: "tx_a" }).ok).toBe(true);
    expect(parseTransaction({ ...change, kind: "redo", undoes: "tx_a" }).ok).toBe(true);
    expect(parseTransaction({ ...change, kind: "restore", versionId: "ver_a" }).ok).toBe(true);
    expect(parseTransaction({ ...change, final: true, startedWithProblems: true }).ok).toBe(true);
    expect(
      parseTransaction({
        ...change,
        kind: "restore",
        versionId: "ver_a",
        final: true,
        startedWithProblems: true,
      }).ok,
    ).toBe(true);
  });

  it.each([
    ["an undo without what it undoes", { kind: "undo" }],
    ["a redo without what it undoes", { kind: "redo" }],
    ["a change saying what it undoes", { undoes: "tx_a" }],
    ["a change naming a version", { versionId: "ver_a" }],
    ["a version brought back without the version", { kind: "restore" }],
    ["an undo by the AI", { kind: "undo", undoes: "tx_a", actor: "ai" }],
    ["a version brought back by the AI", { kind: "restore", versionId: "ver_a", actor: "ai" }],
    ["an undo marked final", { kind: "undo", undoes: "tx_a", final: true }],
    ["an undo with a summary", { kind: "undo", undoes: "tx_a", summary: "Why." }],
    ["a flag that is not true", { startedWithProblems: false }],
    ["a final change by the AI", { actor: "ai", final: true, startedWithProblems: true }],
    ["a final change on a whole site", { final: true }],
    ["a final restore on a whole site", { kind: "restore", versionId: "ver_a", final: true }],
  ])("refuses %s", (_, fields) => {
    expect(parseTransaction({ ...stored(), ...fields }).ok).toBe(false);
  });

  it("refuses, in the cursor, an undo or redo that names nothing it undoes, even unread", () => {
    const undoOfNothing = { ...stored(), kind: "undo" } as unknown as Transaction;
    expect(historyCursor([undoOfNothing])).toMatchObject({
      ok: false,
      error: { code: "damaged-history" },
    });
    expect(redo(bakerySite, [undoOfNothing], testRegistry, stampOf(9))).toMatchObject({
      ok: false,
      error: { code: "damaged-history" },
    });
    const redoOfNothing = { ...stored(), kind: "redo" } as unknown as Transaction;
    expect(historyCursor([redoOfNothing])).toMatchObject({
      ok: false,
      error: { code: "damaged-history" },
    });
  });
});

describe("a time", () => {
  it.each([
    "2026-13-45T99:99:99Z",
    "2026-02-29T10:00:00Z",
    "2026-11-31T10:00:00Z",
    "2026-11-30T24:00:00Z",
    "2026-11-30T10:60:00Z",
    "2026-11-30T10:00:60Z",
    "2026-00-10T10:00:00Z",
    "2026-11-00T10:00:00Z",
    "1900-02-29T10:00:00Z",
  ])("refuses %s, which is not a real date and time", (time) => {
    expect(isoTimeSchema.safeParse(time).success).toBe(false);
  });

  it.each([
    "2024-02-29T23:59:59.999Z",
    "2000-02-29T00:00:00Z",
    "2026-12-31T23:59:59Z",
    "2026-04-30T12:00:00.5Z",
  ])("accepts %s", (time) => {
    expect(isoTimeSchema.safeParse(time).success).toBe(true);
  });
});
