// The check `checkBlock` runs on each layout's longest-words samples, with a
// message that tells a block's author what to add when the generated sample
// cannot be made valid from a field's kind and limits alone. The messages are
// for a developer writing a block.

import {
  describeFieldAt,
  validateSection,
  type BlockRegistry,
  type PathSegment,
  type PropsSchema,
} from "@builder/site-model";

import type { LongestWordsKind } from "../contract/types";
import { valueAtPath } from "./longest-guard";
import {
  longestWordsKinds,
  longestWordsSample,
  numberSearch,
  numberSearchLimit,
  unfinishedNumbers,
  type LongestWordsVariant,
} from "./longest-words";
import { longestSampleDetail, type SampledBlock } from "./samples";
import { missingFromSample } from "./schema-checks";

/** What the guard allows, said once after the list of what a refused hook did. */
export const hookRule =
  "The hook may only make the generated sample valid. It may change a value that fails its own schema or a rule that names it with `path`, and the fields under a failing rule on a group, a list or the whole content, with no text shorter and no list with fewer items than generated; an on/off, a number or a choice there keeps its generated value unless the rule names it. Everything else must come back exactly as generated: return `generated` itself for a kind that already passes. The generated sample is used instead.";

/** Said after a refusal for a text made shorter, compared with a value at its field's `.max()`. */
export const lowerMaxTip =
  "Where the value a shorter text was compared with is as long as its field's `.max()` and no valid value is that long, lower the `.max()` to the length of the longest valid value.";

/** Said in words advice for a rule on a group, a list or the content. */
const settingsKept =
  "an on/off, a number or a choice there keeps its generated value unless the rule names it with `path`";

/** What a hook must give a group it adds above the field, and how the author finds out what is missing. */
const addedGroup =
  "every other required field in it, and in any group inside it that the hook adds, equal to what the sample with every optional field present has (a text as long, an on/off, a number or a choice the same value, a list with as many items); the guard's refusal names any field that is missing or differs";

/** What a hook must give a group, a list, a link or a picture it adds at the path itself. */
const addedValue =
  "as the sample with every optional field present has it (a text as long, an on/off, a number or a choice the same value, a list with as many items, a group with every required field, a picture with every part it has there, a link to a web address), at every depth; the guard's refusal names any field that is missing or differs";

/** A key as it is written in code: bare when it can be, quoted otherwise. */
const isIdentifier = (key: string): boolean => /^[A-Za-z_$][\w$]*$/u.test(key);
const keyCode = (key: string): string => (isIdentifier(key) ? key : JSON.stringify(key));
const memberCode = (object: string, key: string): string =>
  isIdentifier(key) ? `${object}.${key}` : `${object}[${JSON.stringify(key)}]`;

/** `{ ...generated, box: { ...generated.box, code: <value> } }` for the path `box.code`. */
function spreadCode(path: readonly string[], value: string): string {
  let inner = value;
  for (let index = path.length - 1; index >= 0; index -= 1) {
    const parent = path.slice(0, index).reduce(memberCode, "generated");
    inner = `{ ...${parent}, ${keyCode(path[index] ?? "")}: ${inner} }`;
  }
  return inner;
}

/** How one longest-words kind's generated sample stands at one path. */
interface KindAtPath {
  readonly kind: string;
  /** It passes there; the value is there and fails; or it is left out and a rule fails for want of it. */
  readonly state: "passes" | "fails" | "missing";
  /** What the hook must match: the generated value, or, where it is left out, the value in the sample with every optional field present. */
  readonly target: unknown;
  /** The outermost group above the path that this kind's sample leaves out, if any. */
  readonly absentGroup?: readonly PathSegment[];
}

const samePathText = (a: readonly PropertyKey[], b: readonly PropertyKey[]): boolean =>
  a.length === b.length && a.every((step, index) => String(step) === String(b[index]));

/**
 * For one path of a layout, how each of the four longest-words kinds' generated
 * samples stands there: the record every "add a hook" advice is built from, so
 * the advice is the same whichever kind's message carries it.
 */
function recordAt(
  block: SampledBlock,
  layoutId: string,
  schema: PropsSchema,
  path: readonly PathSegment[],
  registry: BlockRegistry,
): KindAtPath[] {
  return longestWordsKinds.map((kind) => {
    const generated = longestWordsSample(schema, kind.characters, {
      optionalFields: kind.optionalFields,
    });
    const result = validateSection(
      { id: "sec_sample", block: block.definition.type, layout: layoutId, props: generated },
      registry,
      { placement: block.definition.placement },
    );
    const fails =
      !result.ok &&
      result.error.problems.some((problem) =>
        samePathText(problem.path[0] === "props" ? problem.path.slice(1) : problem.path, path),
      );
    const value = valueAtPath(generated, path);
    const absentAt = path.findIndex(
      (_, index) =>
        index < path.length - 1 && valueAtPath(generated, path.slice(0, index + 1)) === undefined,
    );
    const absentGroup = absentAt >= 0 ? path.slice(0, absentAt + 1) : undefined;
    const reference = longestWordsSample(schema, kind.characters, { optionalFields: true });
    return {
      kind: kind.id,
      state: !fails ? "passes" : value === undefined ? "missing" : "fails",
      target: value === undefined ? valueAtPath(reference, path) : value,
      ...(absentGroup ? { absentGroup } : {}),
    };
  });
}

/** `"a"`, `"a" and "b"`, `"a", "b" and "c"`. */
function listText(values: readonly string[]): string {
  const names = values.map((value) => JSON.stringify(value));
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

/** `"wide"`, `"wide" and "mixed"`, `"wide", "japanese" and "mixed"`. */
const kindsText = (entries: readonly KindAtPath[]): string =>
  listText(entries.map((entry) => entry.kind));

/** The verb after "which" for these kinds: "leaves" for one, "leave" for more. */
const leave = (entries: readonly KindAtPath[]): string => (entries.length > 1 ? "leave" : "leaves");

/** The length the hook's value must have in these kinds: one number, or one per kind. */
function lengthText(entries: readonly KindAtPath[]): string {
  const lengths = entries.map((entry) =>
    typeof entry.target === "string" ? entry.target.length : 0,
  );
  return new Set(lengths).size === 1
    ? `${lengths[0] ?? 0} long`
    : entries.map((entry, index) => `${lengths[index] ?? 0} long in "${entry.kind}"`).join(", ");
}

/**
 * What to add to a block's fixtures for a field the generated samples fill
 * invalidly, built from how all four kinds stand at its path (`recordAt`), so it
 * is the same in every kind's message. Code only where the layout has no hook
 * yet and one unconditional hook is right in all four kinds: the path holds
 * property names only, nothing above the field is left out, the field fails or
 * is missing in every kind, and every kind needs a text of the same length.
 * Words otherwise; for a layout that has a hook, words that say what the hook
 * must do.
 */
function addHookAdvice(
  layoutId: string,
  schema: PropsSchema,
  path: readonly PathSegment[],
  record: readonly KindAtPath[],
  hooked: boolean,
): string {
  const hook = `\`${memberCode("longest", layoutId)}\``;
  const name = path.length === 0 ? "the content" : `"${path.join(".")}"`;
  const failing = record.filter((entry) => entry.state === "fails");
  const missing = record.filter((entry) => entry.state === "missing");
  const passing = record.filter((entry) => entry.state === "passes");
  const passingWords =
    passing.length === 0
      ? ""
      : `; leave ${name} as generated in ${kindsText(passing)}, where it passes${passing
          .filter((entry) => entry.absentGroup)
          .map((entry) => ` ("${entry.kind}" leaves "${entry.absentGroup?.join(".") ?? ""}" out)`)
          .join("")}`;
  const tellApart =
    [failing, missing, passing].filter((group) => group.length > 0).length > 1
      ? " The hook's second argument says which kind it is given: `kind.id` (`LongestWordsKind`)."
      : "";
  // How the words begin: a hook to add, or the layout's own hook to fix.
  const doThis = hooked
    ? `Fix ${hook} in the block's fixtures.ts so that it does this: `
    : `in its fixtures.ts, add a ${hook} hook that: `;
  const plain = missing.filter((entry) => entry.absentGroup === undefined);
  const inAbsentGroup = (entry: KindAtPath, value: string): string => {
    const group = `"${entry.absentGroup?.join(".") ?? ""}"`;
    return `in "${entry.kind}", which leaves ${group} out, add ${group} with ${name}${value} and ${addedGroup}`;
  };
  const needing = [...failing, ...missing];
  const field = describeFieldAt(schema, path);
  if (path.length === 0 || needing.some((entry) => typeof entry.target === "object")) {
    const changes = hooked
      ? `Fix ${hook} in the block's fixtures.ts so that it changes`
      : `in its fixtures.ts, add a ${hook} hook that changes`;
    const added = [
      ...(plain.length > 0
        ? [`in ${kindsText(plain)}, which ${leave(plain)} ${name} out, add it ${addedValue}`]
        : []),
      ...missing
        .filter((entry) => entry.absentGroup !== undefined)
        .map((entry) => inAbsentGroup(entry, "")),
    ];
    return `${changes} the fields under ${path.length === 0 ? "the rule" : name} until it passes in ${kindsText(needing)}: no text shorter and no list with fewer items than generated, ${settingsKept}, and a field it adds is held to the sample with every optional field present${added.map((part) => `; ${part}`).join("")}${passingWords}.${tellApart}`;
  }
  if (
    needing.some((entry) => typeof entry.target !== "string") ||
    (field !== undefined && ["toggle", "number", "choice"].includes(field.kind))
  ) {
    // One value (an on/off, a number or a choice): whatever refused it, the hook
    // may change it, since its own schema or a rule naming it with `path` fails.
    const search = field && numberSearch(field);
    const searched = search && search.low <= search.high ? search : undefined;
    if (!searched) {
      const parts = [
        ...(failing.length > 0
          ? [
              `set ${name}, one value, to a valid value in ${kindsText(failing)} (it fails its own schema or a rule that names it with \`path\`, so the hook may change it)`,
            ]
          : []),
        ...(plain.length > 0
          ? [
              `add ${name}, one value, with any valid value, in ${kindsText(plain)}, which ${leave(plain)} it out`,
            ]
          : []),
        ...missing
          .filter((entry) => entry.absentGroup !== undefined)
          .map((entry) => inAbsentGroup(entry, " set to a valid value")),
      ];
      return `${doThis}${parts.join("; ")}${passingWords}.${tellApart}`;
    }
    // A number with whole values to search: what the generator's search does and
    // what is left to the author, without saying which case the author is in.
    const inGroup = missing.filter((entry) => entry.absentGroup !== undefined);
    const stands = [
      ...(failing.length > 0 ? [`fails, as generated, in ${kindsText(failing)}`] : []),
      ...(plain.length > 0
        ? [`is left out, as generated, in ${kindsText(plain)}, where a rule fails without it`]
        : []),
      ...inGroup.map(
        (entry) =>
          `is left out, as generated, in "${entry.kind}", which leaves "${entry.absentGroup?.join(".") ?? ""}" out, where a rule fails without it`,
      ),
    ].join(", and ");
    const groups = [...new Set(inGroup.map((entry) => entry.absentGroup?.join(".") ?? ""))].map(
      (group) => `"${group}"`,
    );
    // The kinds whose search stopped at its limit before it was done with this
    // number, and so left it as generated (`numberSearchLimit`).
    const unfinished = needing.filter((entry) => {
      const kind = longestWordsKinds.find((candidate) => candidate.id === entry.kind);
      return (
        kind !== undefined &&
        unfinishedNumbers(schema, kind.characters, {
          optionalFields: kind.optionalFields,
        }).some((other) => samePathText(other, path))
      );
    });
    const stops =
      unfinished.length === 0
        ? ""
        : `, but it stops once it has tried ${numberSearchLimit.toLocaleString("en-US")} values in one sample, over all its numbers, and leaves every number it has not finished as generated, as it left ${name} in ${kindsText(unfinished)}`;
    // The hook named as the other words name it: one to add, or the layout's own.
    const mayHook = hooked
      ? `${hook}, in the block's fixtures.ts,`
      : `A ${hook} hook, added in its fixtures.ts,`;
    // `passingWords` as a sentence of its own: "; leave …" becomes " Leave ….".
    const leaveAsGenerated = passingWords === "" ? "" : ` L${passingWords.slice("; l".length)}.`;
    const adding =
      missing.length === 0
        ? ""
        : `, adding it where it is left out${groups.length > 0 ? `, and ${groups.join(" and ")} with it where ${groups.length > 1 ? "they are" : "it is"} left out` : ""}`;
    return `${name}, a number, ${stands}. If ${name} fails at first${groups.length > 0 ? ` in a sample that has ${groups.join(" and ")}` : ""}, the generator tries its whole values from ${searched.high} down to ${searched.low} in turn${plain.length > 0 ? ", putting it in where the sample leaves it out" : ""}, the other fields as they are then, and keeps the first with which it no longer fails there, or ${searched.low} if it fails with each${stops}; if it passes at first, it is not tried; either way, a number the generator tries later can make it fail. ${mayHook} may set ${name} there to any value that passes${adding}. If another field fails in those kinds too, the two may depend on each other, and the hook may need to change that one, this one, or both together. If nothing the hook may change makes the sample pass, change the rule or the field's limits.${leaveAsGenerated}${inGroup.length > 0 ? ` A group the hook adds has ${addedGroup}.` : ""}${tellApart}`;
  }
  const atMax = needing.every(
    (entry) => typeof entry.target === "string" && entry.target.length === field?.maxLength,
  );
  const max = atMax
    ? ` That length is the field's \`.max()\`: if no valid value is that long, lower the \`.max()\` to the length of the longest valid value.`
    : "";
  const keys = path.every((step): step is string => typeof step === "string") ? path : undefined;
  if (
    !hooked &&
    keys !== undefined &&
    passing.length === 0 &&
    needing.every((entry) => entry.absentGroup === undefined) &&
    new Set(needing.map((entry) => lengthText([entry]))).size === 1
  ) {
    const first = needing[0]?.target;
    const placeholder = `<a valid value ${typeof first === "string" ? first.length : 0} long>`;
    const asLong =
      missing.length === 0
        ? "as long as generated"
        : failing.length === 0
          ? `as long as the sample with every optional field present has it (${kindsText(missing)} ${leave(missing)} it out)`
          : `as long as generated in ${kindsText(failing)}, and as the sample with every optional field present has it in ${kindsText(missing)}, which ${leave(missing)} it out`;
    return `in its fixtures.ts, add \`longest: { ${keyCode(layoutId)}: (generated) => (${spreadCode(keys, placeholder)}) }\`, the same in all four kinds. The value must be ${lengthText(needing)}, ${asLong}.${max}`;
  }
  const parts: string[] = [];
  if (failing.length > 0) {
    parts.push(
      `set ${name} to a valid value ${lengthText(failing)}, as long as generated, in ${kindsText(failing)}`,
    );
  }
  if (plain.length > 0) {
    parts.push(
      `add ${name} as a valid value ${lengthText(plain)}, as long as the sample with every optional field present has it, in ${kindsText(plain)}, which ${leave(plain)} it out`,
    );
  }
  for (const entry of missing.filter((candidate) => candidate.absentGroup !== undefined)) {
    parts.push(inAbsentGroup(entry, ` set to a valid value ${lengthText([entry])}`));
  }
  return `${doThis}${parts.join("; ")}${passingWords}.${tellApart}${max}`;
}

/**
 * For a choice whose value in `sample` is not one of its options, a sentence
 * naming them (the site model's own message is written for an owner, who picks
 * from a list); "" otherwise.
 */
function notAnOption(schema: PropsSchema, path: readonly PathSegment[], sample: unknown): string {
  const field = describeFieldAt(schema, path);
  const value = valueAtPath(sample, path);
  const options = field?.kind === "choice" ? (field.options ?? []) : [];
  if (options.length === 0 || value === undefined) return "";
  if (options.some((option) => option.value === value)) return "";
  return ` ${JSON.stringify(value)} is not one of the options of "${path.join(".")}": ${listText(options.map((option) => option.value))}.`;
}

/**
 * What is wrong with one longest-words sample of a layout: the block's `longest`
 * hook may change only what the generated sample got wrong (`hookProblems`), and
 * may not throw; the sample must pass `validateSection` and, when its optional
 * fields are present, be full. Empty when it is right. A field the sample cannot
 * fill validly is named by its full path, with what to add to the block's
 * fixtures.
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
  const where = `Block "${definition.type}", layout "${layoutId}", longest-words sample "${kind.id}"`;
  const hook = `the block's \`${memberCode("longest", layoutId)}\``;
  if (detail.thrown !== undefined) {
    // Thrown for "wide-bare" alone: the kind that leaves optional fields out.
    const bareOnly =
      !kind.optionalFields &&
      longestWordsKinds.every(
        (other) =>
          !other.optionalFields || longestSampleDetail(block, layoutId, other).thrown === undefined,
      );
    const why = bareOnly
      ? 'It threw for "wide-bare" alone, the kind that leaves optional fields out: check that an optional field is there before reading inside it.'
      : "It is called for each of the four kinds.";
    return [
      `${where}: ${hook} threw instead of returning a sample (${detail.thrown}). ${why} The generated sample is used instead.`,
    ];
  }
  // The hook's own output is what its author wrote, refused or not.
  const sample = "adjusted" in detail ? detail.adjusted : detail.sample;
  const problems: string[] = [];
  if (detail.refused.length > 0) {
    // A text refused as shorter at its field's own `.max()` (not a link's address,
    // whose generated value is far below its limit).
    const shorter = detail.refused.some(
      (refused) => refused.includes(" shorter than ") && refused.endsWith("the field's `.max()`"),
    );
    problems.push(
      `${where}: ${hook} ${detail.refused.join("; ")}. ${hookRule}${shorter ? ` ${lowerMaxTip}` : ""}`,
    );
  }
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
    const hooked = block.fixtures.longest?.[layoutId] !== undefined;
    for (const problem of result.error.problems) {
      const path = problem.path[0] === "props" ? problem.path.slice(1) : problem.path;
      const subject = path.length > 0 ? `field "${path.join(".")}"` : "the content";
      const options = notAnOption(layout.schema, path, sample);
      const record = recordAt(block, layoutId, layout.schema, path, registry);
      if (!hooked) {
        problems.push(
          `${where}: ${subject} does not pass its schema: ${problem.message}${options} The sample is made from each field's kind and limits only, so a pattern or a rule needs the block's help: ${addHookAdvice(layoutId, layout.schema, path, record, false)}`,
        );
      } else {
        // Where the generated samples fail too, the hook has still to do what a
        // layout without one is told to; where they pass, the hook broke the field.
        const fix = record.some((entry) => entry.state !== "passes")
          ? addHookAdvice(layoutId, layout.schema, path, record, true)
          : `Fix \`${memberCode("longest", layoutId)}\` in the block's fixtures.ts: it is called for each of the four kinds.`;
        problems.push(
          `${where}: ${subject} does not pass its schema after the block's own adjustment: ${problem.message}${options} ${fix}`,
        );
      }
    }
  }
  return problems;
}
