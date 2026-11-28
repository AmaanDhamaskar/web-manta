// The repository's code files, as ESLint sees them: every file with a code
// extension under the given folders (and the given root files), minus what the
// ESLint config ignores. Shared by the tests in this folder.

import { readdirSync } from "node:fs";
import path from "node:path";

import type { ESLint } from "eslint";

export const repoRoot = path.resolve(import.meta.dirname, "../..");

const codeFile = /\.(?:[cm]?[jt]sx?)$/u;
/** Folders never walked: installed modules, build output and version control. */
const skippedFolders = new Set(["node_modules", ".next", ".git"]);

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return skippedFolders.has(entry.name) ? [] : walk(full);
    return codeFile.test(entry.name) ? [full] : [];
  });
}

/**
 * Absolute paths of the code files ESLint lints under `folders` (relative to the
 * repository root), plus the code files directly in the root when `root` is set.
 */
export async function lintedSourceFiles(
  eslint: ESLint,
  { folders, root }: { folders: string[]; root: boolean },
): Promise<string[]> {
  const candidates = [
    ...folders.flatMap((folder) => walk(path.join(repoRoot, folder))),
    ...(root
      ? readdirSync(repoRoot, { withFileTypes: true })
          .filter((entry) => entry.isFile() && codeFile.test(entry.name))
          .map((entry) => path.join(repoRoot, entry.name))
      : []),
  ];
  const linted: string[] = [];
  for (const file of candidates.sort()) {
    if (!(await eslint.isPathIgnored(file))) linted.push(file);
  }
  return linted;
}
