// @builder/blocks/definitions: everything about the blocks that needs no React.
// The block catalogue (each block's definition and the registry made from them),
// the fonts, the brand as CSS variables, and the contract's React-free half.
// Server code that only needs the catalogue (the harness, the API) imports this.
// It must never import React: entry-points.test.ts checks.

import { siteModelPlaceholder } from "@builder/site-model";

import { headerDefinition } from "./blocks/header/definition";
import { heroDefinition } from "./blocks/hero/definition";
import { createBlockRegistry } from "./registry";

/**
 * Placeholder from the workspace scaffold (M0-T01), still read by the harness,
 * the checks, the exporter and the app's home page until they use the catalogue.
 */
export const blockDefinitionsPlaceholder = {
  name: "@builder/blocks/definitions",
  uses: [siteModelPlaceholder.name],
} as const;

// ---------------------------------------------------------------------------
// The blocks. Each block adds one line here, in the order the owner sees them.
// ---------------------------------------------------------------------------
export const blockDefinitions = Object.freeze([headerDefinition, heroDefinition]);

/** The registry every site is checked against. Made, and checked, when this file loads. */
export const blockRegistry = createBlockRegistry(blockDefinitions);

export { headerDefinition, headerMenuMax, headerSchema } from "./blocks/header/definition";
export type { HeaderContent } from "./blocks/header/definition";
export {
  heroCentredSchema,
  heroDefinition,
  heroImageBehindSchema,
  heroSplitSchema,
} from "./blocks/hero/definition";
export type {
  HeroCentredContent,
  HeroImageBehindContent,
  HeroSplitContent,
} from "./blocks/hero/definition";

// The contract, without React.
export { createBlockRegistry } from "./registry";
export { defineBlock } from "./contract/define-block";
export { css } from "./contract/css";
export { decodeFieldPath, encodeFieldPath } from "./contract/field-path";
export type {
  BlockContent,
  BlockFixtures,
  BlockSpec,
  DefaultsByLayout,
  JsonValue,
  LayoutContent,
  LongestWordsKind,
  RenderContext,
  RenderMode,
  StructuredData,
  StructuredDataContext,
  TypedBlockDefinition,
  TypedLayout,
} from "./contract/types";

// Rendering helpers that need no React: addresses, editing attributes, the
// stylesheet, structured data, formatted text.
export { isCurrentPage, linkHref, pictureSource, sectionAnchor } from "./render/addresses";
export type { PictureSource } from "./render/addresses";
export { editable, nodeAttributes } from "./render/editing";
export { blockTypesIn, documentStylesheet, siteStylesheet } from "./render/stylesheet";
export type { StyledBlock } from "./render/stylesheet";
export { structuredDataFor, structuredDataScript } from "./render/structured-data";
export { decodeText, parseRichText, richTextLinks } from "./primitives/rich-text";
export type { Inline, RichBlock } from "./primitives/rich-text";

// What the block gallery shows and the browser scan checks (M2-T07): every
// block's samples, longest words included, the brands and the sample site.
export {
  longestText,
  longestWordsKinds,
  longestWordsLabels,
  longestWordsSample,
  longestWordsVariants,
} from "./testing/longest-words";
export type { LongestWordsVariant } from "./testing/longest-words";
export {
  blockSamples,
  findSample,
  longestSampleOf,
  sampleBrand,
  sampleAssets,
  sampleBrands,
  sampleContext,
  samplePageAddress,
  samplePictureAddress,
} from "./testing/samples";
export type { BlockSample, SampleBrand, SampledBlock, SampleKind } from "./testing/samples";

// The brand as CSS variables, and the fonts.
export {
  brandToCss,
  brandVariables,
  colorVariables,
  siteVariableNames,
} from "./brand/brand-to-css";
export type { SiteVariableName } from "./brand/brand-to-css";
export {
  allFontFiles,
  fontById,
  fontChoices,
  fontFaceCss,
  fontFiles,
  fontPairings,
  fontStack,
  siteFonts,
  subsetRanges,
} from "./brand/fonts";
export type {
  FontFile,
  FontPairing,
  FontStyle,
  FontSubset,
  ShippedFont,
  SiteFont,
  SystemFont,
} from "./brand/fonts";
