import { describe, expect, it } from "vitest";

import {
  copyPlain,
  firstDifference,
  maxNegativeZeros,
  negativeZeroPaths,
  negativeZerosIn,
  pathTree,
  sameValue,
} from "./same-value";

describe("firstDifference", () => {
  it.each([
    [1, 1],
    ["a", "a"],
    [null, null],
    [
      { a: 1, b: [1, { c: "x" }] },
      { b: [1, { c: "x" }], a: 1 },
    ],
    [[], []],
    [{}, {}],
  ])("finds none between %j and %j", (a, b) => {
    expect(firstDifference(a, b)).toBeUndefined();
    expect(sameValue(a, b)).toBe(true);
  });

  it.each([
    [" a", "a", []],
    [5, "5", []],
    [0, -0, []],
    [null, undefined, []],
    [{ a: 1 }, { a: 1, b: undefined }, ["b"]],
    [{ a: 1, b: undefined }, { a: 1 }, ["b"]],
    [{ a: { b: [1, 2] } }, { a: { b: [1, 3] } }, ["a", "b", 1]],
    [[1, 2], [1, 2, 3], []],
    [[1], { 0: 1 }, []],
    [{ items: [{ title: "Rye" }] }, { items: [{ title: "rye" }] }, ["items", 0, "title"]],
  ])("finds where %j and %j differ", (a, b, path) => {
    expect(firstDifference(a, b)).toEqual(path);
    expect(sameValue(a, b)).toBe(false);
  });

  it("treats other objects as equal only to themselves", () => {
    const date = new Date(0);
    expect(firstDifference(date, date)).toBeUndefined();
    expect(firstDifference(new Date(0), new Date(0))).toEqual([]);
  });
});

describe("firstDifference's depth cap", () => {
  it("stops at 256 levels and reports the place it stopped", () => {
    const nest = (bottom: unknown) => {
      let value: unknown = bottom;
      for (let index = 0; index < 300; index += 1) value = [value];
      return value;
    };
    const path = firstDifference(nest(1), nest(2));
    expect(path).toHaveLength(256);
    expect(path?.every((step) => step === 0)).toBe(true);
  });
});

describe("copyPlain", () => {
  it("copies plain data into new objects and arrays, keeping -0 and keys holding undefined", () => {
    const given = { a: [1, { b: "x" }], zero: -0, hidden: undefined, n: null };
    const result = copyPlain(given);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const copy = result.value as typeof given;
    expect(copy).toStrictEqual(given);
    expect(copy).not.toBe(given);
    expect(copy.a).not.toBe(given.a);
    expect(copy.a[1]).not.toBe(given.a[1]);
    expect(Object.is(copy.zero, -0)).toBe(true);
    expect(Object.hasOwn(copy, "hidden")).toBe(true);
  });

  it("copies an object with no prototype as an ordinary object", () => {
    const bare = Object.create(null) as Record<string, unknown>;
    bare.a = 1;
    const result = copyPlain({ bare });
    expect(result).toEqual({ ok: true, value: { bare: { a: 1 } } });
  });

  class Holder {
    a = 1;
  }
  class Items extends Array<number> {}
  const withExtra = Object.assign([1, 2], { extra: true });
  const sparse: number[] = [1];
  sparse[2] = 3;
  // Holes at the end: its own keys are positions, but fewer than its length.
  const trailingHoles: number[] = [1];
  trailingHoles.length = 3;
  // As many own keys as its length, but not its positions: a hole and an extra key.
  // eslint-disable-next-line no-sparse-arrays -- the hole is what is being refused
  const holeAndExtra = Object.assign([1, , 3] as number[], { extra: 1 });

  it.each([
    ["an array subclass", Items.from([1])],
    ["an array with an extra property", withExtra],
    ["a sparse array", sparse],
    ["an array with holes at the end", trailingHoles],
    ["an array with a hole and an extra key, as many keys as its length", holeAndExtra],
    ["a date", new Date(0)],
    ["a map", new Map([["a", 1]])],
    ["a set", new Set([1])],
    ["a boxed number", Object(1) as unknown],
    ["a boxed string", Object("a") as unknown],
    ["a class instance", new Holder()],
    ["a function", () => 1],
  ])("refuses %s, with its path", (_name, value) => {
    expect(copyPlain({ list: [{ inner: value }] })).toEqual({
      ok: false,
      error: { kind: "not-plain", path: ["list", 0, "inner"] },
    });
  });

  it("refuses an own __proto__ key", () => {
    expect(copyPlain(JSON.parse('{"a":{"__proto__":1}}'))).toEqual({
      ok: false,
      error: { kind: "proto-key", path: ["a", "__proto__"] },
    });
  });

  it("refuses nesting deeper than 256 levels, and a value that contains itself, without throwing", () => {
    let deep: unknown = 1;
    for (let index = 0; index < 300; index += 1) deep = [deep];
    const tooDeep = copyPlain(deep);
    expect(tooDeep).toMatchObject({ ok: false, error: { kind: "too-deep" } });
    if (!tooDeep.ok) expect(tooDeep.error.path).toHaveLength(256);

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const loop = copyPlain(cyclic);
    expect(loop).toMatchObject({ ok: false, error: { kind: "too-deep" } });
    if (!loop.ok) {
      expect(loop.error.path).toHaveLength(256);
      expect(loop.error.path.every((step) => step === "self")).toBe(true);
    }
  });
});

describe("finding every -0", () => {
  const zerosIn = (value: unknown, skip: (string | number)[][] = []) => {
    const tree = negativeZerosIn(value);
    return tree ? negativeZeroPaths(tree, pathTree(skip)) : [];
  };

  it.each([
    [-0, [[]]],
    [{ a: [1, { b: -0 }] }, [["a", 1, "b"]]],
    [
      [0, -0, -0],
      [[1], [2]],
    ],
    [{ first: -0, second: { c: -0 } }, [["first"], ["second", "c"]]],
  ])("finds every -0 in %j, in the order they appear", (value, paths) => {
    expect(zerosIn(value)).toEqual(paths);
  });

  it.each([[0], [{ a: [0, "-0", null, false] }], ["text"], [[]]])("finds none in %j", (value) => {
    expect(negativeZerosIn(value)).toBeUndefined();
    expect(zerosIn(value)).toEqual([]);
  });

  it("leaves out a -0 at or under a path that already has a problem", () => {
    const value = { extra: { n: -0 }, list: [-0, 1, -0], keep: -0 };
    expect(zerosIn(value, [["extra"], ["list", 2]])).toEqual([["list", 0], ["keep"]]);
    expect(zerosIn(value, [[]])).toEqual([]);
    // A problem path that goes deeper than a -0 does not hide it.
    expect(zerosIn(value, [["keep", "deeper"]])).toContainEqual(["keep"]);
  });

  it(`reports at most ${maxNegativeZeros}, promptly, however many there are`, () => {
    const many = Array.from({ length: 100_000 }, () => -0);
    const problems = Array.from({ length: 100_000 }, (_, index) => [index * 2]);
    const started = Date.now();
    const found = zerosIn(
      [many, many],
      problems.map((path) => [0, ...path]),
    );
    expect(found).toHaveLength(maxNegativeZeros);
    expect(found[0]).toEqual([0, 1]);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
