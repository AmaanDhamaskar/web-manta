import { describe, expect, it } from "vitest";

import { bakerySite, testRegistry } from "../fixtures";
import type { VersionId } from "../ids";
import { historyCursor, redo } from "./log";
import {
  isoTimeSchema,
  parseTransaction,
  parseVersion,
  versionNameSchema,
  type Transaction,
  type VersionMeta,
} from "./schema";
import { inputOf, stampOf, viaJson } from "./test-support";
import { applyTransaction } from "./transaction";
import { createVersion, restoreVersion } from "./versions";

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

describe("a version's name", () => {
  const meta = (name: string): VersionMeta => ({
    id: "ver_named" as VersionId,
    name,
    at: "2026-11-30T12:00:00.000Z",
  });

  it.each([
    ["a NUL", "a\u0000b"],
    ["a NUL and a right-to-left override", "a\u0000b\u202e"],
    ["a tab", "Before\tthe launch"],
    ["a line break", "Before\nthe launch"],
    ["a delete character", "Before\u007f"],
    ["a C1 control", "Before\u0085the launch"],
    ["a left-to-right mark", "\u200eBefore the launch"],
    ["a right-to-left mark", "Before\u200f"],
    ["an Arabic letter mark", "Before\u061c"],
    ["a line separator", "Before\u2028the launch"],
    ["a paragraph separator", "Before\u2029the launch"],
    ["an embedding", "\u202aBefore"],
    ["an isolate", "\u2066Before\u2069"],
  ])("is refused for a new version when it holds %s, in words naming the field", (_what, name) => {
    const made = createVersion(bakerySite, meta(name));
    expect(made).toMatchObject({
      ok: false,
      error: {
        code: "invalid-transaction",
        message:
          "“Version name” holds a hidden character, such as a line break or a mark that turns text the other way. Type the name again without it.",
        input: [{ path: ["name"] }],
      },
    });
    expect(versionNameSchema.safeParse(name).success).toBe(false);
  });

  it.each([
    ["accents", "Café d’été"],
    ["an emoji made with joiners", "Before the launch 👩‍🍳"],
    ["Arabic letters", "قبل الإطلاق"],
    ["Hebrew letters", "לפני ההשקה"],
    ["a no-break space", "Before\u00a0the launch"],
  ])("is accepted with %s", (_what, name) => {
    expect(createVersion(bakerySite, meta(name))).toMatchObject({ ok: true, value: { name } });
  });

  it("keeps a version already saved under such a name readable, and it can be brought back", () => {
    const saved = viaJson({ ...meta("a\u0000b\u202e"), site: bakerySite });
    const read = parseVersion(saved);
    expect(read).toMatchObject({ ok: true, value: { name: "a\u0000b\u202e" } });
    // Read again to bring it back: the site already is the version, so nothing needed changing.
    expect(restoreVersion(bakerySite, saved as never, testRegistry, stampOf(3))).toMatchObject({
      ok: false,
      error: { code: "no-change" },
    });
  });
});
