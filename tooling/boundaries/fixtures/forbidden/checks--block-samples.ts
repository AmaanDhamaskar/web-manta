// lint-as: packages/checks/src/rules/contrast.ts
// expect: boundaries/workspace-imports:testsOnly
const samples = await import("@builder/blocks/samples");

export const brands = samples.sampleBrands;
