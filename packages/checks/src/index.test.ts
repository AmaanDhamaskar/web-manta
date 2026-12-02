import { describe, expect, it } from "vitest";

import manifest from "../package.json";

const workspaceDependencies = (dependencies: Record<string, string>): string[] =>
  Object.keys(dependencies)
    .filter((name) => name.startsWith("@builder/"))
    .sort();

describe("@builder/checks", () => {
  it("exports nothing yet: M6 adds the quality checks", async () => {
    expect(Object.keys(await import("./index"))).toEqual([]);
  });

  it("depends only on the site model and the blocks, never the harness", () => {
    expect(workspaceDependencies(manifest.dependencies)).toEqual([
      "@builder/blocks",
      "@builder/site-model",
    ]);
  });
});
