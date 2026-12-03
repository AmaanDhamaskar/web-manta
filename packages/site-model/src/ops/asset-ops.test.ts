import { describe, expect, it } from "vitest";

import { bakerySite, makeBakerySite, testRegistry } from "../fixtures";
import type { Asset } from "../schema/asset";
import type { Site, UnconfirmedFact } from "../schema/site";
import { applyOp } from "./apply";
import { freezeDeep, plainSentenceProblems, roundTrip } from "./test-support";

const frozen = () => freezeDeep(makeBakerySite());

const picture = (id = "ast_cake"): Asset =>
  ({
    id,
    hash: "a".repeat(64),
    type: "image/png",
    width: 800,
    height: 600,
    bytes: 1000,
    name: "cake.png",
  }) as Asset;

const fact = (id: string, sectionId = "sec_homehero", path: (string | number)[] = ["heading"]) =>
  ({ id, sectionId, path, reason: "The AI guessed this." }) as UnconfirmedFact;

function expectRefused(site: Site, op: unknown, code: string, path?: unknown[]): string {
  const result = applyOp(site, op, testRegistry, "owner");
  expect(result.ok).toBe(false);
  if (result.ok) return "";
  expect(result.error.code).toBe(code);
  if (path) expect(result.error.path).toEqual(path);
  expect(plainSentenceProblems(result.error.message)).toEqual([]);
  return result.error.message;
}

describe("addAsset", () => {
  it("adds a picture under its own id, and the inverse removes it strictly", () => {
    const result = roundTrip(bakerySite, { type: "addAsset", asset: picture() }, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    expect((result.value.applied.site.assets as Record<string, Asset>).ast_cake).toStrictEqual(
      picture(),
    );
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "removeAsset", assetId: "ast_cake" },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("refuses an id already in use", () => {
    const result = applyOp(
      frozen(),
      { type: "addAsset", asset: picture("ast_shopfront") },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "id-taken",
        path: ["asset", "id"],
        node: { kind: "asset", id: "ast_shopfront" },
      },
    });
    expectRefused(frozen(), { type: "addAsset", asset: picture("ast_shopfront") }, "id-taken");
  });

  it("refuses a picture when the site holds the most it can", () => {
    const site = makeBakerySite();
    const assets: Record<string, Asset> = {};
    for (let index = 0; index < 500; index += 1) assets[`ast_n${index}`] = picture(`ast_n${index}`);
    const full = freezeDeep({ ...site, assets });
    const message = expectRefused(full, { type: "addAsset", asset: picture() }, "limit-reached");
    expect(message).toBe(
      "Your site already has 500 pictures, the most it can hold. Remove a picture you don't use before adding another.",
    );
  });

  it("refuses a picture that isn't described properly, naming it", () => {
    const message = expectRefused(
      frozen(),
      { type: "addAsset", asset: { ...picture(), type: "image/svg+xml" } },
      "invalid-op",
      ["asset", "type"],
    );
    expect(message).toBe(
      "Something in “Picture” isn't filled in correctly. Change it and try again.",
    );
  });
});

describe("removeAsset", () => {
  it("removes a picture, and the inverse adds it back strictly", () => {
    const result = roundTrip(
      bakerySite,
      { type: "removeAsset", assetId: "ast_shopfront" },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.assets).toStrictEqual({});
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "addAsset", asset: (makeBakerySite().assets as Record<string, Asset>).ast_shopfront },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("removes a picture a section still shows: that rule spans nodes and is the invariants'", () => {
    // sec_homehero's picture is ast_shopfront.
    expect(
      applyOp(frozen(), { type: "removeAsset", assetId: "ast_shopfront" }, testRegistry, "owner")
        .ok,
    ).toBe(true);
  });

  it("refuses a picture the site does not have", () => {
    const message = expectRefused(
      frozen(),
      { type: "removeAsset", assetId: "ast_gone" },
      "unknown-node",
      ["assetId"],
    );
    expect(message).toBe(
      "That picture isn't in your site. It may have been removed already. Choose another picture and try again.",
    );
  });
});

describe("flagUnconfirmed", () => {
  it("adds a detail to check at the end, and confirmFact is its inverse", () => {
    const op = { type: "flagUnconfirmed", fact: fact("fact_new") };
    const result = roundTrip(bakerySite, op, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.unconfirmed.map((entry) => entry.id)).toEqual([
      "fact_loafprice",
      "fact_new",
    ]);
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "confirmFact", factId: "fact_new" },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("adds a detail at a place in the list", () => {
    const result = roundTrip(
      bakerySite,
      { type: "flagUnconfirmed", fact: fact("fact_new"), index: 0 },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.unconfirmed.map((entry) => entry.id)).toEqual([
      "fact_new",
      "fact_loafprice",
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("flags something in a shared section", () => {
    const result = roundTrip(
      bakerySite,
      {
        type: "flagUnconfirmed",
        fact: fact("fact_new", "sec_footer", ["contact", "to", "number"]),
      },
      testRegistry,
    );
    expect(result.ok).toBe(true);
  });

  it("refuses an id already in use", () => {
    expectRefused(frozen(), { type: "flagUnconfirmed", fact: fact("fact_loafprice") }, "id-taken", [
      "fact",
      "id",
    ]);
  });

  it("refuses a section the site does not have, and a part of the section that isn't there", () => {
    expectRefused(
      frozen(),
      { type: "flagUnconfirmed", fact: fact("fact_new", "sec_gone") },
      "unknown-node",
      ["fact", "sectionId"],
    );
    const message = expectRefused(
      frozen(),
      { type: "flagUnconfirmed", fact: fact("fact_new", "sec_homehero", ["items", 0]) },
      "unknown-node",
      ["fact", "path"],
    );
    expect(message).toBe(
      "The part of the section this detail is about isn't there any more. Choose something in the section and try again.",
    );
  });

  it("refuses a place past the end of the list", () => {
    const message = expectRefused(
      frozen(),
      { type: "flagUnconfirmed", fact: fact("fact_new"), index: 2 },
      "out-of-range",
      ["index"],
    );
    expect(message).toBe(
      "The list of details to check has 1 entry, so there's no such place in it. Choose a place from the start of the list to the end.",
    );
  });

  it("refuses a detail when the list holds the most it can", () => {
    const site = makeBakerySite();
    const many = Array.from({ length: 499 }, (_, index) =>
      fact(`fact_n${index}`, "sec_homehero", ["body"]),
    );
    const full = freezeDeep({ ...site, unconfirmed: [...site.unconfirmed, ...many] });
    expectRefused(full, { type: "flagUnconfirmed", fact: fact("fact_new") }, "limit-reached");
    const one = freezeDeep({ ...site, unconfirmed: [...site.unconfirmed, ...many.slice(1)] });
    expect(
      applyOp(one, { type: "flagUnconfirmed", fact: fact("fact_new") }, testRegistry, "owner"),
    ).toMatchObject({ ok: true });
  });

  it("refuses a detail at the whole of a section's content: a detail is one part of it", () => {
    const message = expectRefused(
      frozen(),
      { type: "flagUnconfirmed", fact: fact("fact_new", "sec_homehero", []) },
      "invalid-op",
      ["fact", "path"],
    );
    expect(message).toBe(
      "A detail to check is one thing in a section, such as a price or an opening time, not the whole section. Choose that part of the section and try again.",
    );
  });

  it("refuses a second detail at a place that already has one, from the owner and the AI", () => {
    for (const actor of ["owner", "ai"] as const) {
      const result = applyOp(
        frozen(),
        { type: "flagUnconfirmed", fact: fact("fact_new", "sec_menubread", ["items", 0, "price"]) },
        testRegistry,
        actor,
      );
      expect(result).toMatchObject({
        ok: false,
        error: {
          code: "already-flagged",
          path: ["fact", "path"],
          node: { kind: "fact", id: "fact_loafprice" },
          message:
            "That part of the section is already a detail to check, so nothing was changed. Nothing more needs doing.",
        },
      });
    }
    // The same path in another section, and a place inside the flagged one, are other places.
    expect(
      applyOp(
        frozen(),
        { type: "flagUnconfirmed", fact: fact("fact_new", "sec_homebaked", ["items", 0, "title"]) },
        testRegistry,
        "owner",
      ).ok,
    ).toBe(true);
    expect(
      applyOp(
        frozen(),
        { type: "flagUnconfirmed", fact: fact("fact_new", "sec_menubread", ["items", 0]) },
        testRegistry,
        "owner",
      ).ok,
    ).toBe(true);
  });

  it("the AI may flag a detail, and undoing that (which confirms it) replays as the owner", () => {
    const flagged = applyOp(
      frozen(),
      { type: "flagUnconfirmed", fact: fact("fact_new") },
      testRegistry,
      "ai",
    );
    if (!flagged.ok) throw new Error(flagged.error.message);
    expect(flagged.value.inverse).toStrictEqual([{ type: "confirmFact", factId: "fact_new" }]);
    expect(applyOp(flagged.value.site, flagged.value.inverse[0], testRegistry, "ai")).toMatchObject(
      { ok: false, error: { code: "owner-only" } },
    );
    const undone = applyOp(flagged.value.site, flagged.value.inverse[0], testRegistry, "owner");
    if (!undone.ok) throw new Error(undone.error.message);
    expect(undone.value.site).toStrictEqual(makeBakerySite());
  });

  it("refuses a detail with no reason given", () => {
    const message = expectRefused(
      frozen(),
      { type: "flagUnconfirmed", fact: { ...fact("fact_new"), reason: "" } },
      "invalid-op",
      ["fact", "reason"],
    );
    expect(message).toBe("“Why to check this” is empty. Write something in it.");
  });
});

describe("confirmFact", () => {
  it("clears a detail to check, and the inverse puts it back at the same place in the list", () => {
    const site = makeBakerySite();
    const withThree = freezeDeep({
      ...site,
      unconfirmed: [fact("fact_a"), ...site.unconfirmed, fact("fact_b")],
    });
    const result = roundTrip(
      withThree,
      { type: "confirmFact", factId: "fact_loafprice" },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.unconfirmed.map((entry) => entry.id)).toEqual([
      "fact_a",
      "fact_b",
    ]);
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "flagUnconfirmed", fact: site.unconfirmed[0], index: 1 },
    ]);
    expect(result.value.restored).toStrictEqual(withThree);
  });

  it("is undone by flagUnconfirmed, and flagUnconfirmed by it", () => {
    const flagged = roundTrip(
      bakerySite,
      { type: "flagUnconfirmed", fact: fact("fact_new"), index: 0 },
      testRegistry,
    );
    if (!flagged.ok) throw new Error(flagged.error.message);
    const confirmed = roundTrip(
      flagged.value.applied.site,
      { type: "confirmFact", factId: "fact_new" },
      testRegistry,
    );
    if (!confirmed.ok) throw new Error(confirmed.error.message);
    expect(confirmed.value.applied.site).toStrictEqual(makeBakerySite());
    expect(confirmed.value.applied.inverse).toStrictEqual([
      { type: "flagUnconfirmed", fact: fact("fact_new"), index: 0 },
    ]);
  });

  it.each(["ai", "robot"])("refuses a confirmation from anyone but the owner (%s)", (actor) => {
    const result = applyOp(
      frozen(),
      { type: "confirmFact", factId: "fact_loafprice" },
      testRegistry,
      actor as "ai",
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "owner-only",
        path: ["factId"],
        node: { kind: "fact", id: "fact_loafprice" },
        message:
          "Only you can confirm a detail to check, so the AI didn't confirm it. Check it yourself, and confirm it if it's right.",
      },
    });
    if (!result.ok) expect(plainSentenceProblems(result.error.message)).toEqual([]);
  });

  it("refuses a detail the site does not have", () => {
    const message = expectRefused(
      frozen(),
      { type: "confirmFact", factId: "fact_gone" },
      "unknown-node",
      ["factId"],
    );
    expect(message).toBe(
      "There's nothing to confirm: that detail has already been confirmed or removed. Nothing needs doing.",
    );
  });
});
