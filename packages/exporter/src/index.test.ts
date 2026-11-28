import { describe, expect, it } from "vitest";

import manifest from "../package.json";
import { exporterPlaceholder } from "./index";

const workspaceDependencies = (dependencies: Record<string, string>): string[] =>
  Object.keys(dependencies)
    .filter((name) => name.startsWith("@builder/"))
    .sort();

describe("@builder/exporter", () => {
  it("names its own package", () => {
    expect(exporterPlaceholder.name).toBe(manifest.name);
    expect(exporterPlaceholder.name).toBe("@builder/exporter");
  });

  it("uses only the site model, blocks and checks, never the harness", () => {
    expect(exporterPlaceholder.uses).toEqual([
      "@builder/site-model",
      "@builder/blocks/definitions",
      "@builder/checks",
    ]);
    expect(workspaceDependencies(manifest.dependencies)).toEqual([
      "@builder/blocks",
      "@builder/checks",
      "@builder/site-model",
    ]);
  });
});
