import { describe, expect, it } from "vitest";

import manifest from "../package.json";
import * as fixtures from "./fixtures";
import * as surface from "./index";

describe("the package manifest", () => {
  it("depends on zod and nothing else at run time", () => {
    expect(Object.keys(manifest.dependencies)).toEqual(["zod"]);
    expect(manifest.dependencies.zod).toMatch(/^\d+\.\d+\.\d+$/u);
  });

  it("offers the fixtures on their own entry point, apart from the product entry", () => {
    expect(manifest.exports).toEqual({
      ".": "./src/index.ts",
      "./fixtures": "./src/fixtures/index.ts",
    });
  });

  it("keeps the label registry itself inside the package", () => {
    expect(Object.keys(surface)).not.toContain("fieldMeta");
    expect(Object.keys(surface)).toContain("readFieldMeta");
    expect(Object.keys(surface)).toContain("toLabelledJsonSchema");
  });

  it("keeps test data out of the product entry", () => {
    for (const name of Object.keys(fixtures)) expect(Object.keys(surface)).not.toContain(name);
  });
});
