import { describe, expect, it } from "vitest";

import manifest from "../package.json";
import { siteModelPlaceholder } from "./index";

describe("@builder/site-model", () => {
  it("names its own package", () => {
    expect(siteModelPlaceholder.name).toBe(manifest.name);
    expect(siteModelPlaceholder.name).toBe("@builder/site-model");
  });

  it("depends on no other package here", () => {
    const dependencies = (manifest as { dependencies?: Record<string, string> }).dependencies ?? {};

    expect(siteModelPlaceholder.uses).toEqual([]);
    expect(Object.keys(dependencies).filter((name) => name.startsWith("@builder/"))).toEqual([]);
  });
});
