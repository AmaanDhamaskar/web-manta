// The history's property test, part 1 of 4 (the parts run side by side).
// From a fixture (whole, or with problems as a damaged file might hold them), {stepsPerRun} random transactions over every operation type, by
// the owner and by the AI, with undo, redo, versions and stopped builds mixed in,
// then everything undone back to the start, strictly; what each run checks is in
// property-support.ts. 1,000 runs across the parts in `npm run test`; the gate
// raises it from the command line:
//   HISTORY_RUNS=5000 npm run test -- --project site-model src/history/property
// HISTORY_SEED=<seed> replays a failure fast-check reported.

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { testRegistry } from "../fixtures";
import {
  defaultCadence,
  kindCount,
  newTally,
  partRuns,
  partSeed,
  runSteps,
  startCount,
  startSite,
  stepsPerRun,
  tallyProblems,
  type StepChoice,
} from "./property-support";

const runs = partRuns(1);
const seed = partSeed();

const opChoice = fc.record({
  kind: fc.nat({ max: kindCount - 1 }),
  a: fc.nat(),
  b: fc.nat(),
  c: fc.nat(),
});
const stepChoice: fc.Arbitrary<StepChoice> = fc.record({
  ops: fc.array(opChoice, { minLength: 1, maxLength: 3 }),
  ai: fc.nat({ max: 9 }).map((n) => n < 4),
  then: fc.nat({ max: 19 }),
});
const run = fc.record({
  start: fc.nat({ max: startCount - 1 }),
  steps: fc.array(stepChoice, { minLength: stepsPerRun, maxLength: stepsPerRun }),
});

describe("the history over random transactions, part 1", () => {
  it(`undoes ${stepsPerRun} random transactions back to the start, in ${runs} runs`, () => {
    const tally = newTally();
    fc.assert(
      fc.property(run, ({ start: which, steps }) => {
        const start = startSite(which);
        runSteps(start, steps, testRegistry, defaultCadence, tally);
      }),
      {
        numRuns: runs,
        endOnFailure: true,
        ...(seed === undefined ? {} : { seed: seed + 0 }),
      },
    );
    expect(tallyProblems(tally, runs)).toEqual([]);
  }, 3_600_000);
});
