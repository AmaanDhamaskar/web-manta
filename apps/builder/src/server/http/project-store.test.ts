// @vitest-environment node
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { cryptoRandom } from "./random";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("the app's one store", () => {
  it("is made once, on the folder BUILDER_DATA_DIR names, with the registry from blocks.ts", async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), "builder-app-store-"));
    try {
      vi.stubEnv("BUILDER_DATA_DIR", dataDir);
      const { projectStore } = await import("./project-store");
      const store = projectStore();
      expect(projectStore()).toBe(store);
      const { makeBakeryBrief } = await import("@builder/site-model/fixtures");
      const { createEmptySite } = await import("@builder/site-model");
      const { blockRegistry, startingBrand } = await import("../blocks");
      const site = createEmptySite(makeBakeryBrief(), {
        name: "Crumb",
        language: "en-GB",
        brand: startingBrand(),
        registry: blockRegistry(),
        random: cryptoRandom,
      });
      if (!site.ok) throw new Error(site.error.message);
      const made = await store.createProject({ site: site.value });
      expect(made.ok).toBe(true);
      expect(await readdir(path.join(dataDir, "projects"))).toHaveLength(1);
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});

describe("the random source for new ids", () => {
  it("gives numbers from 0 up to 1, from Node's crypto", () => {
    const seen = new Set<number>();
    for (let index = 0; index < 1000; index += 1) {
      const value = cryptoRandom();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      seen.add(value);
    }
    expect(seen.size).toBe(1000);
  });
});
