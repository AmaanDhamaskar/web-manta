// lint-as: apps/builder/e2e/gallery.spec.ts
// expect: none
import { siteCatalogue } from "@builder/blocks/components";
import { blockSamples } from "@builder/blocks/samples";

import { test } from "./test";

test("x", () => {
  blockSamples(siteCatalogue.blocks[0]!);
});
