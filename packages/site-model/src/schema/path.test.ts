import { describe, expect, it } from "vitest";

import { getAtPath, hasPath, pathSchema, pathStartsWith, pathsEqual } from "./path";

const props = {
  heading: "Hello",
  items: [{ title: "Sourdough", price: 4.5 }, { title: "Rye" }],
  style: { spacing: "normal" },
  nothing: null,
};

describe("getAtPath", () => {
  it.each([
    [[], props],
    [["heading"], "Hello"],
    [["items", 0, "price"], 4.5],
    [["items", 1], { title: "Rye" }],
    [["style", "spacing"], "normal"],
    [["nothing"], null],
  ])("finds %j", (path, value) => {
    expect(getAtPath(props, path)).toEqual({ found: true, value });
    expect(hasPath(props, path)).toBe(true);
  });

  it.each([
    [["missing"]],
    [["items", 2]],
    [["items", -1]],
    [["items", "0"]],
    [["heading", "length"]],
    [["heading", 0]],
    [["style", 0]],
    [["nothing", "x"]],
    [["toString"]],
    [["constructor"]],
    [["items", 1, "price"]],
  ])("does not find %j", (path) => {
    expect(getAtPath(props, path)).toEqual({ found: false });
    expect(hasPath(props, path)).toBe(false);
  });
});

describe("getAtPath on things that are not plain data", () => {
  it("does not follow a class instance, a map or a date", () => {
    class Holder {
      inner = "secret";
    }
    expect(getAtPath({ held: new Holder() }, ["held"])).toEqual({
      found: true,
      value: new Holder(),
    });
    expect(getAtPath({ held: new Holder() }, ["held", "inner"])).toEqual({ found: false });
    expect(getAtPath(new Map([["a", 1]]), ["a"])).toEqual({ found: false });
    expect(getAtPath({ when: new Date(0) }, ["when", "getTime"])).toEqual({ found: false });
  });

  it("follows an object with no prototype", () => {
    const bare = Object.create(null) as Record<string, unknown>;
    bare.title = "Hi";
    expect(getAtPath({ bare }, ["bare", "title"])).toEqual({ found: true, value: "Hi" });
  });
});

describe("path comparisons", () => {
  it("compares paths step by step", () => {
    expect(pathsEqual(["items", 0], ["items", 0])).toBe(true);
    expect(pathsEqual(["items", 0], ["items", "0"])).toBe(false);
    expect(pathsEqual(["items"], ["items", 0])).toBe(false);
    expect(pathStartsWith(["items", 0, "title"], ["items", 0])).toBe(true);
    expect(pathStartsWith(["items", 0], ["items", 0])).toBe(true);
    expect(pathStartsWith(["items", 0], [])).toBe(true);
    expect(pathStartsWith(["items"], ["items", 0])).toBe(false);
    expect(pathStartsWith(["items", 1, "title"], ["items", 0])).toBe(false);
  });
});

describe("pathSchema", () => {
  it("accepts property names and list positions", () => {
    expect(pathSchema.safeParse(["items", 0, "title"]).success).toBe(true);
    expect(pathSchema.safeParse([]).success).toBe(true);
  });

  it.each([
    [["__proto__"]],
    [["1abc"]],
    [["a b"]],
    [[""]],
    [[-1]],
    [[1.5]],
    [[101]],
    [[true]],
    [Array.from({ length: 17 }, () => "a")],
  ])("rejects %j", (path) => {
    expect(pathSchema.safeParse(path).success).toBe(false);
  });
});

describe("getAtPath and values that throw when read", () => {
  it("finds nothing, and does not throw, where a getter or a revoked proxy throws", () => {
    const throwing = {
      get heading(): string {
        throw new Error("A getter went wrong.");
      },
    };
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(getAtPath(throwing, ["heading"])).toEqual({ found: false });
    expect(getAtPath({ style: proxy }, ["style", "spacing"])).toEqual({ found: false });
    expect(getAtPath([proxy], [0, "a"])).toEqual({ found: false });
    expect(hasPath({ style: proxy }, ["style"])).toBe(true);
  });
});
