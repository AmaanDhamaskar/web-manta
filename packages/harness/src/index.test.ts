import { describe, expect, it } from "vitest";

import manifest from "../package.json";

const workspaceDependencies = (dependencies: Record<string, string>): string[] =>
  Object.keys(dependencies)
    .filter((name) => name.startsWith("@builder/"))
    .sort();

describe("@builder/harness", () => {
  it("exports nothing yet: M3 adds the AI runtime", async () => {
    expect(Object.keys(await import("./index"))).toEqual([]);
  });

  it("depends only on the site model and the blocks", () => {
    expect(workspaceDependencies(manifest.dependencies)).toEqual([
      "@builder/blocks",
      "@builder/site-model",
    ]);
  });
});
