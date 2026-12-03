import { describe, expect, it } from "vitest";

import { bakerySite, makeBakerySite, testRegistry } from "../fixtures";
import { applyOp } from "./apply";
import { freezeDeep, plainSentenceProblems, roundTrip } from "./test-support";

const frozen = () => freezeDeep(makeBakerySite());

describe("setSiteName", () => {
  it("renames the site, and its inverse gives back the original strictly", () => {
    const result = roundTrip(bakerySite, { type: "setSiteName", name: "Crumb & Co" }, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.name).toBe("Crumb & Co");
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "setSiteName", name: "Kirkstall Crumb" },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("refuses a name that is too long, naming the field", () => {
    const result = applyOp(
      frozen(),
      { type: "setSiteName", name: "x".repeat(81) },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "invalid-op",
        path: ["name"],
        message: "“Site name” is too long. Shorten it to 80 characters or fewer.",
      },
    });
  });
});

describe("setSiteLanguage", () => {
  it("changes the site's language, from the owner or the AI, and its inverse gives back the original strictly", () => {
    for (const actor of ["owner", "ai"] as const) {
      const result = roundTrip(
        bakerySite,
        { type: "setSiteLanguage", language: "cy-GB" },
        testRegistry,
        actor,
      );
      if (!result.ok) throw new Error(result.error.message);
      expect(result.value.applied.site.language).toBe("cy-GB");
      expect(result.value.applied.inverse).toStrictEqual([
        { type: "setSiteLanguage", language: "en-GB" },
      ]);
      expect(result.value.restored).toStrictEqual(makeBakerySite());
    }
  });

  it("refuses a language written another way, naming the field", () => {
    const result = applyOp(
      frozen(),
      { type: "setSiteLanguage", language: "English" },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "invalid-op",
        path: ["language"],
        message: "“Site language” isn't filled in correctly. Change it and try again.",
      },
    });
    if (!result.ok) expect(plainSentenceProblems(result.error.message)).toEqual([]);
  });
});

describe("setBrief", () => {
  it("replaces the keys it names, and its inverse gives back the original strictly", () => {
    const op = {
      type: "setBrief",
      patch: { tone: "Calm and expert", goals: ["bookings"], description: "A bakery and café" },
    };
    const result = roundTrip(bakerySite, op, testRegistry);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.brief).toStrictEqual({
      ...makeBakerySite().brief,
      tone: "Calm and expert",
      goals: ["bookings"],
      description: "A bakery and café",
    });
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("removes an optional key with null, leaving no key behind, and the inverse puts it back", () => {
    const result = roundTrip(
      bakerySite,
      { type: "setBrief", patch: { location: null, pack: null } },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    const brief = result.value.applied.site.brief;
    expect(Object.hasOwn(brief, "location")).toBe(false);
    expect(Object.hasOwn(brief, "pack")).toBe(false);
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "setBrief", patch: { location: "Leeds", pack: "restaurant" } },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("adds a key that was absent, and the inverse removes it again with null", () => {
    const site = freezeDeep({
      ...makeBakerySite(),
      brief: { description: "A bakery", goals: [] },
    });
    const result = roundTrip(
      site,
      { type: "setBrief", patch: { audience: "Neighbours" } },
      testRegistry,
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.inverse).toStrictEqual([
      { type: "setBrief", patch: { audience: null } },
    ]);
    expect(result.value.restored).toStrictEqual(site);
    expect(Object.hasOwn(result.value.restored.brief, "audience")).toBe(false);
  });

  it.each([
    ["the description", { description: null }, ["patch", "description"]],
    ["the goals", { goals: null }, ["patch", "goals"]],
  ])("refuses to remove %s, which a brief must have", (_, patch, path) => {
    const result = applyOp(frozen(), { type: "setBrief", patch }, testRegistry, "owner");
    expect(result).toMatchObject({ ok: false, error: { code: "invalid-op", path } });
  });

  it("refuses a key holding undefined, which would not survive saving", () => {
    const result = applyOp(
      frozen(),
      { type: "setBrief", patch: { location: undefined } },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid-op", path: ["patch", "location"] },
    });
  });
});

describe("setBrand", () => {
  it("patches nested keys one by one, and its inverse gives back the original strictly", () => {
    const op = {
      type: "setBrand",
      patch: {
        color: { primary: "#123456" },
        type: { scale: "large" },
        voice: { avoid: ["cheap"] },
        radius: "large",
      },
    };
    const result = roundTrip(bakerySite, op, testRegistry, "ai");
    if (!result.ok) throw new Error(result.error.message);
    const brand = result.value.applied.site.brand;
    expect(brand.color).toStrictEqual({ ...makeBakerySite().brand.color, primary: "#123456" });
    expect(brand.type).toStrictEqual({ heading: "test-serif", body: "test-sans", scale: "large" });
    expect(brand.voice).toStrictEqual({ tone: "Warm and down to earth", avoid: ["cheap"] });
    expect(result.value.applied.inverse).toStrictEqual([
      {
        type: "setBrand",
        patch: {
          color: { primary: "#8a3b12" },
          type: { scale: "default" },
          voice: { avoid: ["artisanal", "curated"] },
          radius: "small",
        },
      },
    ]);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  const locked = () => {
    const site = makeBakerySite();
    return freezeDeep({ ...site, brand: { ...site.brand, locked: true } });
  };

  it("refuses an AI change to a locked look, in words the owner can act on", () => {
    const result = applyOp(
      locked(),
      { type: "setBrand", patch: { radius: "none" } },
      testRegistry,
      "ai",
    );
    expect(result).toMatchObject({ ok: false, error: { code: "brand-locked", path: ["patch"] } });
    if (result.ok) return;
    expect(result.error.message).toBe(
      "Your look is locked, so the AI didn't change your colours, fonts or style. Turn off “Keep my look” if you want the AI to change them.",
    );
    expect(plainSentenceProblems(result.error.message)).toEqual([]);
  });

  it("lets the owner change a locked look", () => {
    const result = roundTrip(
      locked(),
      { type: "setBrand", patch: { radius: "none" } },
      testRegistry,
      "owner",
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.brand.radius).toBe("none");
    expect(result.value.restored).toStrictEqual(locked());
  });

  it("refuses an AI change to the lock itself, locked or not", () => {
    for (const [site, value] of [
      [frozen(), true],
      [locked(), false],
    ] as const) {
      const result = applyOp(
        site,
        { type: "setBrand", patch: { locked: value } },
        testRegistry,
        "ai",
      );
      expect(result).toMatchObject({
        ok: false,
        error: { code: "brand-locked", path: ["patch", "locked"] },
      });
      if (!result.ok) expect(plainSentenceProblems(result.error.message)).toEqual([]);
    }
  });

  it("treats any actor that is not the owner as the AI", () => {
    const result = applyOp(
      locked(),
      { type: "setBrand", patch: { radius: "none" } },
      testRegistry,
      "someone" as "owner",
    );
    expect(result).toMatchObject({ ok: false, error: { code: "brand-locked" } });
  });

  it("lets the owner lock and unlock the look", () => {
    const result = roundTrip(
      bakerySite,
      { type: "setBrand", patch: { locked: true } },
      testRegistry,
      "owner",
    );
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.applied.site.brand.locked).toBe(true);
    expect(result.value.restored).toStrictEqual(makeBakerySite());
  });

  it("refuses to remove a key of the look, since every key is required", () => {
    const result = applyOp(
      frozen(),
      { type: "setBrand", patch: { color: { primary: null } } },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid-op", path: ["patch", "color", "primary"] },
    });
  });

  it("refuses a colour written another way, naming the colour", () => {
    const result = applyOp(
      frozen(),
      { type: "setBrand", patch: { color: { primary: "red" } } },
      testRegistry,
      "owner",
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "invalid-op",
        message: "“Main colour” isn't filled in correctly. Change it and try again.",
      },
    });
  });
});
