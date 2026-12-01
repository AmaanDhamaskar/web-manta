// What this test can and cannot see: it counts the loads of React (and of the
// JSX runtimes the compiler imports for JSX) that go through Vitest's module
// graph, which covers every source file Vite transforms. A dependency in
// node_modules that loads React itself is invisible to it, and the shared DOM
// setup (vitest.dom-setup.ts) has already loaded React through Testing Library
// before this file runs. So each assertion compares the loads caused by one
// fresh import of an entry point with a baseline taken just before it, and
// none assumes React is absent from memory.
//
// Loading each entry point also builds what it builds at load time: the
// definitions entry makes the registry (`createRegistry` throws on a faulty
// block, naming it), and the components entry makes the catalogue (which throws
// on a registered block with no component). A mistake in a block fails here first.
import { describe, expect, it, vi } from "vitest";

import manifest from "../package.json";

const reactModules = [
  "react",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "react-dom",
  "react-dom/server",
] as const;
const reactLoads: string[] = [];

/**
 * Imports a module afresh, with every React module wrapped so that loading it is
 * recorded, and returns what the module exports and the React modules it loaded.
 * The module registry and the wrappers are renewed on every call, so a load
 * earlier in this file cannot hide a later one.
 */
async function importFresh<Module>(load: () => Promise<Module>) {
  vi.resetModules();
  for (const name of reactModules) {
    vi.doUnmock(name);
    vi.doMock(name, async (importOriginal) => {
      reactLoads.push(name);
      return importOriginal<Record<string, unknown>>();
    });
  }
  const before = reactLoads.length;
  const exports = await load();
  return { exports, loaded: reactLoads.slice(before) };
}

describe("@builder/blocks", () => {
  it("exposes exactly the two entry points, with no root entry", () => {
    expect(Object.keys(manifest.exports).sort()).toEqual(["./components", "./definitions"]);
  });

  it("loads the definitions entry point without importing React or its JSX runtime", async () => {
    const { exports, loaded } = await importFresh(() => import("./definitions"));

    expect(loaded).toEqual([]);
    expect(exports.blockDefinitionsPlaceholder.name).toBe("@builder/blocks/definitions");
    expect(exports.blockDefinitionsPlaceholder.uses).toEqual(["@builder/site-model"]);
  });

  it("builds the registry from every block's definition and the font list when the definitions load", async () => {
    const { exports } = await importFresh(() => import("./definitions"));

    // Every block registered, whichever they are; the header is among them.
    expect(exports.blockRegistry.list().map((definition) => definition.type)).toContain("header");
    expect(exports.blockRegistry.list()).toEqual(exports.blockDefinitions);
    expect(exports.blockRegistry.fonts()).toEqual(exports.fontChoices);
    expect(exports.brandToCss).toBeTypeOf("function");
    expect(exports.fontFaceCss).toBeTypeOf("function");
  });

  it("loads React for the components entry point, and renders", async () => {
    const { exports, loaded } = await importFresh(() => import("./components"));
    const element = exports.BlockComponentsPlaceholder();

    expect(loaded).toContain("react");
    expect(element.type).toBe("span");
    expect(element.props).toEqual({
      "data-package": "@builder/blocks/components",
      children: "@builder/blocks/components (uses @builder/blocks/definitions)",
    });
  });

  it("pairs every registered block with its component when the components load, and collects their CSS", async () => {
    const { exports } = await importFresh(() => import("./components"));

    // Every registered definition has its component, and every component a registered
    // definition: the same objects, in the registry's order.
    const definitions = await import("./definitions");
    expect(exports.siteCatalogue.blocks.map((block) => block.definition)).toEqual(
      definitions.blockRegistry.list(),
    );
    expect(new Set(exports.siteCatalogue.blocks)).toEqual(new Set(exports.blockComponents));
    expect(exports.blockComponents).toHaveLength(definitions.blockDefinitions.length);
    expect(exports.siteCatalogue.block("header")?.definition.type).toBe("header");
    expect(exports.fullSiteStylesheet()).toContain(".sb-header {");
    expect(exports.SiteRenderer).toBeTypeOf("function");
  });

  it("sees React loaded again on a second fresh import, so the count does not depend on order", async () => {
    await importFresh(() => import("./components"));
    const { loaded } = await importFresh(() => import("./components"));

    expect(loaded).toContain("react");
  });
});
