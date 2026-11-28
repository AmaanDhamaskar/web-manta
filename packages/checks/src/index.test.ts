import { describe, expect, it } from "vitest";

import manifest from "../package.json";
import { checksPlaceholder } from "./index";

const workspaceDependencies = (dependencies: Record<string, string>): string[] =>
  Object.keys(dependencies)
    .filter((name) => name.startsWith("@builder/"))
    .sort();

describe("@builder/checks", () => {
  it("names its own package", () => {
    expect(checksPlaceholder.name).toBe(manifest.name);
    expect(checksPlaceholder.name).toBe("@builder/checks");
  });

  it("uses only the site model and blocks, never the harness", () => {
    expect(checksPlaceholder.uses).toEqual(["@builder/site-model", "@builder/blocks/definitions"]);
    expect(workspaceDependencies(manifest.dependencies)).toEqual([
      "@builder/blocks",
      "@builder/site-model",
    ]);
  });
});
