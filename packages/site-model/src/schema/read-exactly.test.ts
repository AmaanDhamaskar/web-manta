// Nothing run on behalf of a schema, a rule's message or the input may throw out
// of parseWith or validateSection: each gives a plain error instead.

import { describe, expect, it } from "vitest";
import * as z from "zod";

import type { BlockDefinition, BlockRegistry } from "../registry";
import { validateSection } from "../registry";
import { field } from "./labels";
import { makeBakerySite } from "../fixtures";
import { parseSite } from "./parse-site";
import { parseWith } from "./problems";

const fault =
  "This section couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.";

const throwingMessage = z
  .string()
  .max(9)
  .refine((text) => text !== "x", {
    error: () => {
      throw new TypeError("Cannot read properties of undefined (reading 'name')");
    },
  });

const numberMessage = z
  .string()
  .max(9)
  .refine((text) => text !== "x", {
    error: () => ({ message: 5 as unknown as string }),
  });

/** A result that throws when it is compared with the input. */
const throwingResult = z.strictObject({ h: z.string().max(9) }).transform(() => ({
  get h(): string {
    throw new Error("A getter in the result went wrong.");
  },
}));

const fieldsUnder = {
  throwingMessage: z.strictObject({ h: field(throwingMessage, { label: "H", help: "H." }) }),
  numberMessage: z.strictObject({ h: field(numberMessage, { label: "H", help: "H." }) }),
  throwingResult: z.strictObject({ group: field(throwingResult, { label: "G", help: "G." }) }),
};

// A registry that skips every check, as a mistake that slipped through would.
const block: BlockDefinition = {
  type: "test-faulty",
  label: "Test faulty",
  description: "Test double whose schemas misbehave.",
  placement: "page",
  layouts: Object.entries(fieldsUnder).map(([id, schema]) => ({
    id: id.toLowerCase(),
    label: id,
    schema: schema,
  })),
  defaults: () => ({}),
  tweaks: [],
};
const registry: BlockRegistry = {
  get: (type) => (type === block.type ? block : undefined),
  list: () => [block],
  fonts: () => [],
};
const section = (layout: string, props: unknown) => ({
  id: "sec_f",
  block: block.type,
  layout: layout.toLowerCase(),
  props,
});

describe("a rule's message function that throws", () => {
  it("gives reading-failed through validateSection", () => {
    expect(validateSection(section("throwingMessage", { h: "x" }), registry)).toMatchObject({
      ok: false,
      error: { code: "reading-failed", message: fault, path: [] },
    });
  });

  it("gives reading-failed through parseWith", () => {
    expect(parseWith(fieldsUnder.throwingMessage, { h: "x" }, "section")).toEqual({
      ok: false,
      error: [{ code: "reading-failed", path: [], message: fault }],
    });
  });
});

describe("a rule's message function that returns something other than text", () => {
  const plain = "“H” isn't filled in correctly. Change it and try again.";

  it("counts as no message, through validateSection", () => {
    expect(validateSection(section("numberMessage", { h: "x" }), registry)).toMatchObject({
      ok: false,
      error: { code: "invalid-props", path: ["h"], message: plain },
    });
  });

  it("counts as no message, through parseWith", () => {
    expect(parseWith(fieldsUnder.numberMessage, { h: "x" }, "section")).toMatchObject({
      ok: false,
      error: [{ code: "rule", path: ["h"], message: plain }],
    });
  });
});

describe("a result that throws when it is compared", () => {
  it("gives reading-failed through validateSection", () => {
    expect(
      validateSection(section("throwingResult", { group: { h: "a" } }), registry),
    ).toMatchObject({ ok: false, error: { code: "reading-failed", message: fault } });
  });

  it("gives reading-failed through parseWith", () => {
    expect(parseWith(throwingResult, { h: "a" }, "section")).toMatchObject({
      ok: false,
      error: [{ code: "reading-failed" }],
    });
  });
});

describe("input that throws when it is read", () => {
  const throwingGetter = () => ({
    get h(): string {
      throw new Error("A getter in the input went wrong.");
    },
  });
  const revoked = () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  };
  const schema = z.strictObject({ group: z.strictObject({ h: z.string().max(9) }) });

  it.each([
    ["a throwing getter", throwingGetter],
    ["a revoked proxy", revoked],
  ])("gives a plain error, not an exception, for %s", (_name, make) => {
    expect(parseWith(schema, { group: make() }, "section")).toMatchObject({
      ok: false,
      error: [{ code: "reading-failed" }],
    });
    expect(
      validateSection(section("throwingMessage", { h: "a", more: make() }), registry),
    ).toMatchObject({ ok: false, error: { code: "reading-failed" } });
  });
});

describe("-0, which saving and reloading turns into 0", () => {
  const numbers = z.strictObject({
    n: field(z.number().min(-1).max(1), { label: "Amount", help: "A." }),
    list: field(z.array(field(z.number().max(9), { label: "Count", help: "C." })).max(3), {
      label: "Counts",
      help: "C.",
    }),
  });
  const plain = "“Amount” isn't filled in correctly. Change it and try again.";

  it("is refused where a number is accepted, as an ordinary problem naming the field", () => {
    expect(parseWith(numbers, { n: -0, list: [] }, "section")).toEqual({
      ok: false,
      error: [{ code: "not-allowed", path: ["n"], message: plain, field: "Amount" }],
    });
    expect(parseWith(numbers, { n: 0, list: [1, -0] }, "section")).toMatchObject({
      ok: false,
      error: [{ code: "not-allowed", path: ["list", 1], field: "Count" }],
    });
    expect(parseWith(numbers, { n: 0, list: [1, 0] }, "section")).toMatchObject({ ok: true });
  });

  it("is reported after the schema's own problems, once for its place", () => {
    expect(parseWith(numbers, { n: -0, list: [10] }, "section")).toMatchObject({
      ok: false,
      error: [
        { code: "too-high", path: ["list", 0] },
        { code: "not-allowed", path: ["n"] },
      ],
    });
    const atZero = parseWith(numbers, { n: -0 }, "section");
    expect(atZero).toMatchObject({ ok: false });
    if (!atZero.ok) expect(atZero.error.map((problem) => problem.path)).toEqual([["list"], ["n"]]);
    const sameField = parseWith(
      z.strictObject({ n: z.number().min(1).max(5) }),
      { n: -0 },
      "section",
    );
    expect(sameField).toMatchObject({ ok: false, error: [{ code: "too-low", path: ["n"] }] });
    if (!sameField.ok) expect(sameField.error).toHaveLength(1);
  });
});

describe("-0 in a site being opened", () => {
  it("is refused as an ordinary problem with its path, even inside a section's properties", () => {
    const site = JSON.parse(JSON.stringify(makeBakerySite())) as {
      pages: { sections: { props: { items: { price?: number }[] } }[] }[];
    };
    const items = site.pages[1]?.sections[0]?.props.items;
    if (!items?.[0]) throw new Error("No menu items");
    items[0].price = -0;
    expect(parseSite(site)).toMatchObject({
      ok: false,
      error: [
        { code: "not-allowed", path: ["pages", 1, "sections", 0, "props", "items", 0, "price"] },
      ],
    });
    items[0].price = 0;
    expect(parseSite(site)).toMatchObject({ ok: true });
  });
});

describe("plain data the copy keeps exactly", () => {
  it("keeps a key holding undefined, so the schema reports it as an ordinary problem", () => {
    const given = { id: "sec_a", block: block.type, layout: "numbermessage", props: { h: "a" } };
    expect(validateSection({ ...given, hidden: undefined }, registry)).toMatchObject({
      ok: false,
      error: {
        code: "invalid-section",
        path: ["hidden"],
        message: "“Hidden” is missing. Fill it in.",
      },
    });
  });

  const tooDeep = () => {
    let deep: unknown = "a";
    for (let index = 0; index < 300; index += 1) deep = [deep];
    return deep;
  };
  const cyclic = () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    return loop;
  };

  it.each([
    ["300 levels deep", tooDeep],
    ["containing itself", cyclic],
  ])("refuses a value %s as an ordinary problem with a 256-step path", (_name, make) => {
    const parsed = parseWith(z.strictObject({ h: z.unknown() }), { h: make() }, "section");
    expect(parsed).toMatchObject({ ok: false, error: [{ code: "not-allowed" }] });
    if (!parsed.ok) expect(parsed.error[0]?.path).toHaveLength(256);
    const validated = validateSection(section("numberMessage", { h: make() }), registry);
    expect(validated).toMatchObject({ ok: false, error: { code: "invalid-section" } });
    if (!validated.ok) expect(validated.error.path).toHaveLength(256);
  });

  it("refuses a value that is not plain data as an ordinary problem with its path", () => {
    expect(
      parseWith(z.strictObject({ when: z.unknown() }), { when: new Date(0) }, "section"),
    ).toMatchObject({ ok: false, error: [{ code: "not-allowed", path: ["when"] }] });
  });
});

describe("validateSection reads the caller's section only to copy and compare it", () => {
  /** A section whose `key` answers `good` for `reads` reads, then `after()` (which may throw). */
  const counting = (key: "block" | "layout" | "props", reads: number, after: () => unknown) => {
    const given: Record<string, unknown> = {
      id: "sec_c",
      block: block.type,
      layout: "numbermessage",
      props: { h: "a" },
    };
    const good = given[key];
    let count = 0;
    Object.defineProperty(given, key, {
      enumerable: true,
      get() {
        count += 1;
        return count > reads ? after() : good;
      },
    });
    return given;
  };
  const late = () => {
    throw new Error("A getter that answers twice went wrong the third time.");
  };

  it.each(["block", "layout", "props"] as const)(
    "takes %s from the section it checked, so a getter that throws on a third read is never reached",
    (key) => {
      const given = counting(key, 2, late);
      const result = validateSection(given, registry);
      expect(result).toEqual({ ok: true, value: given });
      if (result.ok) expect(result.value).toBe(given);
    },
  );

  it("checks the layout it read, not one a later read would give", () => {
    expect(
      validateSection(
        counting("layout", 2, () => "nowhere"),
        registry,
      ),
    ).toMatchObject({
      ok: true,
    });
  });

  it("refuses as a fault a value that reads differently the second time", () => {
    expect(
      validateSection(
        counting("layout", 1, () => "nowhere"),
        registry,
      ),
    ).toMatchObject({
      ok: false,
      error: { code: "changed-by-reading", path: ["layout"] },
    });
  });
});

describe("validateSection and a registry or options that throw", () => {
  const good = () => section("numberMessage", { h: "a" });
  const faultError = {
    ok: false,
    error: {
      code: "reading-failed",
      message: fault,
      path: [],
      problems: [{ code: "reading-failed", path: [], message: fault }],
    },
  };

  it("gives reading-failed, not an exception, for a registry whose get() throws", () => {
    const throwing: BlockRegistry = {
      get: () => {
        throw new Error("The registry went wrong.");
      },
      list: () => [],
      fonts: () => [],
    };
    expect(validateSection(good(), throwing)).toEqual(faultError);
  });

  it("gives reading-failed for a registry whose definition is malformed", () => {
    const malformed = { ...block, layouts: 5 } as unknown as BlockDefinition;
    const broken: BlockRegistry = { get: () => malformed, list: () => [], fonts: () => [] };
    expect(validateSection(good(), broken)).toEqual(faultError);
  });

  it("gives reading-failed for options whose placement throws when read, or no options at all", () => {
    const options = {
      get placement(): "page" {
        throw new Error("The options went wrong.");
      },
    };
    expect(validateSection(good(), registry, options)).toEqual(faultError);
    expect(validateSection(good(), registry, null as unknown as { placement?: "page" })).toEqual(
      faultError,
    );
  });
});

describe("parseWith and parseSite read the caller's value only to copy and compare it", () => {
  /** Defines `key` on `target` as a getter that answers `value` twice, then throws. */
  const answersTwice = <T extends object>(target: T, key: string, value: unknown) => {
    const reads = { count: 0 };
    Object.defineProperty(target, key, {
      enumerable: true,
      get() {
        reads.count += 1;
        if (reads.count > 2)
          throw new Error("A getter that answers twice went wrong the third time.");
        return value;
      },
    });
    return reads;
  };

  it("accepts a value whose getter throws on a third read, through parseWith", () => {
    const given = {};
    const reads = answersTwice(given, "h", "a");
    const schema = z.strictObject({
      h: field(z.number().max(9).or(z.string().max(9)), { label: "H", help: "H." }),
    });
    expect(parseWith(schema, given, "section")).toEqual({ ok: true, value: given });
    expect(reads.count).toBe(2);
  });

  it("accepts a site whose getter throws on a third read, through parseSite", () => {
    const site = makeBakerySite() as unknown as Record<string, unknown>;
    const reads = answersTwice(site, "name", "Kirkstall Crumb");
    const parsed = parseSite(site);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value).toBe(site);
    expect(reads.count).toBe(2);
  });
});

describe("every -0, in one round", () => {
  const numbers = z.strictObject({
    a: field(z.number().max(9), { label: "First", help: "F." }),
    b: field(z.number().max(9), { label: "Second", help: "S." }),
    list: field(
      z.array(field(z.number().max(9), { label: "Count", help: "C.", start: 0 })).max(30),
      {
        label: "Counts",
        help: "C.",
      },
    ),
  });

  it("reports every -0 that a value holds, not only the first", () => {
    expect(parseWith(numbers, { a: -0, b: -0, list: [1, -0] }, "section")).toMatchObject({
      ok: false,
      error: [
        { code: "not-allowed", path: ["a"], field: "First" },
        { code: "not-allowed", path: ["b"], field: "Second" },
        { code: "not-allowed", path: ["list", 1], field: "Count" },
      ],
    });
  });

  it("reports a -0 inside a key that does not belong once, as the key", () => {
    const result = parseWith(numbers, { a: 0, b: 0, list: [], extra: { n: -0 } }, "section");
    expect(result).toMatchObject({ ok: false, error: [{ code: "extra", path: ["extra"] }] });
    if (!result.ok) expect(result.error).toHaveLength(1);
  });

  it("reports a -0 beside the schema's problems, after them, and none under them", () => {
    const result = parseWith(numbers, { a: -0, b: 10, list: [-0, 99] }, "section");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.map((problem) => [problem.code, problem.path])).toEqual([
        ["too-high", ["b"]],
        ["too-high", ["list", 1]],
        ["not-allowed", ["a"]],
        ["not-allowed", ["list", 0]],
      ]);
    }
  });

  it("reports at most 20 of them", () => {
    const result = parseWith(
      numbers,
      { a: 0, b: 0, list: Array.from({ length: 30 }, () => -0) },
      "section",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toHaveLength(20);
  });
});
