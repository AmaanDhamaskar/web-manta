// The shared test helper every block's test file calls once:
//
//   checkBlock(headerBlock);
//
// It registers, for the block and every one of its layouts, every check the
// block contract asks for, in jsdom. The browser scan at five widths is
// apps/builder/e2e/blocks.spec.ts (M2-T07).

import { validateSection, type BlockRegistry } from "@builder/site-model";
import { describe, expect, it } from "vitest";

import type { RenderableBlock } from "../contract/renderable";
import { blockRegistry } from "../definitions";
import { scanAccessibility } from "./accessibility";
import { findStyleProblems } from "./css-check";
import { renderSample, sampleMarkup, sampleSectionId } from "./render";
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
 * either.
 */
async function expectRendersAccessibly(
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
 * - its stylesheet uses only `--site-*` variables for colour, font, space and
 *   corners, names only variables that exist, and styles only its own classes;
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
 *   the guard refuses (`longest-guard.ts`), or one that throws, fails it.
 *   The browser scan (apps/builder/e2e/blocks.spec.ts) lays the same samples out.
 */
export function checkBlock(
  block: RenderableBlock,
  options: { registry?: BlockRegistry } = {},
): void {
  const registry = options.registry ?? blockRegistry;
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

    it("uses only --site-* variables for colour, font, space and corners, and only its own classes", () => {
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
