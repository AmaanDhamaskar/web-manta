import { describe, expect, it } from "vitest";
import * as z from "zod";

import { field } from "./labels";
import { explainIssues, parseWith, type Problem } from "./problems";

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
