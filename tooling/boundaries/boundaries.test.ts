// Proves that lint enforces the package boundaries in docs/architecture.md
// ("Dependency rules"), as encoded in eslint.config.mjs.
//
// Each file under fixtures/ starts with these directives:
//   // lint-as: <path>   the repository path ESLint should believe the code lives at
//   // assume-files: <path> ...   optional: repository files the rules should treat
//                              as present when they resolve a relative import on
//                              disk (passed as the `boundaries.assumeFilesExist`
//                              setting; see tooling/boundaries/plugin.mjs)
//   // expect: <rule-id>[:<message-id>] ...   the problems it must produce, or "none"
//                                            for code that must pass
// The test compares the problems of every `boundaries/*` rule, and of every other
// rule some fixture expects (for example the triple-slash and e2e import rules),
// so an allowed fixture also proves those rules stay quiet on good code.
// The fixtures need not resolve or typecheck. They are excluded from the normal
// lint, typecheck and test runs; this test lints them itself, through ESLint's
// API, under the path each one names.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

import { lintedSourceFiles, repoRoot, untypedESLint } from "./source-files";

const fixturesDir = path.join(import.meta.dirname, "fixtures");

interface Fixture {
  file: string;
  lintAs: string;
  assumeFiles: string[];
  expected: string[];
  code: string;
}

function readFixtures(kind: "forbidden" | "allowed"): Fixture[] {
  const dir = path.join(fixturesDir, kind);
  return readdirSync(dir)
    .filter((name) => /\.tsx?$/u.test(name))
    .sort()
    .map((name) => {
      const code = readFileSync(path.join(dir, name), "utf8");
      const lintAs = /^\/\/ lint-as: (\S+)$/mu.exec(code)?.[1];
      const expect = /^\/\/ expect: (.+)$/mu.exec(code)?.[1]?.trim();
      const assumeFiles = /^\/\/ assume-files: (.+)$/mu.exec(code)?.[1]?.trim().split(/\s+/u) ?? [];
      if (!lintAs || !expect) {
        throw new Error(`${kind}/${name} needs "// lint-as:" and "// expect:" lines.`);
      }
      return {
        file: `${kind}/${name}`,
        lintAs,
        assumeFiles,
        expected: expect === "none" ? [] : expect.split(/\s+/u),
        code,
      };
    });
}

const forbidden = readFixtures("forbidden");
const allowed = readFixtures("allowed");

/** Rule ids the test compares: every boundary rule, and any other rule a fixture expects. */
const watchedRules = new Set(
  forbidden.flatMap((fixture) => fixture.expected.map((problem) => problem.split(":")[0])),
);
const isWatched = (ruleId: string | null) =>
  ruleId !== null && (ruleId.startsWith("boundaries/") || watchedRules.has(ruleId));

let eslint: ESLint;

beforeAll(() => {
  // The fixtures are not on disk at the paths they pretend to live at, so no
  // TypeScript project contains them: lint them without type information.
  eslint = untypedESLint();
});

async function lintFixture(fixture: Fixture) {
  const linter =
    fixture.assumeFiles.length === 0
      ? eslint
      : untypedESLint({
          overrideConfig: { settings: { boundaries: { assumeFilesExist: fixture.assumeFiles } } },
        });
  const [result] = await linter.lintText(fixture.code, {
    filePath: path.join(repoRoot, fixture.lintAs),
    warnIgnored: true,
  });
  if (!result) throw new Error(`ESLint returned no result for ${fixture.file}.`);
  const fatal = result.messages.filter((message) => message.fatal);
  const watched = result.messages.filter((message) => isWatched(message.ruleId));
  return {
    fatal,
    problems: watched
      .map((message) =>
        message.messageId ? `${message.ruleId}:${message.messageId}` : String(message.ruleId),
      )
      .sort(),
    boundaryMessages: watched
      .filter((message) => message.ruleId?.startsWith("boundaries/"))
      .map((message) => message.message),
  };
}

describe("package boundaries", () => {
  it("has fixtures to check", () => {
    expect(forbidden.length).toBeGreaterThanOrEqual(120);
    expect(allowed.length).toBeGreaterThanOrEqual(30);
  });

  it.each(forbidden)("fails $file with the intended rule", async (fixture) => {
    const { fatal, problems, boundaryMessages } = await lintFixture(fixture);

    expect(fatal).toEqual([]);
    expect(fixture.expected.length).toBeGreaterThan(0);
    expect(problems).toEqual([...fixture.expected].sort());
    for (const message of boundaryMessages) {
      expect(message).toMatch(/docs\/architecture\.md/u);
    }
  });

  it.each(allowed)("passes $file", async (fixture) => {
    const { fatal, problems } = await lintFixture(fixture);

    expect(fatal).toEqual([]);
    expect(problems).toEqual([]);
  });
});

// Every boundary rule must be on for every file `eslint .` lints, and for the
// files later tasks will add. A config block that switched a rule
// off for some path (or a row whose files missed it) would fail here.
describe("the boundary rules are on everywhere", () => {
  const boundaryRules = [
    "boundaries/workspace-imports",
    "boundaries/restricted-modules",
    "boundaries/provider-sdk",
  ];
  const providersDir = "packages/harness/src/providers/";

  /** Representative paths that do not exist yet, with the row each must fall under. */
  const futurePaths: Record<string, string> = {
    "packages/site-model/src/operations/apply.ts": "site-model",
    "packages/site-model/src/history.test.ts": "site-model",
    "packages/blocks/src/blocks/hero/definition.ts": "a React-free file in blocks",
    "packages/blocks/src/blocks/hero/Hero.tsx": "blocks",
    "packages/blocks/src/blocks/hero/hero.test.tsx": "blocks",
    "packages/harness/src/run.ts": "harness",
    "packages/harness/src/run.test.ts": "harness",
    "packages/harness/src/testing/fake-model.ts": "harness",
    "packages/site-model/src/testing/arbitraries.ts": "site-model",
    "packages/blocks/src/testing/render.ts": "a React-free file in blocks",
    "packages/blocks/src/testing/render.tsx": "blocks",
    "packages/harness/src/providers/anthropic.ts": "harness",
    "packages/harness/src/providers/openai.ts": "harness",
    "packages/checks/src/rules/contrast.ts": "checks",
    "packages/exporter/src/html/render.ts": "exporter",
    "apps/builder/src/app/api/run/route.ts": "the builder app",
    "apps/builder/src/ui/Button.tsx": "the builder app",
    "apps/builder/src/ui/Button.test.tsx": "the builder app",
    "apps/builder/src/app/dev/blocks/layout-picker.tsx": "the block gallery's pages",
    "apps/builder/src/app/dev/blocks/layout-picker.test.tsx": "the block gallery's pages",
    "apps/builder/src/app/dev/ui/new-example.tsx": "the builder app",
    "apps/builder/e2e/editor.spec.ts": "a browser test file",
    "apps/builder/e2e/test.ts": "the Playwright config and the shared browser test fixture",
    "apps/builder/playwright.config.ts":
      "the Playwright config and the shared browser test fixture",
    "apps/builder/src/testing/render.tsx": "the builder app",
    "scripts/eval-runner.mjs": "repository scripts and tooling",
    "scripts/report/summary.ts": "repository scripts and tooling",
    "new-folder/tool.ts": "a file in no location the boundary table knows",
    "packages/new-package/src/index.ts": "a file in no location the boundary table knows",
  };

  type Rules = Record<string, [number, { scope?: string }?] | undefined>;

  async function rulesFor(file: string): Promise<Rules> {
    const config = (await eslint.calculateConfigForFile(file)) as { rules?: Rules };
    return config.rules ?? {};
  }

  function expectOn(rules: Rules, file: string) {
    for (const rule of boundaryRules) {
      const severity = rules[rule]?.[0];
      const expected = rule === "boundaries/provider-sdk" && file.startsWith(providersDir) ? 0 : 2;
      expect(severity, `${rule} for ${file}`).toBe(expected);
    }
  }

  it(
    "for every file ESLint lints",
    async () => {
      const files = await lintedSourceFiles();
      const relative = files.map((file) => path.relative(repoRoot, file).split(path.sep).join("/"));
      expect(files.length).toBeGreaterThan(20);
      // Found from the repository root, not from a list of folders.
      for (const location of ["apps/", "packages/", "scripts/", "tooling/", "eslint.config.mjs"]) {
        expect(
          relative.some((file) => file.startsWith(location)),
          location,
        ).toBe(true);
      }
      for (const [index, file] of files.entries()) {
        expectOn(await rulesFor(file), relative[index] ?? file);
      }
    },
    // Sized for a repository ten times today's and more.
    120_000,
  );

  it.each(Object.entries(futurePaths))("for %s, under the right row", async (file, scope) => {
    const rules = await rulesFor(path.join(repoRoot, file));

    expectOn(rules, file);
    expect(rules["boundaries/workspace-imports"]?.[1]?.scope).toBe(scope);
    expect(rules["boundaries/restricted-modules"]?.[1]?.scope).toBe(scope);
  });
});
