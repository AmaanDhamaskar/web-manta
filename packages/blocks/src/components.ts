import { createElement, type ReactElement } from "react";
import { blockDefinitionsPlaceholder } from "./definitions";

/**
 * Placeholder from the workspace scaffold (M0-T01). It proves the React entry
 * point renders inside the app; M2 replaces it with the block components.
 */
export function BlockComponentsPlaceholder(): ReactElement {
  return createElement(
    "span",
    { "data-package": "@builder/blocks/components" },
    `@builder/blocks/components (uses ${blockDefinitionsPlaceholder.name})`,
  );
}
