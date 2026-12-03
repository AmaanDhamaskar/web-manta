// The shared test helper every block's test file calls once:
//
//   checkBlock(headerBlock);
//
// It registers, for the block and every one of its layouts, every check the
// block contract asks for, in jsdom. The browser scan at five widths is
// apps/builder/e2e/blocks.spec.ts (M2-T07).

import { validateSection, type BlockRegistry } from "@builder/site-model";
import { describe as vitestDescribe, expect, it as vitestIt } from "vitest";

import type { HeadingLevel, RenderableBlock } from "../contract/renderable";
import { blockRegistry } from "../definitions";
import { scanAccessibility } from "./accessibility";
import { findStyleProblems } from "./css-check";
import { renderSample, sampleMarkup, sampleSectionId, type SampleOptions } from "./render";
import { longestSampleProblems } from "./longest-check";
import { longestWordsKinds } from "./longest-words";
import { longestSampleOf } from "./samples";
import { fieldsWithoutText, missingFromSample } from "./schema-checks";

/** A sample as a section of the block, for `validateSection`. */
const asSection = (block: RenderableBlock, layout: string, props: unknown) => ({
  id: sampleSectionId,
  block: block.definition.type,
  layout,
  props,
});

/** The markups `checkBlock` scans every sample in: the builder's and the export's. */
export const scannedModes = ["builder", "export"] as const;

/** What rendering one sample in one mode found. */
export interface SampleScan {
  /** The section was replaced by a placeholder (its content does not fit). */
  readonly placeholder: boolean;
  /** The block's own section is in the markup. */
  readonly present: boolean;
  readonly problems: Awaited<ReturnType<typeof scanAccessibility>>;
}

/**
 * Renders a sample for the builder or for an export and scans the markup: what
 * `checkBlock` asks of every sample, in both modes, since the export's markup is
 * what visitors get.
 */
export async function scanSample(options: {
  block: RenderableBlock;
  layout: string;
  props: unknown;
  mode: "builder" | "export";
  registry?: BlockRegistry;
}): Promise<SampleScan> {
  const { block, mode } = options;
  const { container, unmount } = renderSample(options);
  try {
    const section =
      mode === "builder"
        ? container.querySelector(`[data-node-id="${sampleSectionId}"]`)
        : container.querySelector(`.sb-section--${block.definition.type}`);
    return {
      placeholder: container.querySelector(".sb-placeholder") !== null,
      present: section !== null,
      problems: await scanAccessibility(container),
    };
  } finally {
    unmount();
  }
}

/**
 * Renders a sample, for the builder and for an export, and expects the block
 * itself (not a placeholder, and not nothing) with no accessibility problems in
 * either. `checkBlock` calls it for every sample it renders.
 */
export async function expectRendersAccessibly(
  block: RenderableBlock,
  layout: string,
  props: unknown,
  registry: BlockRegistry,
) {
  for (const mode of scannedModes) {
    const scan = await scanSample({ block, layout, props, mode, registry });
    expect(
      scan.placeholder,
      "The section was shown as a placeholder: its content does not fit the layout's schema",
    ).toBe(false);
    expect(scan.present, `the section in ${mode} mode`).toBe(true);
    expect(scan.problems, `${mode} mode`).toEqual([]);
  }
}

/** The levels of a sample's headings (1 for an `h1`, … 6 for an `h6`), in the order of the markup. */
export function sampleHeadingLevels(options: SampleOptions): number[] {
  const { container, unmount } = renderSample(options);
  try {
    return [...container.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((heading) =>
      Number(heading.tagName.slice(1)),
    );
  } finally {
    unmount();
  }
}

/**
 * What is wrong with a section's headings at the level the renderer gave it, as
 * sentences; empty when nothing is. At level 1 (the page's lead section) it has
 * exactly one `h1`; at level 2 it has none; at either, no heading is more than one
 * level below the one before it, the first counting from the level above the
 * section's own (the page's `h1`, for a section at level 2).
 */
export function headingProblems(levels: readonly number[], given: HeadingLevel): string[] {
  const problems: string[] = [];
  const ones = levels.filter((level) => level === 1).length;
  if (given === 1 && ones !== 1) {
    problems.push(
      `given heading level 1, it has ${ones} h1 headings: write exactly one, the block's own heading as an h1, or PageTitleHeading({ context }) if it has none (contract/renderable.tsx, HeadingLevel)`,
    );
  }
  if (given === 2 && ones > 0) {
    problems.push(
      `given heading level 2, it has ${ones} h1 headings: only the page's lead section, given level 1, writes one; write the block's heading at headingLevel`,
    );
  }
  let previous = given - 1;
  for (const level of levels) {
    if (level > previous + 1) {
      problems.push(
        `an h${level} follows ${previous === 0 ? "the top of the page" : `an h${previous}`}: a heading is at most one level below the one before it (contract/renderable.tsx, HeadingLevel)`,
      );
    }
    previous = level;
  }
  return problems;
}

/**
 * What is wrong with the headings of every sample of a layout, at the level the
 * renderer gives, in the builder's markup and an export's: the starting content,
 * the full sample, the layout's examples and its longest-words samples, each at
 * level 1 and at level 2 for a block placed on a page, and at level 2 only for
 * one placed in the shared header or footer, which the renderer never gives 1.
 * Each sentence names the sample, the level and the markup. `checkBlock` expects
 * none, for every layout.
 */
export function headingProblemsInEverySample(
  block: RenderableBlock,
  layout: string,
  registry: BlockRegistry,
): string[] {
  const { definition, fixtures } = block;
  const samples: [string, unknown][] = [
    ["the starting content", definition.defaults(layout)],
    ["the full sample", fixtures.full[layout]],
    ...fixtures.examples
      .filter((example) => example.layout === layout)
      .map((example): [string, unknown] => [`example "${example.name}"`, example.props]),
    ...longestWordsKinds.map((kind): [string, unknown] => [
      `the longest-words sample (${kind.id})`,
      longestSampleOf(block, layout, kind),
    ]),
  ];
  const levels: HeadingLevel[] = definition.placement === "page" ? [1, 2] : [2];
  return samples.flatMap(([name, props]) =>
    levels.flatMap((headingLevel) =>
      scannedModes.flatMap((mode) =>
        headingProblems(
          sampleHeadingLevels({ block, layout, props, mode, registry, headingLevel }),
          headingLevel,
        ).map(
          (problem) => `${name}, at heading level ${headingLevel}, in ${mode} mode: ${problem}`,
        ),
      ),
    ),
  );
}

/**
 * How `checkBlock` registers a group of checks and one check. It uses Vitest's
 * `describe` and `it` unless given others: `testing.test.tsx` gives its own, to
 * collect the bodies `checkBlock` registers and run each on toy blocks.
 */
export interface CheckRegistrar {
  readonly describe: (name: string, body: () => void) => void;
  readonly it: (name: string, body: () => void | Promise<void>) => void;
}

/** Vitest's own `describe` and `it`: what `checkBlock` registers with unless given another registrar. */
export const vitestRegistrar: CheckRegistrar = { describe: vitestDescribe, it: vitestIt };

/** Expects a sample to pass `validateSection` against the registry, in the block's placement. */
function expectValid(
  block: RenderableBlock,
  layout: string,
  props: unknown,
  registry: BlockRegistry,
) {
  const result = validateSection(asSection(block, layout, props), registry, {
    placement: block.definition.placement,
  });
  expect(result.ok ? [] : result.error.problems.map((problem) => problem.message)).toEqual([]);
}

/**
 * Every check of the block contract, for one block:
 * - it is in the registry (the same definition object) and its definition is frozen;
 * - every field of every layout has a label and help text;
 * - its stylesheet passes `findStyleProblems` (`css-check.ts`): only `--site-*`
 *   variables for colour, font, text size, line height, space and corners, only
 *   variables that exist, none of the spellings of a fetch measured in Chromium
 *   158, and only its own classes;
 * - for every layout: the starting content renders with no accessibility problems,
 *   in the builder's markup and in an export's; the full sample has every optional
 *   field and an item in every list, passes `validateSection`, renders with no
 *   accessibility problems in both, and renders for an export with no
 *   `data-node-id` or `data-field`;
 * - every example passes `validateSection` and renders with no accessibility
 *   problems, in both markups;
 * - for every layout, each longest-words sample (`longestWordsKinds`: every field
 *   at its limit, in wide letters, in Japanese, and in Korean, Thai and emoji,
 *   with every optional field present, and in wide letters with every one left
 *   out), adjusted by the block's own `longest` in its fixtures if it has one,
 *   passes `validateSection` (and is full, when its optional fields are present)
 *   and renders with no accessibility problems; a field the generated sample
 *   cannot fill validly is named, with what to add to the fixtures, and a hook
 *   the guard refuses (`longest-guard.ts`), or one that throws, fails it;
 * - for every layout, each of those samples (starting content, full sample, the
 *   layout's examples, the longest-words samples) writes its headings at the level
 *   the renderer gives (`headingProblemsInEverySample`): at level 1, for a block
 *   placed on a page, exactly one `h1`; at level 2, no `h1`; no level skipped.
 *   The browser scan (apps/builder/e2e/blocks.spec.ts) lays the same samples out.
 *
 * A block's test passes the block alone; `options.registrar` is for the helpers'
 * own test (`CheckRegistrar`).
 */
export function checkBlock(
  block: RenderableBlock,
  options: { registry?: BlockRegistry; registrar?: CheckRegistrar } = {},
): void {
  const registry = options.registry ?? blockRegistry;
  const { describe, it } = options.registrar ?? vitestRegistrar;
  const { definition, fixtures } = block;

  describe(`the "${definition.type}" block, through the shared checks`, () => {
    it("is the registry's own definition, frozen", () => {
      expect(registry.get(definition.type)).toBe(definition);
      expect(Object.isFrozen(definition)).toBe(true);
      expect(Object.isFrozen(definition.layouts)).toBe(true);
    });

    it("has a label and help text on every field of every layout", () => {
      for (const layout of definition.layouts) {
        expect(fieldsWithoutText(layout.schema), `layout "${layout.id}"`).toEqual([]);
      }
    });

    it("uses only --site-* variables for colour, font, text size, line height, space and corners, and only its own classes", () => {
      expect(findStyleProblems(block.styles, { blockType: definition.type })).toEqual([]);
    });

    it("has a full sample for every layout, and no other", () => {
      expect(Object.keys(fixtures.full).sort()).toEqual(
        definition.layouts.map((layout) => layout.id).sort(),
      );
    });

    for (const layout of definition.layouts) {
      describe(`layout "${layout.id}"`, () => {
        it("renders its starting content with no accessibility problems, for the builder and an export", async () => {
          await expectRendersAccessibly(block, layout.id, definition.defaults(layout.id), registry);
        });

        it("has a full sample: every optional field present, every list with an item", () => {
          expect(missingFromSample(layout.schema, fixtures.full[layout.id])).toEqual([]);
        });

        it("passes validateSection with its full sample", () => {
          expectValid(block, layout.id, fixtures.full[layout.id], registry);
        });

        it("renders its full sample with no accessibility problems, for the builder and an export", async () => {
          await expectRendersAccessibly(block, layout.id, fixtures.full[layout.id], registry);
        });

        for (const kind of longestWordsKinds) {
          it(`has a longest-words sample (${kind.id}) that passes validateSection and renders with no accessibility problems`, async () => {
            expect(longestSampleProblems(block, layout.id, kind, registry)).toEqual([]);
            const sample = longestSampleOf(block, layout.id, kind);
            await expectRendersAccessibly(block, layout.id, sample, registry);
          });
        }

        it("writes its headings at the level the renderer gives, in every sample, for the builder and an export", () => {
          expect(headingProblemsInEverySample(block, layout.id, registry)).toEqual([]);
        });

        it("writes no data-node-id or data-field for an export", () => {
          const markup = sampleMarkup({
            block,
            layout: layout.id,
            props: fixtures.full[layout.id],
            mode: "export",
            registry,
          });
          expect(markup).not.toBe("");
          expect(markup).not.toContain("data-node-id");
          expect(markup).not.toContain("data-field");
        });
      });
    }

    for (const example of fixtures.examples) {
      describe(`example "${example.name}" (layout "${example.layout}")`, () => {
        it("passes validateSection", () => {
          expectValid(block, example.layout, example.props, registry);
        });

        it("renders with no accessibility problems, for the builder and an export", async () => {
          await expectRendersAccessibly(block, example.layout, example.props, registry);
        });
      });
    }
  });
}
