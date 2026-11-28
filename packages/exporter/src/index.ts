import { blockDefinitionsPlaceholder } from "@builder/blocks/definitions";
import { checksPlaceholder } from "@builder/checks";
import { siteModelPlaceholder } from "@builder/site-model";

/**
 * Placeholder from the workspace scaffold (M0-T01). It proves the package can be
 * imported by name; M6 replaces it with the React and HTML exports.
 */
export const exporterPlaceholder = {
  name: "@builder/exporter",
  uses: [siteModelPlaceholder.name, blockDefinitionsPlaceholder.name, checksPlaceholder.name],
} as const;
