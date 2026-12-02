// @builder/blocks/samples: what the block gallery (/dev/blocks) shows and the
// browser scan checks (M2-T07): every block's samples, longest words included,
// the sample brands, pictures and context. For tests, the browser tests and the
// gallery's pages, never for product code: the boundary table in
// eslint.config.mjs refuses it in the other files of harness, checks, exporter
// and the app (docs/architecture.md, Dependency rules).
// No React, as the definitions entry: entry-points.test.ts checks both.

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
