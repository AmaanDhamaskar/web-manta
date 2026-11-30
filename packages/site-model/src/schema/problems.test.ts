import { describe, expect, it } from "vitest";
import * as z from "zod";

import { parseTransaction } from "../history/schema";
import { readOperation } from "../ops/read-op";
import { opSchema } from "../ops/schema";
import { field } from "./labels";
import { explainIssues, parseWith, type Problem } from "./problems";
import { richTextSchema } from "./values";

const schema = z.strictObject({
  title: field(z.string().min(1).max(10), { label: "Title", help: "A short name." }),
  intro: field(z.string().min(5).max(50), { label: "Introduction", help: "A sentence." }),
  count: field(z.int().min(1).max(9), { label: "How many", help: "A whole number from 1 to 9." }),
  tags: field(z.array(z.string().max(5)).min(2).max(3), { label: "Menu links", help: "Links." }),
  colour: field(z.enum(["red", "blue"]), { label: "Colour", help: "Red or blue." }),
  nested: field(
    z.strictObject({ inner: z.string().refine((text) => text !== "no", "Say something else.") }),
    { label: "Group", help: "A group." },
  ),
});

const good = {
  title: "Hello",
  intro: "A short intro.",
  count: 3,
  tags: ["a", "b"],
  colour: "red",
  nested: { inner: "yes" },
};

const problemOf = (change: Record<string, unknown>): Problem | undefined => {
  const result = parseWith(schema, { ...good, ...change }, "section");
  return result.ok ? undefined : result.error[0];
};

describe("plain-language problems", () => {
  it.each([
    [{ title: undefined }, "missing", ["title"], "“Title” is missing. Fill it in."],
    [{ title: "" }, "too-short", ["title"], "“Title” is empty. Write something in it."],
    [
      { title: "x".repeat(11) },
      "too-long",
      ["title"],
      "“Title” is too long. Shorten it to 10 characters or fewer.",
    ],
    [
      { intro: "Hi" },
      "too-short",
      ["intro"],
      "“Introduction” is too short. Use at least 5 characters.",
    ],
    [{ count: 0 }, "too-low", ["count"], "“How many” is too low. Use 1 or more."],
    [{ count: 10 }, "too-high", ["count"], "“How many” is too high. Use 9 or less."],
    [
      { count: 1.5 },
      "not-allowed",
      ["count"],
      "“How many” isn't filled in correctly. Change it and try again.",
    ],
    [
      { count: "3" },
      "not-allowed",
      ["count"],
      "“How many” isn't filled in correctly. Change it and try again.",
    ],
    [{ tags: ["a"] }, "too-few", ["tags"], "“Menu links” needs at least 2 entries. Add more."],
    [
      { tags: ["a", "b", "c", "d"] },
      "too-many",
      ["tags"],
      "“Menu links” has too many entries. Remove some so there are 3 or fewer.",
    ],
    [
      { colour: "green" },
      "not-allowed",
      ["colour"],
      "“Colour” isn't filled in correctly. Change it and try again.",
    ],
    [
      { extra: 1 },
      "extra",
      ["extra"],
      "Something in this section doesn't belong there. Remove it and try again.",
    ],
    [
      { nested: { inner: "yes", more: 1 } },
      "extra",
      ["nested", "more"],
      "“Group” has something in it that doesn't belong. Remove it and try again.",
    ],
    [{ nested: { inner: "no" } }, "rule", ["nested", "inner"], "Say something else."],
    [
      { nested: { inner: 4 } },
      "not-allowed",
      ["nested", "inner"],
      "Something in “Group” isn't filled in correctly. Change it and try again.",
    ],
    [
      { tags: ["toolong", "b"] },
      "too-long",
      ["tags", 0],
      "Something in “Menu links” isn't filled in correctly. Change it and try again.",
    ],
  ])("explains %j", (change, code, path, message) => {
    expect(problemOf(change)).toMatchObject({ code, path, message });
  });

  it("names the field it is about", () => {
    expect(problemOf({ title: "" })?.field).toBe("Title");
    expect(problemOf({ nested: { inner: 4 } })?.field).toBe("Group");
    expect(problemOf({ extra: 1 })?.field).toBeUndefined();
  });

  it("gives one problem for each extra key", () => {
    const result = schema.safeParse({ ...good, one: 1, two: 2 });
    if (result.success) throw new Error("parsed");
    expect(
      explainIssues(schema, { ...good, one: 1, two: 2 }, result.error.issues, "page").map(
        (problem) => [problem.path, problem.message],
      ),
    ).toEqual([
      [["one"], "Something in this page doesn't belong there. Remove it and try again."],
      [["two"], "Something in this page doesn't belong there. Remove it and try again."],
    ]);
  });

  it("returns the parsed value when nothing is wrong", () => {
    expect(parseWith(schema, good, "section")).toEqual({ ok: true, value: good });
  });
});

describe("messages built from labels", () => {
  const awkward = z.strictObject({
    goals: field(z.array(z.string().max(9)).max(2), {
      label: "What the site should do",
      help: "What you want visitors to do.",
    }),
    pages: field(z.array(z.string().max(9)).min(1), { label: "Pages", help: "Your pages." }),
    pictures: field(z.record(z.string(), z.string()), {
      label: "Pictures",
      help: "Added pictures.",
    }),
    colours: field(z.strictObject({ main: z.string().max(7) }), {
      label: "Brand colours",
      help: "Your colours.",
    }),
  });
  const good = { goals: [], pages: ["Home"], pictures: {}, colours: { main: "#000000" } };
  const messageOf = (change: Record<string, unknown>) => {
    const result = parseWith(awkward, { ...good, ...change }, "site");
    return result.ok ? undefined : result.error[0]?.message;
  };

  it.each([
    [
      "a phrase",
      { goals: ["a", "b", "c"] },
      "“What the site should do” has too many entries. Remove some so there are 2 or fewer.",
    ],
    ["a plural, empty", { pages: [] }, "“Pages” is empty. Add at least one."],
    [
      "a plural, wrong",
      { pictures: [] },
      "“Pictures” isn't filled in correctly. Change it and try again.",
    ],
    [
      "a plural, with something extra",
      { colours: { main: "#000000", shade: "#111111" } },
      "“Brand colours” has something in it that doesn't belong. Remove it and try again.",
    ],
  ])("read correctly for %s", (_name, change, message) => {
    expect(messageOf(change)).toBe(message);
  });

  it("never append the field's help text, which describes the field rather than what to do", () => {
    for (const change of [{ pictures: [] }, { goals: "no" }, { pages: [] }]) {
      expect(messageOf(change)).not.toMatch(/Added pictures|What you want|Your pages/u);
    }
  });

  it("give a plain fallback for a rule that brought no message of its own", () => {
    const bare = z.strictObject({
      name: field(
        z
          .string()
          .max(9)
          .refine((text) => text !== "x"),
        { label: "Name", help: "N." },
      ),
      blank: field(
        z
          .string()
          .max(9)
          .refine((text) => text !== "x", " "),
        { label: "Blank", help: "B." },
      ),
    });
    const result = parseWith(bare, { name: "x", blank: "x" }, "section");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.map((problem) => [problem.code, problem.message])).toEqual([
      ["rule", "“Name” isn't filled in correctly. Change it and try again."],
      ["rule", "“Blank” isn't filled in correctly. Change it and try again."],
    ]);
  });
});

describe("parseWith's backstop", () => {
  it("refuses a value that reading would change, naming where", () => {
    const changing = z.strictObject({ name: z.string().max(9).toUpperCase() });
    expect(parseWith(changing, { name: "Rye" }, "site")).toEqual({
      ok: false,
      error: [
        {
          code: "changed-by-reading",
          path: ["name"],
          message:
            "This site couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.",
        },
      ],
    });
    expect(parseWith(changing, { name: "RYE" }, "site")).toEqual({
      ok: true,
      value: { name: "RYE" },
    });
  });
});

describe("bounds that leave out the limit itself", () => {
  const strict = z.strictObject({
    price: field(z.number().positive().lt(10), { label: "Price", help: "P." }),
  });
  it.each([
    [0, "“Price” is too low. Use a number above 0."],
    [10, "“Price” is too high. Use a number below 10."],
  ])("explain %j without offering the refused value", (price, message) => {
    const result = parseWith(strict, { price }, "section");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error[0]?.message).toBe(message);
  });
});

describe("a bound's message names the field's own limit", () => {
  const item = field(z.boolean(), { label: "Entry", help: "E.", start: false });
  const limited = z.strictObject({
    position: field(z.int().min(0).max(30), { label: "Position", help: "P." }),
    body: field(richTextSchema.max(200), { label: "Body", help: "B." }),
    entries: field(z.array(item).max(100).max(2), { label: "Entries", help: "E." }),
    short: field(z.string().max(5000).length(4), { label: "Code", help: "C." }),
    long: field(z.string().min(1).min(3).max(9), { label: "Word", help: "W." }),
    price: field(z.number().max(20).lt(10), { label: "Price", help: "P." }),
    edge: field(z.number().max(10).lt(10), { label: "Edge", help: "E." }),
    // A limit on a wrapper is the field's own too: Zod runs it.
    note: field(z.string().max(5000), { label: "Note", help: "N." })
      .exactOptional()
      .check(z.maxLength(200)),
  });
  const good = {
    position: 0,
    body: "Hi",
    entries: [],
    short: "abcd",
    long: "word",
    price: 1,
    edge: 1,
  };
  const problemsOf = (change: Record<string, unknown>) => {
    const result = parseWith(limited, { ...good, ...change }, "section");
    return result.ok ? [] : result.error.map((problem) => [problem.code, problem.message]);
  };

  it.each([
    // Past the safe whole numbers, Zod's own range for z.int() fails too.
    [{ position: 2 ** 53 }, "too-high", "“Position” is too high. Use 30 or less."],
    [{ position: 1e300 }, "too-high", "“Position” is too high. Use 30 or less."],
    [{ position: -(2 ** 53) }, "too-low", "“Position” is too low. Use 0 or more."],
    [{ position: 31 }, "too-high", "“Position” is too high. Use 30 or less."],
    // Over the shared limit of formatted text, and the field's own.
    [
      { body: "x".repeat(5001) },
      "too-long",
      "“Body” is too long. Shorten it to 200 characters or fewer.",
    ],
    [
      { body: "x".repeat(201) },
      "too-long",
      "“Body” is too long. Shorten it to 200 characters or fewer.",
    ],
    // Zod reads a long list against its first limit only, and stops.
    [
      { entries: Array.from({ length: 150 }, () => true) },
      "too-many",
      "“Entries” has too many entries. Remove some so there are 2 or fewer.",
    ],
    [
      { short: "x".repeat(5001) },
      "too-long",
      "“Code” is too long. Shorten it to 4 characters or fewer.",
    ],
    [{ long: "" }, "too-short", "“Word” is too short. Use at least 3 characters."],
    [{ price: 30 }, "too-high", "“Price” is too high. Use a number below 10."],
    [{ edge: 11 }, "too-high", "“Edge” is too high. Use a number below 10."],
    [
      { note: "x".repeat(5001) },
      "too-long",
      "“Note” is too long. Shorten it to 200 characters or fewer.",
    ],
  ])("for %j, once", (change, code, message) => {
    expect(problemsOf(change)).toEqual([[code, message]]);
  });

  it("still lists a limit on each field that fails one", () => {
    expect(problemsOf({ position: 2 ** 53, body: "x".repeat(5001) })).toEqual([
      ["too-high", "“Position” is too high. Use 30 or less."],
      ["too-long", "“Body” is too long. Shorten it to 200 characters or fewer."],
    ]);
  });

  it("lists any other problem every time it comes, even one that repeats", () => {
    const twice = z.strictObject({
      name: field(
        z
          .string()
          .max(9)
          .refine((text) => text !== "x", "Say something else.")
          .refine((text) => text !== "x", "Say something else."),
        { label: "Name", help: "N." },
      ),
    });
    const result = parseWith(twice, { name: "x" }, "section");
    expect(result.ok ? [] : result.error.map((problem) => problem.message)).toEqual([
      "Say something else.",
      "Say something else.",
    ]);
  });

  it("names the field's own limit inside a list's entries, through explainIssues too", () => {
    const menu = z.strictObject({
      links: field(z.array(field(richTextSchema.max(20), { label: "Link", help: "L." })).max(3), {
        label: "Links",
        help: "L.",
      }),
    });
    const value = { links: ["ok", "x".repeat(5001)] };
    const result = menu.safeParse(value);
    if (result.success) throw new Error("parsed");
    expect(result.error.issues).toHaveLength(2);
    expect(explainIssues(menu, value, result.error.issues, "section")).toEqual([
      {
        code: "too-long",
        path: ["links", 1],
        message: "“Link” is too long. Shorten it to 20 characters or fewer.",
        field: "Link",
      },
    ]);
  });
});

describe("a bound's message where the field is not certain", () => {
  /** The messages of the problems at `path`. */
  const at = (problems: readonly Problem[], path: readonly (string | number)[]) =>
    problems
      .filter((problem) => JSON.stringify(problem.path) === JSON.stringify(path))
      .map((problem) => problem.message);
  const messagesOf = (schema: z.ZodType, value: unknown, path: readonly (string | number)[]) => {
    const result = parseWith(schema, value, "change");
    return result.ok ? [] : at(result.error, path);
  };

  // Every operation has a position of its own, with its own limit; the first one
  // with a position allows 30. The operation's own type says which one was read.
  it.each([
    ["insertItem", 101, "“Position” is too high. Use 100 or less."],
    ["addSection", 41, "“Position” is too high. Use 40 or less."],
    ["flagUnconfirmed", 501, "“Position” is too high. Use 500 or less."],
    ["addPage", 31, "“Position” is too high. Use 30 or less."],
    ["insertItem", 2 ** 53, "“Position” is too high. Use 100 or less."],
    ["addPage", 2 ** 53, "“Position” is too high. Use 30 or less."],
  ])("names the limit of the operation that was read: %s at %d", (type, index, message) => {
    const op = { type, index };
    expect(messagesOf(opSchema, op, ["index"])).toEqual([message]);
    expect(messagesOf(z.array(opSchema), [op], [0, "index"])).toEqual([message]);
    const transaction = parseTransaction({ kind: "change", ops: [op], inverse: [] });
    expect(transaction.ok ? [] : at(transaction.error, ["ops", 0, "index"])).toEqual([message]);
    const read = readOperation(op);
    expect(read.ok ? [] : at(read.error.problems, ["index"])).toEqual([message]);
  });

  it("names the limits Zod gave where several options of a union reach the field", () => {
    const count = (schema: z.ZodType) => field(schema, { label: "Count", help: "C." });
    const either = z.union([
      z.strictObject({ n: count(z.int().max(20).max(5)), flag: z.literal(true) }),
      z.strictObject({ n: count(z.int().max(20).max(9)) }),
    ]);
    // Zod reports the second option's limits; the first also has a 20, and its 5
    // would be a guess, and wrong.
    expect(messagesOf(either, { n: 25 }, ["n"])).toEqual([
      "“Count” is too high. Use 20 or less.",
      "“Count” is too high. Use 9 or less.",
    ]);
  });

  it("makes no guess past an option it cannot see into, or one that is itself uncertain", () => {
    const count = (limit: number) => field(z.int().max(limit), { label: "Count", help: "C." });
    const a = () => z.strictObject({ kind: z.literal("a"), n: count(30) });
    const b = () => z.strictObject({ kind: z.literal("b"), n: count(100) });
    // Zod reads the value with the lazy option, whose 30 the lookup cannot see.
    expect(messagesOf(z.union([z.lazy(a), b()]), { kind: "a", n: 2 ** 53 }, ["n"])).toEqual([
      "“Count” is too high. Use 9007199254740991 or less.",
      "“Count” is too high. Use 30 or less.",
    ]);
    // The same where a catchall reads the key.
    const caught = z.union([z.object({ kind: z.literal("a") }).catchall(count(30)), b()]);
    expect(messagesOf(caught, { kind: "a", n: 2 ** 53 }, ["n"])).toEqual([
      "“Count” is too high. Use 9007199254740991 or less.",
      "“Count” is too high. Use 30 or less.",
    ]);
    // Inside the first option a plain union of a and b both reach the field; the
    // second option's 7 would be a guess.
    const nested = z.union([
      z.strictObject({
        items: field(z.array(z.union([a(), b()])).max(3), { label: "Items", help: "I." }),
      }),
      z.strictObject({
        items: field(z.array(z.strictObject({ kind: z.literal("a"), n: count(7) })).max(3), {
          label: "Items",
          help: "I.",
        }),
        extra: z.literal(1),
      }),
    ]);
    expect(messagesOf(nested, { items: [{ kind: "b", n: 2 ** 53 }] }, ["items", 0, "n"])).toEqual([
      "“Count” is too high. Use 9007199254740991 or less.",
      "“Count” is too high. Use 100 or less.",
    ]);
  });

  it("follows a discriminated union into the option the value's own tag chose", () => {
    const count = (schema: z.ZodType) => field(schema, { label: "Count", help: "C." });
    const tagged = z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("a"), n: count(z.int().max(5)) }),
      z.strictObject({ kind: z.literal("b"), n: count(z.int().max(9)) }),
    ]);
    expect(messagesOf(tagged, { kind: "b", n: 2 ** 53 }, ["n"])).toEqual([
      "“Count” is too high. Use 9 or less.",
    ]);
  });

  /**
   * An operation whose `type` getter answers `first` on its first read and `later`
   * after it (or throws, for `later` null), counting its reads.
   */
  const shifting = (first: string, later: string | null, index: number) => {
    const counter = { reads: 0 };
    const op = {
      get type() {
        counter.reads += 1;
        if (counter.reads === 1) return first;
        if (later === null) throw new Error("Read twice.");
        return later;
      },
      index,
    };
    return { op, counter };
  };

  // The value is copied once, and the copy is what is parsed and what the limit is
  // looked up in; the caller's value is not read again for it: the copy reads the
  // getter once, and nothing reads it again.
  it.each([
    ["insertItem", "addPage", 101, "“Position” is too high. Use 100 or less."],
    ["insertItem", "addPage", 2 ** 53, "“Position” is too high. Use 100 or less."],
    ["insertItem", "addPage", 1e300, "“Position” is too high. Use 100 or less."],
    ["addPage", "insertItem", 101, "“Position” is too high. Use 30 or less."],
    ["addPage", "insertItem", 2 ** 53, "“Position” is too high. Use 30 or less."],
    ["insertItem", null, 101, "“Position” is too high. Use 100 or less."],
    ["insertItem", null, 2 ** 53, "“Position” is too high. Use 100 or less."],
  ])(
    "names the limit of the operation that was parsed when its type reads %s, then %s (%d)",
    (first, later, index, message) => {
      const direct = shifting(first, later, index);
      expect(messagesOf(opSchema, direct.op, ["index"])).toEqual([message]);
      expect(direct.counter.reads).toBe(1);
      const listed = shifting(first, later, index);
      expect(messagesOf(z.array(opSchema), [listed.op], [0, "index"])).toEqual([message]);
      expect(listed.counter.reads).toBe(1);
      const stored = shifting(first, later, index);
      const transaction = parseTransaction({ kind: "change", ops: [stored.op], inverse: [] });
      expect(transaction.ok ? [] : at(transaction.error, ["ops", 0, "index"])).toEqual([message]);
      expect(stored.counter.reads).toBe(1);
    },
  );

  it("names the issue's limit when the field found does not carry it", () => {
    // Issues from an insertItem, explained with a value that says addPage: the
    // field found there allows 30, and has no limit of 100.
    const parsed = opSchema.safeParse({ type: "insertItem", index: 101 });
    if (parsed.success) throw new Error("parsed");
    const problems = explainIssues(
      opSchema,
      { type: "insertItem", index: 101 },
      parsed.error.issues,
      "change",
      { type: "addPage", index: 101 },
    );
    expect(at(problems, ["index"])).toEqual(["“Position” is too high. Use 100 or less."]);
  });

  it("does not read a limit through a transform around the group that holds the field", () => {
    const code = (schema: z.ZodType) => field(schema, { label: "Code", help: "C." });
    const repeated = z
      .strictObject({ code: code(z.string().max(10).max(3)) })
      .transform((group) => ({ code: String(group.code).repeat(5) }))
      // field() keeps no static type, so the second side is typed by hand.
      .pipe(
        z.strictObject({ code: code(z.string().max(10)) }) as unknown as z.ZodType<
          unknown,
          { code: string }
        >,
      );
    expect(messagesOf(repeated, { code: "abc" }, ["code"])).toEqual([
      "“Code” is too long. Shorten it to 10 characters or fewer.",
    ]);
  });

  it("does not name a limit whose check may not run", () => {
    const switchedOff = z.strictObject({
      name: field(
        z
          .string()
          .max(3, { when: () => false } as unknown as { abort?: boolean })
          .max(10),
        { label: "Name", help: "N." },
      ),
    });
    expect(messagesOf(switchedOff, { name: "x".repeat(11) }, ["name"])).toEqual([
      "“Name” is too long. Shorten it to 10 characters or fewer.",
    ]);
  });

  it("does not read a limit through a transform, whose two sides read different text", () => {
    const repeated = z.strictObject({
      code: field(
        z
          .string()
          .max(10)
          .max(3)
          .transform((text) => text.repeat(5))
          .pipe(z.string().max(10)),
        { label: "Code", help: "C." },
      ),
    });
    // "abc" meets both limits before the transform; after it, 15 characters are over 10.
    expect(messagesOf(repeated, { code: "abc" }, ["code"])).toEqual([
      "“Code” is too long. Shorten it to 10 characters or fewer.",
    ]);
  });
});

describe("parseWith never hands the caller's value to a schema", () => {
  const editing = z.preprocess(
    (value) => {
      const record = value as { name: string };
      record.name = record.name.toUpperCase();
      return record;
    },
    z.strictObject({ name: z.string().max(9) }),
  );

  it("refuses a schema that writes to its value, and the value is unchanged", () => {
    const given = Object.freeze({ name: "Rye" });
    expect(parseWith(editing, given, "site")).toMatchObject({
      ok: false,
      error: [{ code: "changed-by-reading", path: ["name"] }],
    });
    expect(given).toEqual({ name: "Rye" });
  });

  it("returns the caller's own value when nothing changes", () => {
    const given = { name: "RYE" };
    const result = parseWith(editing, given, "site");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe(given);
  });

  it("looks at the caller's own value again, once, to tell a value of the wrong kind from a missing one", () => {
    let reads = 0;
    const given = Object.defineProperty({ ...good }, "title", {
      enumerable: true,
      get() {
        reads += 1;
        return 5;
      },
    });
    expect(parseWith(schema, given, "section")).toMatchObject({
      ok: false,
      error: [{ code: "not-allowed", path: ["title"] }],
    });
    // Once by the private copy, and once more, along the problem's path in the
    // caller's value (not the copy's), to tell which.
    expect(reads).toBe(2);
  });

  it("words a fault for the case it happens in", () => {
    const changing = z.strictObject({ name: z.string().max(9).trim() });
    expect(parseWith(changing, { name: " a" }, "site", "open")).toMatchObject({
      ok: false,
      error: [
        {
          message:
            "This site couldn't be opened because of a fault in the builder, not anything you did. Nothing was changed. Reload the page to try again.",
        },
      ],
    });
    expect(parseWith(changing, { name: " a" }, "section")).toMatchObject({
      ok: false,
      error: [
        {
          message:
            "This section couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again.",
        },
      ],
    });
  });
});

describe("the paths of problems", () => {
  /** True if every step of every problem's path is a string or a number. */
  const plainPaths = (problems: readonly Problem[]) =>
    problems.every((problem) =>
      problem.path.every((step) => typeof step === "string" || typeof step === "number"),
    );
  const trap = {
    toString(): string {
      throw new Error("A key with a toString of its own went wrong.");
    },
  };
  const group = (keys: unknown[], path: unknown[] = []) =>
    field(
      z
        .strictObject({ h: field(z.string().max(9), { label: "H", help: "H." }) })
        .superRefine((_value, context) => {
          // With a message of its own, so Zod does not write one from the keys.
          context.addIssue({
            code: "unrecognized_keys",
            keys: keys as string[],
            input: {},
            path: path as PropertyKey[],
            message: "Something extra.",
          });
        }),
      { label: "Group", help: "G." },
    );

  it("hold only strings and numbers, whatever a rule lists as an extra key", () => {
    const result = parseWith(
      z.strictObject({ group: group([{ an: "object" }, trap, "fine", 3]) }),
      { group: { h: "a" } },
      "section",
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(plainPaths(result.error)).toBe(true);
    expect(result.error.map((problem) => problem.path)).toEqual([
      ["group"],
      ["group"],
      ["group", "fine"],
      ["group", 3],
    ]);
    expect(result.error[0]).toMatchObject({ code: "extra", field: "Group" });
  });

  it("end before a step that is not a string or a number, in a rule's own path too", () => {
    const result = parseWith(
      z.strictObject({ group: group(["extra"], ["h", trap, "deeper"]) }),
      { group: { h: "a" } },
      "section",
    );
    expect(result).toMatchObject({ ok: false, error: [{ path: ["group", "h"] }] });
    if (!result.ok) expect(plainPaths(result.error)).toBe(true);
  });
});

describe("a symbol in a path", () => {
  it("ends the path before it, since no path can name it and its text could be taken for a key", () => {
    const hidden = Symbol("hidden");
    const schema = z.strictObject({
      group: field(z.strictObject({ [hidden]: z.string().max(1) }), { label: "Group", help: "G." }),
    });
    const result = parseWith(schema, { group: {} }, "section");
    expect(result).toEqual({
      ok: false,
      error: [
        {
          code: "not-allowed",
          path: ["group"],
          field: "Group",
          message: "“Group” isn't filled in correctly. Change it and try again.",
        },
      ],
    });
  });
});
