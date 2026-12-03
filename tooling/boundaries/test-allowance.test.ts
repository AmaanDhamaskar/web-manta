// Test files and shared test helpers (src/testing/) may import their package's
// dependencies and devDependencies, and vitest, past `restricted-modules` (see
// tooling/boundaries/plugin.mjs), and nothing else that a row forbids. That
// allowance must never reach the provider rule: a provider SDK listed in a
// package's dependencies or devDependencies still may not be imported outside
// packages/harness/src/providers, not even by a test.
// No package lists one today, so this test builds the plugin over stub
// workspaces in which harness does.

import path from "node:path";

import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import { createBoundariesPlugin } from "./plugin.mjs";
import { repoRoot } from "./source-files";

const stubWorkspaces = [
  {
    dir: "packages/harness",
    name: "@builder/harness",
    entries: ["@builder/harness"],
    dependencies: ["openai", "some-library"],
    devDependencies: ["ai", "@ai-sdk/anthropic", "some-test-helper"],
  },
];

const aiSdk = {
  label: "a provider SDK or the AI SDK",
  pattern: "^(?:ai|openai|@ai-sdk/[^/]+)(?:/|$)",
};
const testHelper = { label: "a test helper", pattern: "^some-test-helper(?:/|$)" };
const library = { label: "a library", pattern: "^some-library(?:/|$)" };
const unlisted = { label: "a package in neither list", pattern: "^date-fns(?:/|$)" };

function lint(code: string, file: string) {
  const linter = new Linter({ cwd: repoRoot, configType: "flat" });
  return linter
    .verify(
      code,
      [
        {
          files: ["**/*.ts"],
          languageOptions: { parser: tseslint.parser },
          plugins: { boundaries: createBoundariesPlugin(stubWorkspaces) },
          rules: {
            "boundaries/provider-sdk": [
              "error",
              { scope: "this file", rule: "Providers only.", forbid: [aiSdk] },
            ],
            "boundaries/restricted-modules": [
              "error",
              { scope: "harness", rule: "No helpers.", forbid: [testHelper, library, unlisted] },
            ],
          },
        },
      ],
      { filename: path.join(repoRoot, file) },
    )
    .map((message) => `${message.ruleId}:${message.messageId}`);
}

describe("the test-file allowance", () => {
  it("lets a test file import a devDependency that restricted-modules forbids", () => {
    expect(lint('import "some-test-helper";', "packages/harness/src/run.test.ts")).toEqual([]);
    expect(lint('import "some-test-helper";', "packages/harness/src/run.ts")).toEqual([
      "boundaries/restricted-modules:forbidden",
    ]);
  });

  it("lets a test file import a dependency of its package that restricted-modules forbids, and no other file", () => {
    expect(lint('import "some-library/sub";', "packages/harness/src/run.test.ts")).toEqual([]);
    expect(lint('import "some-library/sub";', "packages/harness/src/run.ts")).toEqual([
      "boundaries/restricted-modules:forbidden",
    ]);
  });

  it("still refuses, in a test file or a shared test helper, a package in neither list", () => {
    expect(lint('import "date-fns";', "packages/harness/src/run.test.ts")).toEqual([
      "boundaries/restricted-modules:forbidden",
    ]);
    expect(lint('import "date-fns";', "packages/harness/src/testing/fake.ts")).toEqual([
      "boundaries/restricted-modules:forbidden",
    ]);
  });

  it("gives a shared test helper under src/testing/ the same allowance, and the same limit", () => {
    expect(lint('import "some-test-helper";', "packages/harness/src/testing/fake.ts")).toEqual([]);
    expect(lint('import "some-library";', "packages/harness/src/testing/fake.ts")).toEqual([]);
    expect(lint('import "ai";', "packages/harness/src/testing/fake.ts")).toEqual([
      "boundaries/provider-sdk:forbidden",
    ]);
  });

  it("never lets a test file import a provider SDK, even one in dependencies or devDependencies", () => {
    expect(
      lint(
        'import "ai";\nimport "@ai-sdk/anthropic";\nimport "openai";',
        "packages/harness/src/run.test.ts",
      ),
    ).toEqual([
      "boundaries/provider-sdk:forbidden",
      "boundaries/provider-sdk:forbidden",
      "boundaries/provider-sdk:forbidden",
    ]);
  });
});
