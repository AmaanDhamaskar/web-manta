// @builder/site-model/fixtures: test data for every package's tests. Product code
// never imports this entry point.

export {
  testBaseboardBlock,
  testBaseboardSchema,
  testBlocks,
  testFonts,
  testMastheadBlock,
  testMastheadSchema,
  testRegistry,
  testShowcaseBlock,
  testShowcaseSplitSchema,
  testShowcaseStackedSchema,
} from "./test-blocks";
export {
  bakerySite,
  makeBakeryBrief,
  makeBakerySite,
  makeMinimalSite,
  makeTestBrand,
  minimalSite,
} from "./sites";
