// The repository's code files, as ESLint sees them. Shared by the tooling tests.
//
//   lintedSourceFiles()  every file `eslint .` lints, enumerated by ESLint itself
//                        from the repository root, so a new top-level folder is
//                        included without touching this file.
//   sourceRoots()        the folders that hold the workspaces' source code
//                        (apps/*/src, apps/builder/e2e, packages/*/src), which
//                        ESLint must never ignore.
//   codeFilesUnder()     every code file below a folder, found on disk.

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { ESLint } from "eslint";
import tseslint from "typescript-eslint";

export const repoRoot = path.resolve(import.meta.dirname, "../..");

export const codeFile = /\.(?:[cm]?[jt]sx?)$/u;

/**
 * An ESLint instance over the repository's own config, without type-aware
 * linting: the boundary rules need no type information, and building the
 * TypeScript programs would make a run over every file take minutes, not seconds.
 *
 * @param options further ESLint options (an extra config, a rule filter)
 */
export function untypedESLint(
  options: { overrideConfig?: ESLint.Options["overrideConfig"] } & Pick<
    ESLint.Options,
    "ruleFilter"
  > = {},
): ESLint {
  const extra = options.overrideConfig;
  return new ESLint({
    cwd: repoRoot,
    overrideConfig: [
      tseslint.configs.disableTypeChecked,
      ...(extra === undefined || extra === null ? [] : Array.isArray(extra) ? extra : [extra]),
    ],
    ...(options.ruleFilter ? { ruleFilter: options.ruleFilter } : {}),
  });
}

/**
 * Absolute paths, sorted, of every file `eslint .` lints from the repository
 * root. ESLint finds them itself (its own walk, `files` patterns and ignores);
 * no rule runs, so this costs one parse per file.
 */
export async function lintedSourceFiles(): Promise<string[]> {
  const results = await untypedESLint({ ruleFilter: () => false }).lintFiles(["."]);
  return results.map((result) => result.filePath).sort();
}

/** Folders never walked on disk: installed modules and version control. */
const skippedFolders = new Set(["node_modules", ".git"]);

/** Absolute paths of every code file below `dir`, skipping installed modules. */
export function codeFilesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return skippedFolders.has(entry.name) ? [] : codeFilesUnder(full);
    return codeFile.test(entry.name) ? [full] : [];
  });
}

/**
 * The workspaces' source folders, relative to the repository root: src/ of every
 * app and package, and the browser tests in apps/builder/e2e.
 */
export function sourceRoots(): string[] {
  const roots = ["apps", "packages"].flatMap((parent) =>
    readdirSync(path.join(repoRoot, parent), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${parent}/${entry.name}/src`),
  );
  return [...roots, "apps/builder/e2e"]
    .filter((root) => existsSync(path.join(repoRoot, root)))
    .sort();
}
