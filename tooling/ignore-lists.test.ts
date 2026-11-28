// The three ignore lists (.gitignore, the ESLint config, .prettierignore) name
// generated output where the tools write it. A source folder that happens to be
// called "build", "out", "dist" or "coverage" must still be committed, linted and
// format-checked.

import { execFileSync } from "node:child_process";
import path from "node:path";

import { ESLint } from "eslint";
import { getFileInfo } from "prettier";
import { describe, expect, it } from "vitest";

import { repoRoot } from "./boundaries/source-files";

/** Whether git would ignore the path (`git check-ignore` only reads). */
function gitIgnores(file: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "--quiet", "--no-index", file], { cwd: repoRoot });
    return true;
  } catch (error) {
    if ((error as { status?: number }).status === 1) return false;
    throw error;
  }
}

async function prettierIgnores(file: string): Promise<boolean> {
  const info = await getFileInfo(path.join(repoRoot, file), {
    ignorePath: [path.join(repoRoot, ".gitignore"), path.join(repoRoot, ".prettierignore")],
  });
  return info.ignored;
}

const eslint = new ESLint({ cwd: repoRoot });
const eslintIgnores = (file: string) => eslint.isPathIgnored(path.join(repoRoot, file));

const sourcePaths = [
  "packages/harness/src/runs/build/index.ts",
  "packages/exporter/src/out/index.ts",
  "apps/builder/src/app/build/page.tsx",
  "packages/blocks/src/dist/x.ts",
  "packages/checks/src/coverage/report.ts",
  "apps/builder/src/ui/out/Panel.tsx",
  "scripts/build/run.mjs",
];

// Prettier reads .gitignore too, so these are ignored by all three.
const generatedPaths = [
  "apps/builder/.next/server/app/page.js",
  "apps/builder/out/index.html",
  "packages/exporter/dist/index.js",
  "coverage/index.html",
  "node_modules/react/index.js",
];

describe("ignore lists", () => {
  it.each(sourcePaths)("do not ignore the source path %s", async (file) => {
    expect(gitIgnores(file), "git").toBe(false);
    expect(await eslintIgnores(file), "ESLint").toBe(false);
    expect(await prettierIgnores(file), "Prettier").toBe(false);
  });

  it.each(generatedPaths)("ignore the generated path %s", async (file) => {
    expect(gitIgnores(file), "git").toBe(true);
    expect(await prettierIgnores(file), "Prettier").toBe(true);
    if (file.endsWith(".js") || file.endsWith(".ts")) {
      expect(await eslintIgnores(file), "ESLint").toBe(true);
    }
  });
});
