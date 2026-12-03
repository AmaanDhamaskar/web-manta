import { readdirSync } from "node:fs";
import path from "node:path";

import { defineConfig } from "vitest/config";

const repoRoot = import.meta.dirname;

/** Setup shared by every project that runs in a DOM. */
const domSetup = path.join(repoRoot, "vitest.dom-setup.ts");

/**
 * Packages whose tests run in a DOM, because their code renders markup in the
 * browser. Every other package runs in Node, where it runs in the product.
 */
const domPackages = new Set(["blocks"]);

/**
 * Stylesheets a package's tests read as text with a `?raw` import. Vitest replaces
 * every CSS import with an empty string unless `css.include` names it, and a
 * `?raw` import is no exception. packages/blocks reads the font packages' own
 * stylesheets this way to check its font list against them, since it may not use
 * Node's file system (docs/decisions.md, M2-T01).
 */
const rawStylesheets: Record<string, RegExp[]> = { blocks: [/\.css\?raw$/u] };

// One Vitest project per package, found on disk, so a new package is tested
// without touching this file.
const packageNames = readdirSync(path.join(repoRoot, "packages"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

export default defineConfig({
  root: repoRoot,
  test: {
    // Tests import describe, it and expect from "vitest"; there are no globals.
    globals: false,
    projects: [
      ...packageNames.map((name) => ({
        test: {
          name,
          root: path.join(repoRoot, "packages", name),
          include: ["src/**/*.test.{ts,tsx}"],
          ...(domPackages.has(name)
            ? { environment: "jsdom", setupFiles: [domSetup] }
            : { environment: "node" }),
          ...(rawStylesheets[name] ? { css: { include: rawStylesheets[name] } } : {}),
        },
      })),
      {
        // The app's own "@/" alias (apps/builder/tsconfig.json "paths"), resolved the
        // way Next.js resolves it. Vite's resolve.tsconfigPaths reads the paths of the
        // tsconfig.json that includes each file.
        resolve: { tsconfigPaths: true },
        test: {
          name: "builder",
          root: path.join(repoRoot, "apps/builder"),
          // Browser tests live in e2e/ and run under Playwright, not here.
          include: ["src/**/*.test.{ts,tsx}"],
          environment: "jsdom",
          setupFiles: [domSetup],
        },
      },
      {
        test: {
          name: "tooling",
          root: path.join(repoRoot, "tooling"),
          include: ["**/*.test.ts"],
          environment: "node",
        },
      },
    ],
  },
});
