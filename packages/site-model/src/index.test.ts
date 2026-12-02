import { describe, expect, it } from "vitest";

import manifest from "../package.json";

describe("@builder/site-model", () => {
  it("depends on no other package here", () => {
    const dependencies = (manifest as { dependencies?: Record<string, string> }).dependencies ?? {};

    expect(Object.keys(dependencies).filter((name) => name.startsWith("@builder/"))).toEqual([]);
  });
});
