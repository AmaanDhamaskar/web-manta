import { describe, expect, it } from "vitest";

import manifest from "../package.json";
import { harnessPlaceholder } from "./index";

const workspaceDependencies = (dependencies: Record<string, string>): string[] =>
  Object.keys(dependencies)
    .filter((name) => name.startsWith("@builder/"))
    .sort();

describe("@builder/harness", () => {
  it("names its own package", () => {
    expect(harnessPlaceholder.name).toBe(manifest.name);
    expect(harnessPlaceholder.name).toBe("@builder/harness");
  });

  it("uses only the site model and the block definitions", () => {
    expect(harnessPlaceholder.uses).toEqual(["@builder/site-model", "@builder/blocks/definitions"]);
    expect(workspaceDependencies(manifest.dependencies)).toEqual([
      "@builder/blocks",
      "@builder/site-model",
    ]);
  });
});
