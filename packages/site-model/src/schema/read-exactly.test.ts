// Nothing run on behalf of a schema, a rule's message or the input may throw out
// of parseWith or validateSection: each gives a plain error instead.

import { describe, expect, it } from "vitest";
import * as z from "zod";

import type { BlockDefinition, BlockRegistry } from "../registry";
import { validateSection } from "../registry";
import { field } from "./labels";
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

describe("plain data the copy keeps exactly", () => {
  it("accepts -0 where a number is accepted, and returns it as -0", () => {
    const given = { n: -0 };
    const result = parseWith(z.strictObject({ n: z.number().min(-1).max(1) }), given, "section");
    expect(result.ok).toBe(true);
    if (result.ok) expect(Object.is(result.value.n, -0)).toBe(true);
  });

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
