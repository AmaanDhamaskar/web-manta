import { blockDefinitionsPlaceholder } from "@builder/blocks/definitions";
import { siteModelPlaceholder } from "@builder/site-model";

/**
 * Placeholder from the workspace scaffold (M0-T01). It proves the package can be
 * imported by name; M3 replaces it with the AI runtime.
 */
export const harnessPlaceholder = {
  name: "@builder/harness",
  uses: [siteModelPlaceholder.name, blockDefinitionsPlaceholder.name],
} as const;
