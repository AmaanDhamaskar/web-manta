import { describe, expect, it } from "vitest";

import { aaThresholds, contrastRatio, passesAA, type ContrastUse } from "./color";

const ratio = (a: string, b: string): number => {
  const result = contrastRatio(a, b);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("contrastRatio", () => {
  it("gives 21 for black on white, in either order, and 1 for a colour on itself", () => {
    expect(ratio("#000000", "#ffffff")).toBe(21);
    expect(ratio("#ffffff", "#000000")).toBe(21);
    expect(ratio("#1f6f5c", "#1f6f5c")).toBe(1);
  });

  // Published values (WebAIM's contrast checker, and the WCAG examples).
  it.each([
    ["#767676", 4.54],
    ["#777777", 4.48],
    ["#808080", 3.95],
    ["#949494", 3.03],
    ["#959595", 3.0],
    ["#ff0000", 4.0],
    ["#0000ff", 8.59],
  ])("gives the published ratio for %s on white", (color, expected) => {
    expect(ratio(color, "#ffffff")).toBeCloseTo(expected, 2);
  });

  it("uses WCAG's straight-line part for the darkest channels (10 of 255 and below)", () => {
    // Relative luminance of #0a0a0a is (10 / 255) / 12.92; against black, (L + 0.05) / 0.05.
    expect(ratio("#0a0a0a", "#000000")).toBeCloseTo(1 + 10 / 255 / 12.92 / 0.05, 10);
    expect(ratio("#0a0a0a", "#000000")).toBeCloseTo(1.06, 2);
    // Just above it, the curved part: #0b0b0b.
    expect(ratio("#0b0b0b", "#000000")).toBeCloseTo(
      1 + ((11 / 255 + 0.055) / 1.055) ** 2.4 / 0.05,
      10,
    );
  });

  it("is not rounded: the gray just lighter than #767676 falls short of 4.5", () => {
    expect(ratio("#777777", "#ffffff")).toBeLessThan(4.5);
    expect(ratio("#767676", "#ffffff")).toBeGreaterThan(4.5);
  });

  it.each([
    ["capitals", "#FFFFFF"],
    ["a short form", "#fff"],
    ["a name", "white"],
    ["alpha", "#ffffff80"],
    ["no hash", "ffffff"],
    ["empty text", ""],
  ])("refuses a first colour written with %s, naming its position", (_name, value) => {
    const result = contrastRatio(value, "#000000");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.path).toEqual([0]);
      expect(result.error.message).toMatch(/^This colour isn't written/u);
    }
  });

  it("names the second position when only the second is not a colour", () => {
    const result = contrastRatio("#000000", "#GGGGGG");
    expect(result).toMatchObject({ ok: false, error: { path: [1] } });
  });

  it("never throws, and reads nothing that is not text", () => {
    let read = false;
    const tricky = {
      toString() {
        read = true;
        return "#ffffff";
      },
    };
    const throwing = new Proxy(
      {},
      {
        get() {
          throw new Error("read");
        },
        getPrototypeOf() {
          throw new Error("read");
        },
      },
    );
    for (const value of [tricky, throwing, null, undefined, 0, Symbol("x"), ["#ffffff"]]) {
      expect(() => contrastRatio(value, "#ffffff")).not.toThrow();
      expect(contrastRatio(value, "#ffffff").ok).toBe(false);
      expect(contrastRatio("#ffffff", value).ok).toBe(false);
    }
    expect(read).toBe(false);
  });
});

describe("passesAA", () => {
  it("asks 4.5 for text and 3 for large text and graphics", () => {
    expect(aaThresholds).toEqual({ text: 4.5, "large-text": 3, graphics: 3 });
    expect(Object.isFrozen(aaThresholds)).toBe(true);
  });

  it.each<[number, ContrastUse, boolean]>([
    [4.5, "text", true],
    [4.4999, "text", false],
    [21, "text", true],
    [3, "large-text", true],
    [2.9999, "large-text", false],
    [3, "graphics", true],
    [2.9999, "graphics", false],
    [4.4999, "large-text", true],
  ])("judges %d for %s as %s, exactly at the boundary", (value, use, expected) => {
    expect(passesAA(value, use)).toBe(expected);
  });

  it("judges real colours at their boundaries", () => {
    expect(passesAA(ratio("#767676", "#ffffff"), "text")).toBe(true);
    expect(passesAA(ratio("#777777", "#ffffff"), "text")).toBe(false);
    expect(passesAA(ratio("#949494", "#ffffff"), "large-text")).toBe(true);
    expect(passesAA(ratio("#959595", "#ffffff"), "large-text")).toBe(false);
  });

  it("gives false for a ratio that is not a finite number or a use that is not one of the three", () => {
    expect(passesAA(Number.NaN, "text")).toBe(false);
    expect(passesAA(Number.POSITIVE_INFINITY, "text")).toBe(false);
    expect(passesAA("21" as unknown as number, "text")).toBe(false);
    expect(passesAA(21, "huge" as ContrastUse)).toBe(false);
    expect(passesAA(21, "toString" as ContrastUse)).toBe(false);
    expect(passesAA(21, {} as ContrastUse)).toBe(false);
  });
});
