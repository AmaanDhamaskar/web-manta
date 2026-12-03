// The three ignore lists (.gitignore, the ESLint config, .prettierignore) name
// generated output where the tools write it. A source folder that happens to be
// called "build", "out", "dist" or "coverage" must still be committed, linted and
// format-checked, and no ESLint ignore entry may cover the workspaces' source.

import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { ESLint } from "eslint";
import { getFileInfo } from "prettier";
import { describe, expect, it } from "vitest";

import eslintConfig from "../eslint.config.mjs";
import { codeFile, codeFilesUnder, repoRoot, sourceRoots } from "./boundaries/source-files";

const notAWorkTree =
  "tooling/ignore-lists.test.ts checks .gitignore with git, so it must run inside a git work tree (a clone of the repository). Run the tests from a clone, not from a copy of the files.";

/**
 * Whether the repository's own ignore files make git ignore the path. Reads only
 * (`git check-ignore`). The user's global ignore file is switched off
 * (`core.excludesFile` set to nothing), so the answer is the same on every machine.
 * Git runs in the C locale, so its messages are in English wherever it runs.
 */
function gitIgnores(
  file: string,
  { cwd = repoRoot, env = process.env }: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): boolean {
  try {
    execFileSync(
      "git",
      ["-c", "core.excludesFile=", "check-ignore", "--quiet", "--no-index", file],
      {
        cwd,
        env: { ...env, LC_ALL: "C" },
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    return true;
  } catch (error) {
    const { status, stderr } = error as { status?: number; stderr?: Buffer };
    if (status === 1) return false;
    if (String(stderr).includes("not a git repository")) throw new Error(notAWorkTree);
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

describe("the git check", () => {
  /** A scratch folder outside the repository, removed afterwards. */
  function withScratch(run: (dir: string) => void) {
    const dir = mkdtempSync(path.join(tmpdir(), "ignore-lists-"));
    try {
      run(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("does not read the machine's global git ignore file", () => {
    withScratch((dir) => {
      // A global ignore file that ignores everything, both where git looks by
      // default and where a global core.excludesFile setting points.
      mkdirSync(path.join(dir, "xdg", "git"), { recursive: true });
      writeFileSync(path.join(dir, "xdg", "git", "ignore"), "*\n");
      writeFileSync(path.join(dir, "ignore-everything"), "*\n");
      writeFileSync(
        path.join(dir, "gitconfig"),
        `[core]\n\texcludesFile = ${path.join(dir, "ignore-everything")}\n`,
      );
      for (const env of [
        { ...process.env, XDG_CONFIG_HOME: path.join(dir, "xdg"), GIT_CONFIG_GLOBAL: "/dev/null" },
        { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, "gitconfig") },
      ]) {
        expect(gitIgnores("packages/harness/src/runs/build/index.ts", { env })).toBe(false);
      }
    });
  });

  it("says plainly that it needs a git work tree when run outside one", () => {
    withScratch((dir) => {
      const env = { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(dir) };
      expect(() => gitIgnores("x.ts", { cwd: dir, env })).toThrow(notAWorkTree);
    });
  });

  it("says so under a translated locale too", () => {
    // A stand-in git first on PATH that answers like a git with translations
    // installed: in German unless LC_ALL is C. It is written under
    // node_modules/.cache, which may hold executables wherever npm scripts run.
    const cache = path.join(repoRoot, "node_modules", ".cache");
    mkdirSync(cache, { recursive: true });
    const bin = mkdtempSync(path.join(cache, "ignore-lists-git-"));
    try {
      writeFileSync(
        path.join(bin, "git"),
        [
          "#!/bin/sh",
          'if [ "$LC_ALL" = C ]; then',
          "  echo 'fatal: not a git repository (or any of the parent directories): .git' >&2",
          "else",
          "  echo 'fatal: Kein Git-Repository (oder irgendeines der Elternverzeichnisse): .git' >&2",
          "fi",
          "exit 128",
          "",
        ].join("\n"),
      );
      chmodSync(path.join(bin, "git"), 0o755);
      const env = {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
        LC_ALL: "de_DE.UTF-8",
        LANGUAGE: "de",
      };
      expect(() => gitIgnores("x.ts", { env })).toThrow(notAWorkTree);
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  });
});

describe("ESLint lints the workspaces' source", () => {
  const roots = sourceRoots();

  it("finds the source folders", () => {
    expect(roots).toContain("apps/builder/src");
    expect(roots).toContain("apps/builder/e2e");
    expect(roots).toContain("packages/site-model/src");
  });

  it("ignores no code file under apps/*/src, apps/builder/e2e or packages/*/src", async () => {
    const files = roots.flatMap((root) => codeFilesUnder(path.join(repoRoot, root)));
    expect(files.length).toBeGreaterThan(10);
    const ignored: string[] = [];
    for (const file of files) {
      if (await eslint.isPathIgnored(file)) ignored.push(path.relative(repoRoot, file));
    }
    expect(ignored, "Remove the ESLint ignore entry that covers these source files:").toEqual([]);
  });

  // An ignore entry over a source folder must fail even before a file is there.
  // Every plain name in an ignore entry ("legacy" in "packages/harness/src/legacy/")
  // is tried as a folder, and as a file when it is a code file, in every source
  // folder. node_modules is never source.
  it("has no ignore entry that would cover a file later added to a source folder", async () => {
    const ignorePatterns = eslintConfig.flatMap((config) =>
      Object.keys(config).every((key) => key === "ignores" || key === "name")
        ? (config.ignores ?? [])
        : [],
    );
    expect(ignorePatterns).toContain("**/node_modules/");
    const names = new Set(
      ignorePatterns.flatMap((pattern) =>
        pattern
          .split("/")
          .filter((name) => name !== "" && name !== "node_modules" && !/[*?{}[\]!]/u.test(name)),
      ),
    );
    const probes = roots.flatMap((root) =>
      [...names].flatMap((name) => [
        `${root}/${name}/probe.ts`,
        ...(codeFile.test(name) ? [`${root}/${name}`] : []),
      ]),
    );
    const ignored: string[] = [];
    for (const probe of probes) {
      if (await eslintIgnores(probe)) ignored.push(probe);
    }
    expect(ignored, "These source paths would be ignored by ESLint:").toEqual([]);
  });

  it("still ignores the boundary fixtures, which the boundary test lints itself", async () => {
    expect(await eslintIgnores("tooling/boundaries/fixtures/forbidden/harness--react.ts")).toBe(
      true,
    );
  });
});
