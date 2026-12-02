import { siteCatalogue } from "@builder/blocks/components";
import { blockSamples, sampleBrands, type BlockSample } from "@builder/blocks/samples";

import { accessibilityWidths, scanSample, scanWidths, type Mode } from "./block-scan";
import { expect, test } from "./test";

// The browser scan of every block (M2-T07). For every registered block, layout
// and sample (starting content, full sample, examples, longest words), read from
// the catalogue so a block added later is scanned without editing this file, it
// lays the sample out alone at 320, 390, 768, 900 and 1440 wide, with any
// disclosure closed and open, and checks: that the sample drew its block (with
// something in it to see, when its content has words), no sideways scrolling
// (a block's own sideways scroller is measured as one box), nothing clipped, no
// overlapping or covered control, the accessibility tree's names against the
// fields' words, the menu button's chevron, and the accessibility scan (at 320
// and 1440 every run, at every width with BLOCK_SCAN=full). A state with a
// problem is photographed and attached to the test.
//
// Every run: each sample in builder and export markup on the test brand; the
// longest-words samples also on the largest brand; and a brand sweep, each
// sample on every brand of the gallery at 390 wide in export markup. A sample
// only builder markup draws (every picture still to add, its note at the limit:
// "longest-picture-to-add"; every picture's file failing, its description at the
// limit: "longest-file-fails") is scanned in builder markup alone, with no sweep.
// With BLOCK_SCAN=full, every sample in its markups on every brand at every
// width (docs/decisions.md, M2-T07, has the times). Tests per block, every run:
// 2 × (6 × layouts + examples) + 2 × 4 × layouts + (6 × layouts + examples)
// + 4 × layouts with a picture.

const full = process.env.BLOCK_SCAN === "full";
const modes: readonly Mode[] = ["export", "builder"];

/** The brands a sample is scanned on. */
function brandsFor(sample: BlockSample): string[] {
  if (full) return sampleBrands.map((entry) => entry.id);
  return sample.kind === "longest" ? ["standard", "largest"] : ["standard"];
}

/** The width of the brand sweep: a phone's, where most visitors are and where a brand's larger text and spacing have least room. */
const sweepWidth = 390;

for (const block of siteCatalogue.blocks) {
  const type = block.definition.type;
  test.describe(`the "${type}" block in a browser`, () => {
    for (const sample of blockSamples(block)) {
      for (const brand of brandsFor(sample)) {
        for (const mode of sample.markup ? [sample.markup] : modes) {
          test(`${sample.layout}, ${sample.name}, ${brand} brand, ${mode} markup`, async ({
            page,
          }, testInfo) => {
            const problems = await scanSample(
              page,
              testInfo,
              { block: type, layout: sample.layout, sample: sample.id, brand, mode },
              sample.props,
            );
            expect(
              problems,
              `at ${scanWidths.join(", ")} wide, the accessibility scan at ${accessibilityWidths.join(" and ")}`,
            ).toEqual([]);
          });
        }
      }
      if (!full && sample.markup !== "builder") {
        test(`${sample.layout}, ${sample.name}, every brand at ${sweepWidth} wide, export markup`, async ({
          page,
        }, testInfo) => {
          const problems: string[] = [];
          for (const { id: brand } of sampleBrands) {
            const found = await scanSample(
              page,
              testInfo,
              { block: type, layout: sample.layout, sample: sample.id, brand, mode: "export" },
              sample.props,
              { widths: [sweepWidth], accessibilityAt: [sweepWidth] },
            );
            problems.push(...found.map((problem) => `${brand} brand, ${problem}`));
          }
          expect(problems).toEqual([]);
        });
      }
    }
  });
}
