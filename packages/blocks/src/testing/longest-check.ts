// The check `checkBlock` runs on each layout's longest-words samples, with a
// message that tells a block's author what to add when the generated sample
// cannot be made valid from a field's kind and limits alone.

import { validateSection, type BlockRegistry } from "@builder/site-model";

import type { LongestWordsKind } from "../contract/types";
import type { LongestWordsVariant } from "./longest-words";
import { longestSampleDetail, type SampledBlock } from "./samples";
import { missingFromSample } from "./schema-checks";

/**
 * What is wrong with one longest-words sample of a layout: the block's `longest`
 * hook may change only what the generated sample got wrong (`hookProblems`), and
 * the sample must pass `validateSection` and, when its optional fields are
 * present, be full. Empty when it is right. A field the sample cannot fill
 * validly is named, with what to add to the block's fixtures.
 */
export function longestSampleProblems(
  block: SampledBlock,
  layoutId: string,
  kind: LongestWordsKind & { readonly characters: LongestWordsVariant },
  registry: BlockRegistry,
): string[] {
  const { definition } = block;
  const layout = definition.layouts.find((candidate) => candidate.id === layoutId);
  if (!layout) return [`Block "${definition.type}" has no layout "${layoutId}".`];
  const detail = longestSampleDetail(block, layoutId, kind);
  // The hook's own output is what its author wrote, refused or not.
  const sample = "adjusted" in detail ? detail.adjusted : detail.sample;
  const where = `Layout "${layoutId}", longest-words sample "${kind.id}"`;
  const problems: string[] = detail.refused.map(
    (refused) =>
      `${where}: the block's \`longest.${layoutId}\` ${refused}. The hook may only make the generated sample valid: replace a value that fails its own schema or a rule (with a valid one no shorter than generated), or, where a rule on a group or list fails, change the fields under it without shortening a text or dropping a list item, and return everything else as generated (return \`generated\` unchanged for a kind that already passes). Its output is not used.`,
  );
  if (kind.optionalFields) {
    problems.push(
      ...missingFromSample(layout.schema, sample).map((missing) => `${where}: ${missing}.`),
    );
  }
  const result = validateSection(
    { id: "sec_sample", block: definition.type, layout: layoutId, props: sample },
    registry,
    { placement: definition.placement },
  );
  if (!result.ok) {
    const adjusted = block.fixtures.longest?.[layoutId] !== undefined;
    for (const problem of result.error.problems) {
      const path = problem.path[0] === "props" ? problem.path.slice(1) : problem.path;
      const field = path.length > 0 ? path.join(".") : "the content";
      const key = path.find((step) => typeof step === "string") ?? "field";
      problems.push(
        adjusted
          ? `${where}: field "${field}" does not pass its schema after the block's own adjustment: ${problem.message} Fix \`longest.${layoutId}\` in the block's fixtures.ts.`
          : `${where}: field "${field}" does not pass its schema: ${problem.message} The sample is made from each field's kind and limits only, so a pattern or a rule needs the block's help: in its fixtures.ts, add \`longest: { ${layoutId}: (generated) => ({ ...generated, ${String(key)}: <a valid value, as long as the field allows> }) }\`.`,
      );
    }
  }
  return problems;
}
