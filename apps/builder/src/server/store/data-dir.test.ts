// @vitest-environment node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { findRepositoryRoot, resolveDataDir } from "./data-dir";
import { makeTempDir, removeDir } from "./test-support";

let temp: string | undefined;

afterEach(async () => {
  if (temp !== undefined) await removeDir(temp);
  temp = undefined;
});

/** A repository-shaped tree: a root declaring workspaces, and the app inside it. */
async function repository(): Promise<{ root: string; app: string }> {
  temp = await makeTempDir();
  const root = path.join(temp, "repo");
  const app = path.join(root, "apps", "builder");
  await mkdir(app, { recursive: true });
  await writeFile(path.join(root, "package.json"), JSON.stringify({ workspaces: ["apps/*"] }));
  await writeFile(path.join(app, "package.json"), JSON.stringify({ name: "@builder/app" }));
  return { root, app };
}

describe("resolveDataDir", () => {
  it("defaults to .data at the repository root, from inside the app", async () => {
    const { root, app } = await repository();
    expect(resolveDataDir({}, app)).toBe(path.join(root, ".data"));
    expect(resolveDataDir({ BUILDER_DATA_DIR: "  " }, app)).toBe(path.join(root, ".data"));
  });

  it("resolves a relative BUILDER_DATA_DIR against the repository root", async () => {
    const { root, app } = await repository();
    expect(resolveDataDir({ BUILDER_DATA_DIR: "sites" }, app)).toBe(path.join(root, "sites"));
  });

  it("takes an absolute BUILDER_DATA_DIR as it is", async () => {
    const { app } = await repository();
    const elsewhere = path.join(temp ?? "", "elsewhere");
    expect(resolveDataDir({ BUILDER_DATA_DIR: elsewhere }, app)).toBe(elsewhere);
  });

  it("falls back to the working folder when no folder above declares workspaces", async () => {
    temp = await makeTempDir();
    expect(findRepositoryRoot(temp)).toBe(temp);
    expect(resolveDataDir({}, temp)).toBe(path.join(temp, ".data"));
  });

  it("finds this repository's root from the app, and only computes a path", () => {
    const appDir = path.resolve(import.meta.dirname, "../../..");
    const root = path.resolve(appDir, "../..");
    expect(findRepositoryRoot(appDir)).toBe(root);
    expect(resolveDataDir({}, appDir)).toBe(path.join(root, ".data"));
  });
});
