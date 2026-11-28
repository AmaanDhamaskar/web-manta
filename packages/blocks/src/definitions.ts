import { siteModelPlaceholder } from "@builder/site-model";

/**
 * Placeholder from the workspace scaffold (M0-T01). This entry point must never
 * import React: server code that only needs the block catalogue imports it.
 */
export const blockDefinitionsPlaceholder = {
  name: "@builder/blocks/definitions",
  uses: [siteModelPlaceholder.name],
} as const;
