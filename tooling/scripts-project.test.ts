// TypeScript scripts under scripts/ belong to tooling/tsconfig.json, so
// `npm run typecheck` checks them and ESLint lints them with type information.
// No TypeScript script exists yet, so the include globs are checked on a copy
// of the two tsconfig files in a scratch folder, and the ESLint side through the
// config ESLint computes for a script's path.

import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { ESLint } from "eslint";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { repoRoot } from "./boundaries/source-files";

const scriptFiles = ["scripts/x.ts", "scripts/report/summary.ts", "scripts/report/run.mts"];

describe("TypeScript scripts", () => {
  it("are included in tooling/tsconfig.json, at any depth, beside the .mjs scripts", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "scripts-project-"));
    try {
      mkdirSync(path.join(dir, "tooling"));
      copyFileSync(path.join(repoRoot, "tsconfig.base.json"), path.join(dir, "tsconfig.base.json"));
      copyFileSync(
        path.join(repoRoot, "tooling", "tsconfig.json"),
        path.join(dir, "tooling", "tsconfig.json"),
      );
      for (const file of [...scriptFiles, "scripts/eval.mjs", "scripts/report/old.mjs"]) {
        mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        writeFileSync(path.join(dir, file), "export {};\n");
      }

      const parsed = ts.getParsedCommandLineOfConfigFile(
        path.join(dir, "tooling", "tsconfig.json"),
        {},
        {
          ...ts.sys,
          onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
            throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
          },
        },
      );
      const included = (parsed?.fileNames ?? []).map((file) =>
        path.relative(dir, file).split(path.sep).join("/"),
      );

      expect(included).toEqual(
        expect.arrayContaining([...scriptFiles, "scripts/eval.mjs", "scripts/report/old.mjs"]),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(scriptFiles)(
    "%s is linted with tooling/tsconfig.json's type information",
    async (file) => {
      const eslint = new ESLint({ cwd: repoRoot });
      const config = (await eslint.calculateConfigForFile(path.join(repoRoot, file))) as {
        languageOptions?: { parserOptions?: Record<string, unknown> };
        rules?: Record<string, [number, ...unknown[]] | undefined>;
      };

      expect(config.languageOptions?.parserOptions).toMatchObject({
        projectService: false,
        project: "./tooling/tsconfig.json",
      });
      // A rule that needs type information is on.
      expect(config.rules?.["@typescript-eslint/no-floating-promises"]?.[0]).toBe(2);
    },
  );
});
