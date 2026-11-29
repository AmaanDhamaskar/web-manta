// The boundary rules do not bend (CLAUDE.md, "Rules that do not bend"). ESLint
// lets a comment switch rules off for a line or a file, and a lint rule against
// that could itself be switched off the same way, so this test lints every file
// `eslint .` lints, through ESLint's API, and fails on:
//   - a boundaries/* problem that a disable directive suppressed, in any form
//     ESLint honours (ESLint reports it in `suppressedMessages`, so the test
//     never reads directives its own way);
//   - a disable directive with no rule list, which switches every rule off,
//     whether or not it suppresses anything today;
//   - an inline configuration comment ("eslint" or "eslint-env").
// Disable directives that name only other rules stay allowed.
//
// The last two are found by a rule this test adds to its own run, `guard/directives`.
// It takes the directive comments from ESLint's SourceCode (getDisableDirectives,
// getInlineConfigNodes), so ESLint decides what is a directive. To learn whether
// a disable directive switches every rule off, it reports a probe problem where
// the directive applies: a directive that names only other rules leaves the
// probe alone, and one that ESLint reads as "every rule" suppresses it. Only a
// comment that names `guard/directives` itself could hide from it, which is
// deliberate evasion and left to review.

import path from "node:path";

import type { ESLint, Rule } from "eslint";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { lintedSourceFiles, repoRoot, untypedESLint } from "./source-files";

/** The parts of ESLint 9's SourceCode the guard uses (see "Custom Languages" in ESLint's docs). */
interface DirectiveSource {
  lines: string[];
  getDisableDirectives(): {
    directives: { type: string; node: { loc: { start: Position; end: Position } } }[];
  };
  getInlineConfigNodes(): { type: string; value: string; loc: { start: Position } }[];
}
interface Position {
  line: number;
  column: number;
}

const guardRule: Rule.RuleModule = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      probe: "probe for a disable directive that switches every rule off",
      inlineConfig: 'an inline "{{label}}" comment reconfigures lint',
    },
  },
  create(context) {
    const source = context.sourceCode as unknown as Partial<DirectiveSource>;
    if (
      typeof source.getDisableDirectives !== "function" ||
      typeof source.getInlineConfigNodes !== "function" ||
      !Array.isArray(source.lines)
    ) {
      throw new Error(
        "ESLint's SourceCode no longer offers getDisableDirectives and getInlineConfigNodes; update tooling/boundaries/no-rule-switches.test.ts.",
      );
    }
    const { lines } = source;
    const { directives } = source.getDisableDirectives();
    const configNodes = source.getInlineConfigNodes();
    return {
      Program() {
        for (const { type, node } of directives) {
          // Where the directive applies: the line after it, its own line, or
          // everything from its end.
          let at: Position | null = null;
          if (type === "disable-next-line") {
            const line = node.loc.end.line + 1;
            at = line <= lines.length ? { line, column: 0 } : null;
          } else if (type === "disable-line") {
            at = { line: node.loc.start.line, column: 0 };
          } else if (type === "disable") {
            at = node.loc.end;
          }
          if (at) context.report({ loc: { start: at, end: at }, messageId: "probe" });
        }
        for (const comment of configNodes) {
          // ESLint has decided this comment is a directive; read which one. Its
          // label is the first word (ESLint trims the comment before matching).
          const label = /^(eslint-env|eslint)(?:\s|$)/u.exec(comment.value.trim())?.[1];
          if (label) {
            context.report({
              loc: { start: comment.loc.start, end: comment.loc.start },
              messageId: "inlineConfig",
              data: { label },
            });
          }
        }
      },
    };
  },
};

const guardRuleId = "guard/directives";

/** ESLint over the repository's config, running only the boundary rules and the guard rule. */
function guardESLint(): ESLint {
  return untypedESLint({
    overrideConfig: [
      {
        plugins: { guard: { rules: { directives: guardRule } } },
        rules: { [guardRuleId]: "error" },
      },
      { linterOptions: { reportUnusedDisableDirectives: "off", reportUnusedInlineConfigs: "off" } },
    ],
    ruleFilter: ({ ruleId }) => ruleId.startsWith("boundaries/") || ruleId === guardRuleId,
  });
}

/** What the guard finds in lint results, one line per problem. */
function guardProblems(results: ESLint.LintResult[]): string[] {
  return results.flatMap((result) => {
    const file = path.relative(repoRoot, result.filePath).split(path.sep).join("/");
    const at = (line: number) => `${file}:${line}`;
    const problems: string[] = [];
    for (const message of result.messages) {
      if (message.fatal)
        problems.push(`${at(message.line)}: could not be read: ${message.message}`);
      if (message.ruleId === guardRuleId && message.messageId === "inlineConfig") {
        problems.push(`${at(message.line)}: ${message.message}`);
      }
    }
    for (const message of result.suppressedMessages) {
      if (message.ruleId?.startsWith("boundaries/")) {
        problems.push(`${at(message.line)}: a comment switches off ${message.ruleId}`);
      } else if (message.ruleId === guardRuleId && message.messageId === "probe") {
        problems.push(
          `${at(message.line)}: a disable directive with no rule list switches every rule off`,
        );
      } else if (message.ruleId === guardRuleId) {
        problems.push(`${at(message.line)}: a comment hides: ${message.message}`);
      }
    }
    return problems;
  });
}

let eslint: ESLint;

beforeAll(() => {
  eslint = guardESLint();
});

// Sized for a repository ten times today's and more: a run over 2,000 extra small
// files (linted, then listed again to compare) took about six seconds when this
// was written.
const wholeRepositoryTimeout = 120_000;

describe("no comment switches the boundary rules off", () => {
  it(
    "in any file ESLint lints",
    async () => {
      const results = await eslint.lintFiles(["."]);
      const files = results.map((result) => path.relative(repoRoot, result.filePath));
      const relative = files.map((file) => file.split(path.sep).join("/"));
      expect(files.length).toBeGreaterThan(20);
      // The boundary lint fixtures are meant to fail and are linted by their own test;
      // other folders named "fixtures" (test data in a package) are linted as usual.
      expect(relative.filter((file) => file.startsWith("tooling/boundaries/fixtures/"))).toEqual(
        [],
      );
      // Found from the repository root, not from a list of folders: the root files
      // are in, and the files are exactly those `eslint .` lints.
      for (const location of [
        "apps/",
        "packages/",
        "scripts/",
        "tooling/",
        "eslint.config.mjs",
        "vitest.config.mts",
        "vitest.dom-setup.ts",
      ]) {
        expect(
          relative.some((file) => file.startsWith(location)),
          location,
        ).toBe(true);
      }
      expect(results.map((result) => result.filePath).sort()).toEqual(await lintedSourceFiles());

      expect(
        guardProblems(results),
        "The boundary rules do not bend (CLAUDE.md, Rules that do not bend); remove these comments:",
      ).toEqual([]);
    },
    wholeRepositoryTimeout,
  );

  // A file in packages/harness/src that breaks all three boundary rules.
  const probe = [
    'import "ai";',
    'import "react";',
    'import "@builder/blocks/components";',
    "",
    "export const value = 1;",
    "",
  ].join("\n");
  const lintProbe = async (code: string, linter = eslint) =>
    guardProblems(
      await linter.lintText(code, {
        filePath: path.join(repoRoot, "packages/harness/src/probe.ts"),
      }),
    );

  it("lints the probe with all three boundary rules, so the cases below mean something", async () => {
    const [result] = await eslint.lintText(probe, {
      filePath: path.join(repoRoot, "packages/harness/src/probe.ts"),
    });
    expect(result?.messages.map((message) => message.ruleId).sort()).toEqual([
      "boundaries/provider-sdk",
      "boundaries/restricted-modules",
      "boundaries/workspace-imports",
    ]);
  });

  it.each([
    // Forms the third review of M0-T02 found getting past a guard that parsed comments itself.
    ["/* eslint-disable --- generated file */\n", 4],
    ['// eslint-disable-next-line "boundaries/provider-sdk" -- needed\n', 1, 'import "ai";'],
    ["/* eslint-disable 'boundaries/restricted-modules', \"boundaries/workspace-imports\" */\n", 2],
    // Other forms ESLint honours.
    ["/* eslint-disable */\n", 4],
    ["/* eslint-disable -- no reason is enough */\n", 4],
    ["/* eslint-disable , */\n", 4],
    ["// eslint-disable-next-line\n", 2, 'import "ai";'],
    ["// eslint-disable-next-line boundaries/provider-sdk\n", 1, 'import "ai";'],
    ["/* eslint-disable no-console, boundaries/restricted-modules */\n", 1],
    ["/*\n  eslint-disable\n    boundaries/workspace-imports\n*/\n", 1],
    ['/* eslint boundaries/provider-sdk: "off" */\n', 1],
    ["/* eslint-env node */\n", 1],
  ])("reports %j", async (comment, count, line?: string) => {
    const code = line === undefined ? comment + probe : probe.replace(line, comment + line);
    // ESLint 9 prints a deprecation warning for "eslint-env", through the
    // process.emitWarning it finds when an instance is made; this case expects it.
    const quiet = comment.includes("eslint-env")
      ? vi.spyOn(process, "emitWarning").mockImplementation(() => undefined)
      : null;
    const problems = await lintProbe(code, quiet ? guardESLint() : eslint).finally(() =>
      quiet?.mockRestore(),
    );

    expect(problems, problems.join("\n")).toHaveLength(count);
  });

  it("reports a switch on the probe's line", async () => {
    const code = probe.replace(
      'import "ai";',
      'import "ai"; // eslint-disable-line boundaries/provider-sdk -- just this once',
    );
    expect(await lintProbe(code)).toEqual([
      "packages/harness/src/probe.ts:1: a comment switches off boundaries/provider-sdk",
    ]);
  });

  it("reports a disable directive with no rule list even where nothing breaks a rule", async () => {
    expect(await lintProbe("/* eslint-disable */\nexport const value = 1;\n")).toEqual([
      "packages/harness/src/probe.ts:1: a disable directive with no rule list switches every rule off",
    ]);
  });

  it.each([
    "// eslint-disable-next-line no-console -- printing is the point of this script\nconsole.log(1);\n",
    "/* eslint-disable no-console */\nconsole.log(1);\n/* eslint-enable no-console */\n",
    "/* eslint-enable */\n",
    "// eslint-disabled features are listed below\n",
    "// see the eslint config\n",
    "/* global window */\n",
  ])("allows %j", async (code) => {
    expect(await lintProbe(`import "@builder/site-model";\n${code}`)).toEqual([]);
  });
});
