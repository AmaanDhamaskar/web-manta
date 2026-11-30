// Where the builder keeps its projects: `BUILDER_DATA_DIR`, read here and
// nowhere else. The store itself is given the folder as an argument.
//
// The default is `.data` at the repository root (docs/architecture.md,
// "Repository layout"; git ignores it). `npm run dev` starts Next.js inside
// `apps/builder`, so a relative folder is resolved against the repository root,
// found by walking up from the working directory to the `package.json` that
// declares the workspaces, and against the working directory when there is none
// (an app deployed on its own).

import { readFileSync } from "node:fs";
import path from "node:path";

export const defaultDataDir = ".data";

function declaresWorkspaces(folder: string): boolean {
  try {
    const manifest: unknown = JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8"));
    return typeof manifest === "object" && manifest !== null && "workspaces" in manifest;
  } catch {
    return false;
  }
}

/** The repository root above `from`, or `from` itself when no folder above declares workspaces. */
export function findRepositoryRoot(from: string): string {
  let folder = path.resolve(from);
  for (;;) {
    if (declaresWorkspaces(folder)) return folder;
    const parent = path.dirname(folder);
    if (parent === folder) return path.resolve(from);
    folder = parent;
  }
}

/** The absolute folder projects are kept in, from `BUILDER_DATA_DIR` (default `.data`). */
export function resolveDataDir(
  env: Readonly<Record<string, string | undefined>> = process.env,
  cwd: string = process.cwd(),
): string {
  const configured = env.BUILDER_DATA_DIR?.trim();
  const folder = configured === undefined || configured === "" ? defaultDataDir : configured;
  return path.isAbsolute(folder)
    ? path.normalize(folder)
    : path.resolve(findRepositoryRoot(cwd), folder);
}
