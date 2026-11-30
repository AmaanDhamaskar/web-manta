// The block registry the server checks every site against, and the look a new
// site starts with: the one place the routes (and the store they make) get
// them from.
//
// A STAND-IN UNTIL M2. No real blocks exist yet, so this returns the site
// model's toy registry and test brand from `@builder/site-model/fixtures`, an
// entry point made for tests. M2 replaces this module, and only this module,
// with the real catalogue from `@builder/blocks/definitions` and a starting look
// made from its fonts (docs/decisions.md, M1-T13).
//
// `server-only` makes the build fail if a client component imports this, so the
// fixtures never reach a browser bundle through it.
import "server-only";

import type { BlockRegistry, Brand } from "@builder/site-model";
import { makeTestBrand, testRegistry } from "@builder/site-model/fixtures";

/** The blocks every site is checked against. */
export function blockRegistry(): BlockRegistry {
  return testRegistry;
}

/** The look a new site starts with, before the AI proposes one (its fonts are the registry's). */
export function startingBrand(): Brand {
  return makeTestBrand();
}
