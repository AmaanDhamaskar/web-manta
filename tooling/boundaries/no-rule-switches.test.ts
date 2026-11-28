// The boundary rules do not bend (CLAUDE.md, "Rules that do not bend"). ESLint
// lets a comment switch rules off for a line or a file, and a lint rule against
// that could itself be switched off the same way, so this test reads the
// comments of every file ESLint lints and fails on:
//   - a disable directive that names a boundaries/* rule;
//   - a disable directive with no rule list (it switches every rule off);
//   - an inline config comment ("eslint" or "eslint-env") that reconfigures rules.
// Disable directives that name other rules, with a reason, stay allowed.

import { readFileSync } from "node:fs";
import path from "node:path";

import { ESLint, Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import { lintedSourceFiles, repoRoot } from "./source-files";

/** What is wrong with one comment, or null when it is fine. */
function ruleSwitchProblem(comment: { type: string; value: string }): string | null {
  const text = comment.value.trim();
  const directive = /^(eslint-disable(?:-next-line|-line)?)(?=\s|$)(.*)$/su.exec(text);
  if (directive) {
    const rules = (directive[2] ?? "")
      .split(/\s--\s/u)[0]!
      .split(",")
      .map((rule) => rule.trim())
      .filter(Boolean);
    if (rules.length === 0) return `"${directive[1]}" with no rule list switches every rule off`;
    const boundary = rules.filter((rule) => rule.startsWith("boundaries/"));
    if (boundary.length > 0) return `"${directive[1]}" switches off ${boundary.join(", ")}`;
    return null;
  }
  if (comment.type === "Block" && /^eslint-env(?=\s|$)/u.test(text)) {
    return '"eslint-env" reconfigures lint';
  }
  if (comment.type === "Block" && /^eslint(?=\s)/u.test(text)) {
    return 'an inline "eslint" comment reconfigures rules';
  }
  return null;
}

function problemsIn(file: string): string[] {
  // Parse with ESLint itself (no rules, inline config ignored) to read the comments.
  const linter = new Linter({ cwd: repoRoot, configType: "flat" });
  const messages = linter.verify(
    readFileSync(file, "utf8"),
    [
      {
        files: ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
        languageOptions: { parser: tseslint.parser },
        linterOptions: { noInlineConfig: true, reportUnusedInlineConfigs: "off" },
      },
    ],
    { filename: file },
  );
  const fatal = messages.find((message) => message.fatal);
  if (fatal) return [`could not be read: ${fatal.message}`];
  return linter
    .getSourceCode()
    .getAllComments()
    .flatMap((comment) => {
      const problem = ruleSwitchProblem(comment);
      return problem ? [`line ${comment.loc?.start.line ?? "?"}: ${problem}`] : [];
    });
}

describe("no comment switches the boundary rules off", () => {
  it("in any file ESLint lints", async () => {
    const eslint = new ESLint({ cwd: repoRoot });
    const files = await lintedSourceFiles(eslint, {
      folders: ["apps", "packages", "scripts", "tooling"],
      root: true,
    });
    expect(files.length).toBeGreaterThan(20);
    expect(files.some((file) => file.includes(`${path.sep}fixtures${path.sep}`))).toBe(false);

    const found = files.flatMap((file) =>
      problemsIn(file).map((problem) => `${path.relative(repoRoot, file)}, ${problem}`),
    );
    expect(
      found,
      "The boundary rules do not bend (CLAUDE.md, Rules that do not bend); remove these comments:",
    ).toEqual([]);
  });

  it.each([
    ["eslint-disable-next-line boundaries/provider-sdk", "Line"],
    ["eslint-disable-line boundaries/workspace-imports -- just this once", "Line"],
    ["eslint-disable no-console, boundaries/restricted-modules", "Block"],
    ["eslint-disable", "Block"],
    ["eslint-disable-next-line", "Line"],
    ["eslint-disable -- no reason is enough", "Block"],
    ["eslint-env node", "Block"],
    ['eslint boundaries/provider-sdk: "off"', "Block"],
  ])("reports %j", (value, type) => {
    expect(ruleSwitchProblem({ type, value: ` ${value} ` })).not.toBeNull();
  });

  it.each([
    ["eslint-disable-next-line no-console -- printing is the point of this script", "Line"],
    ["eslint-enable", "Block"],
    ["eslint-disabled features are listed below", "Line"],
    ["see the eslint config", "Line"],
  ])("allows %j", (value, type) => {
    expect(ruleSwitchProblem({ type, value: ` ${value} ` })).toBeNull();
  });
});
