// @builder/blocks/components: the blocks' React components and their CSS, the
// renderers and the primitives. The preview, the checks and the exports import it.

import { createElement, type ReactElement } from "react";

import { headerBlock } from "./blocks/header";
import { heroBlock } from "./blocks/hero";
import { createCatalogue } from "./contract/renderable";
import { blockDefinitionsPlaceholder, blockRegistry } from "./definitions";
import { siteStylesheet } from "./render/stylesheet";

/**
 * Placeholder from the workspace scaffold (M0-T01). It proves the React entry
 * point renders inside the app; the app's home page still shows it.
 */
export function BlockComponentsPlaceholder(): ReactElement {
  return createElement(
    "span",
    { "data-package": "@builder/blocks/components" },
    `@builder/blocks/components (uses ${blockDefinitionsPlaceholder.name})`,
  );
}

// ---------------------------------------------------------------------------
// The blocks' components. Each block adds one line here, beside its line in
// definitions.ts.
// ---------------------------------------------------------------------------
export const blockComponents = Object.freeze([headerBlock, heroBlock]);

/**
 * The registry and the components the renderer draws a site with. Made when this
 * file loads; it throws if a registered block has no component.
 */
export const siteCatalogue = createCatalogue({ registry: blockRegistry, blocks: blockComponents });

/** The CSS for every block (the preview); an export passes only the blocks its site uses. */
export const fullSiteStylesheet = (): string => siteStylesheet(siteCatalogue.blocks);

export { headerBlock, HeaderBlock, headerFixtures, headerStyles } from "./blocks/header";
export { heroBlock, HeroBlock, heroFixtures, heroStyles } from "./blocks/hero";

// The contract's React half.
export { createCatalogue, defineBlockComponent } from "./contract/renderable";
export type {
  AnyBlockFixtures,
  BlockCatalogue,
  BlockComponent,
  BlockComponentProps,
  HeadingLevel,
  RenderableBlock,
  RenderInput,
} from "./contract/renderable";

// The renderers.
export { SiteRenderer } from "./render/SiteRenderer";
export type { SiteRendererProps } from "./render/SiteRenderer";
export { leadSectionIndex, PageRenderer } from "./render/PageRenderer";
export type { PageRendererProps } from "./render/PageRenderer";
export { PageTitleHeading, SectionRenderer } from "./render/SectionRenderer";
export type { SectionRendererProps } from "./render/SectionRenderer";

// The primitives every block uses.
export { SiteImage } from "./primitives/SiteImage";
export type { SiteImageProps } from "./primitives/SiteImage";
export { SiteLink } from "./primitives/SiteLink";
export type { SiteLinkProps } from "./primitives/SiteLink";
export { SiteRichText } from "./primitives/SiteRichText";
export type { SiteRichTextProps } from "./primitives/SiteRichText";
