import { blockDefinitionsPlaceholder } from "@builder/blocks/definitions";
import { siteModelPlaceholder } from "@builder/site-model";

/**
 * Placeholder from the workspace scaffold (M0-T01). It proves the package can be
 * imported by name; M6 replaces it with the quality checks.
 */
export const checksPlaceholder = {
  name: "@builder/checks",
  uses: [siteModelPlaceholder.name, blockDefinitionsPlaceholder.name],
} as const;
