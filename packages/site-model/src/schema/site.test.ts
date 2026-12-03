import { describe, expect, it, vi } from "vitest";

import { makeBakerySite, makeMinimalSite, testRegistry } from "../fixtures";
import { validateSection } from "../registry";
import { parseSite } from "./parse-site";
import type { Path } from "./path";
import { explainIssues, type Problem, type ProblemCode } from "./problems";
import { siteSchema } from "./site";

/**
 * Test helper, not a product function (checking a whole site is the invariants'
 * job): the site schema's problems, or else the first section whose properties
 * fail the test registry, with the path from the site's root.
 */
function problemsOf(raw: unknown): Problem[] {
  const parsed = parseSite(raw);
  if (!parsed.ok) return parsed.error;
  const site = parsed.value;
  const located: [Path, unknown][] = [
    [["shared", "header"], site.shared.header],
    [["shared", "footer"], site.shared.footer],
    ...site.pages.flatMap((page, pageIndex) =>
      page.sections.map((section, sectionIndex): [Path, unknown] => [
        ["pages", pageIndex, "sections", sectionIndex],
        section,
      ]),
    ),
  ];
  for (const [at, section] of located) {
    const result = validateSection(section, testRegistry);
    if (!result.ok) {
      return result.error.problems.map((problem) => ({
        ...problem,
        path: [...at, ...(result.error.code === "invalid-props" ? ["props"] : []), ...problem.path],
      }));
    }
  }
  return [];
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A plain JSON copy of the bakery site, to break. */
const bakeryJson = (): { [key: string]: Json } =>
  JSON.parse(JSON.stringify(makeBakerySite())) as { [key: string]: Json };

function container(root: Json, path: Path): { [key: string]: Json } | Json[] {
  let current: Json = root;
  for (const segment of path) {
    if (current === null || typeof current !== "object") throw new Error(`No ${String(segment)}`);
    current = Array.isArray(current)
      ? (current[Number(segment)] ?? null)
      : (current[segment] ?? null);
  }
  if (current === null || typeof current !== "object") throw new Error("Not a container");
  return current;
}

function setAt(root: Json, path: Path, value: Json | undefined): void {
  const parent = container(root, path.slice(0, -1));
  const key = path[path.length - 1];
  if (key === undefined) throw new Error("Empty path");
  if (Array.isArray(parent)) {
    if (value === undefined) parent.splice(Number(key), 1);
    else parent[Number(key)] = value;
  } else if (value === undefined) {
    delete parent[String(key)];
  } else {
    parent[String(key)] = value;
  }
}

interface MalformedCase {
  name: string;
  /** Changes to make: a path and its new value (undefined removes it). */
  changes: [Path, Json | undefined][];
  path: Path;
  code: ProblemCode;
  message: string;
}

const firstSection = ["pages", 0, "sections", 0];

const malformed: MalformedCase[] = [
  {
    name: "a schema version from the future",
    changes: [[["schemaVersion"], 2]],
    path: ["schemaVersion"],
    code: "not-allowed",
    message: "Something in this site isn't filled in correctly. Change it and try again.",
  },
  {
    name: "a site id with a page prefix",
    changes: [[["id"], "pg_bakery"]],
    path: ["id"],
    code: "not-allowed",
    message: "Something in this site isn't filled in correctly. Change it and try again.",
  },
  {
    name: "an empty site name",
    changes: [[["name"], ""]],
    path: ["name"],
    code: "too-short",
    message: "“Site name” is empty. Write something in it.",
  },
  {
    name: "an over-long site name",
    changes: [[["name"], "Kirkstall Crumb ".repeat(6)]],
    path: ["name"],
    code: "too-long",
    message: "“Site name” is too long. Shorten it to 80 characters or fewer.",
  },
  {
    name: "a language that is not BCP 47",
    changes: [[["language"], "English"]],
    path: ["language"],
    code: "not-allowed",
    message: "“Site language” isn't filled in correctly. Change it and try again.",
  },
  {
    name: "a brief with no description",
    changes: [[["brief", "description"], undefined]],
    path: ["brief", "description"],
    code: "missing",
    message: "“About your business” is missing. Fill it in.",
  },
  {
    name: "a colour that is a name, not a hex value",
    changes: [[["brand", "color", "primary"], "red"]],
    path: ["brand", "color", "primary"],
    code: "not-allowed",
    message: "“Main colour” isn't filled in correctly. Change it and try again.",
  },
  {
    name: "an unknown key among the brand colours",
    changes: [[["brand", "color", "shade"], "#000000"]],
    path: ["brand", "color", "shade"],
    code: "extra",
    message: "“Brand colours” has something in it that doesn't belong. Remove it and try again.",
  },
  {
    name: "a text size that is not one of the choices",
    changes: [[["brand", "type", "scale"], "huge"]],
    path: ["brand", "type", "scale"],
    code: "not-allowed",
    message: "“Text size” isn't filled in correctly. Change it and try again.",
  },
  {
    name: "no footer",
    changes: [[["shared", "footer"], undefined]],
    path: ["shared", "footer"],
    code: "missing",
    message: "“Bottom of every page” is missing. Fill it in.",
  },
  {
    name: "no pages",
    changes: [[["pages"], []]],
    path: ["pages"],
    code: "too-few",
    message: "“Pages” is empty. Add at least one.",
  },
  {
    name: "too many pages",
    changes: [
      [
        ["pages"],
        Array.from({ length: 31 }, (_, index) => ({
          id: `pg_p${index}`,
          slug: index === 0 ? "" : `page-${index}`,
          title: `Page ${index}`,
          description: "",
          sections: [],
        })),
      ],
    ],
    path: ["pages"],
    code: "too-many",
    message: "“Pages” has too many entries. Remove some so there are 30 or fewer.",
  },
  {
    name: "a slug with capitals and a space",
    changes: [[["pages", 2, "slug"], "Cake Orders"]],
    path: ["pages", 2, "slug"],
    code: "not-allowed",
    message: "“Page address” isn't filled in correctly. Change it and try again.",
  },
  {
    name: "a section put where a page belongs (a page with a section's keys)",
    changes: [
      [["pages", 1], { id: "pg_menu", block: "test-showcase", layout: "stacked", props: {} }],
    ],
    path: ["pages", 1, "slug"],
    code: "missing",
    message: "“Page address” is missing. Fill it in.",
  },
  {
    name: "a section id with a page prefix",
    changes: [[[...firstSection, "id"], "pg_homehero"]],
    path: [...firstSection, "id"],
    code: "not-allowed",
    message: "Something in “Section” isn't filled in correctly. Change it and try again.",
  },
  {
    name: "a section whose block is not text",
    changes: [[[...firstSection, "block"], 42]],
    path: [...firstSection, "block"],
    code: "not-allowed",
    message: "Something in “Section” isn't filled in correctly. Change it and try again.",
  },
  {
    name: "an unknown key on a section",
    changes: [[["pages", 0, "sections", 1, "colour"], "red"]],
    path: ["pages", 0, "sections", 1, "colour"],
    code: "extra",
    message: "“Section” has something in it that doesn't belong. Remove it and try again.",
  },
  {
    name: "an unknown key at the root",
    changes: [[["owner"], "Sam"]],
    path: ["owner"],
    code: "extra",
    message: "Something in this site doesn't belong there. Remove it and try again.",
  },
  {
    name: "a hidden flag that is not on or off",
    changes: [[["pages", 0, "sections", 2, "hidden"], "yes"]],
    path: ["pages", 0, "sections", 2, "hidden"],
    code: "not-allowed",
    message: "“Hidden” isn't filled in correctly. Change it and try again.",
  },
  {
    name: "a picture filed under another id",
    changes: [[["assets", "ast_shopfront", "id"], "ast_other"]],
    path: ["assets", "ast_shopfront", "id"],
    code: "rule",
    message: "A picture is filed under a different name from its own. Add the picture again.",
  },
  {
    name: "a picture whose hash is not a SHA-256",
    changes: [[["assets", "ast_shopfront", "hash"], "abc"]],
    path: ["assets", "ast_shopfront", "hash"],
    code: "not-allowed",
    message: "Something in “Pictures” isn't filled in correctly. Change it and try again.",
  },
  {
    name: "pictures given as a list",
    changes: [[["assets"], []]],
    path: ["assets"],
    code: "not-allowed",
    message: "“Pictures” isn't filled in correctly. Change it and try again.",
  },
  {
    name: "an unconfirmed fact whose path steps into __proto__",
    changes: [[["unconfirmed", 0, "path", 0], "__proto__"]],
    path: ["unconfirmed", 0, "path", 0],
    code: "not-allowed",
    message: "Something in “Detail to check” isn't filled in correctly. Change it and try again.",
  },
  {
    name: "no list of unconfirmed facts",
    changes: [[["unconfirmed"], undefined]],
    path: ["unconfirmed"],
    code: "missing",
    message: "“Details to check” is missing. Fill it in.",
  },
  {
    name: "an over-long page title",
    changes: [[["pages", 3, "title"], "About ".repeat(20)]],
    path: ["pages", 3, "title"],
    code: "too-long",
    message: "“Page name” is too long. Shorten it to 80 characters or fewer.",
  },
  {
    name: "a link with an unknown kind, deep in a section's properties",
    changes: [[[...firstSection, "props", "action", "to"], { kind: "fax", number: "0113" }]],
    path: [...firstSection, "props", "action", "to", "kind"],
    code: "not-allowed",
    message: "Something in “Where it goes” isn't filled in correctly. Change it and try again.",
  },
  {
    name: "an over-long picture description in a section's properties",
    changes: [[[...firstSection, "props", "picture", "alt"], "A shop front. ".repeat(30)]],
    path: [...firstSection, "props", "picture", "alt"],
    code: "too-long",
    message: "“Picture description” is too long. Shorten it to 300 characters or fewer.",
  },
];

describe("the site schema", () => {
  it("parses both fixture sites", () => {
    expect(parseSite(makeBakerySite())).toMatchObject({ ok: true });
    expect(parseSite(makeMinimalSite())).toMatchObject({ ok: true });
    // Parsing changes nothing: the stored value is the value written.
    expect(siteSchema.parse(makeBakerySite())).toEqual(makeBakerySite());
  });

  it("returns each fixture strictly equal to what was given", () => {
    for (const site of [makeBakerySite(), makeMinimalSite()]) {
      const input = JSON.parse(JSON.stringify(site)) as unknown;
      const parsed = parseSite(input);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) expect(parsed.value).toStrictEqual(input);
    }
  });

  it("refuses an own __proto__ key as ordinary bad input, wherever it is", () => {
    const text = JSON.stringify(makeBakerySite()).replace(
      '"assets":{',
      '"assets":{"__proto__":{"id":"ast_x"},',
    );
    const raw = JSON.parse(text) as unknown;
    expect(parseSite(raw)).toEqual({
      ok: false,
      error: [
        {
          code: "extra",
          path: ["assets", "__proto__"],
          message: "“Pictures” has something in it that doesn't belong. Remove it and try again.",
          field: "Pictures",
        },
      ],
    });
    const deeper = JSON.parse(
      JSON.stringify(makeMinimalSite()).replace('"brief":{', '"brief":{"__proto__":1,'),
    ) as unknown;
    expect(parseSite(deeper)).toMatchObject({
      ok: false,
      error: [{ code: "extra", path: ["brief", "__proto__"] }],
    });
  });

  it("words a fault in reading a site for opening it, not saving it", () => {
    const spy = vi.spyOn(siteSchema, "safeParse").mockImplementation(() => {
      throw new Error("A schema went wrong.");
    });
    try {
      expect(parseSite(makeMinimalSite())).toEqual({
        ok: false,
        error: [
          {
            code: "reading-failed",
            path: [],
            message:
              "This site couldn't be opened because of a fault in the builder, not anything you did. Nothing was changed. Reload the page to try again.",
          },
        ],
      });
    } finally {
      spy.mockRestore();
    }
  });

  it("has a case for every top-level field", () => {
    const covered = new Set(malformed.map((entry) => entry.path[0]));
    for (const key of Object.keys(siteSchema.shape)) expect(covered, key).toContain(key);
    expect(malformed.length).toBeGreaterThanOrEqual(15);
  });

  it.each(malformed)("rejects $name", ({ changes, path, code, message }) => {
    const raw = bakeryJson();
    expect(problemsOf(raw)).toEqual([]);
    for (const [at, value] of changes) setAt(raw, at, value);

    const problems = problemsOf(raw);
    const first = problems[0];
    expect(first, JSON.stringify(problems)).toBeDefined();
    expect(first?.path).toEqual(path);
    expect(first?.code).toBe(code);
    expect(first?.message).toBe(message);
  });

  it("turns every error into a message free of property names, codes and markup", () => {
    for (const { changes } of malformed) {
      const raw = bakeryJson();
      for (const [at, value] of changes) setAt(raw, at, value);
      for (const problem of problemsOf(raw)) {
        expect(problem.message).toMatch(/^[A-Z“].*[.]$/u);
        expect(problem.message).not.toMatch(
          /[{}[\]_]|schema|props|block|variant|invalid|expected|undefined|\bnull\b/iu,
        );
        for (const segment of problem.path) {
          if (typeof segment === "string" && /^[a-z]+[A-Z]/u.test(segment)) {
            expect(problem.message).not.toContain(segment);
          }
        }
      }
    }
  });

  it("explains the issues of a raw Zod error the same way", () => {
    const raw = bakeryJson();
    setAt(raw, ["name"], "");
    const result = siteSchema.safeParse(raw);
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(explainIssues(siteSchema, raw, result.error.issues, "site")).toEqual([
      {
        code: "too-short",
        path: ["name"],
        message: "“Site name” is empty. Write something in it.",
        field: "Site name",
      },
    ]);
  });
});
