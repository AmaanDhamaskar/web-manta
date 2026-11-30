import { describe, expect, it } from "vitest";

import { checkInvariants } from "../invariants";
import { testRegistry } from "../fixtures";
import { runsFor, startCount, startSite } from "./property-support";

describe("the property test's settings", () => {
  it("shares the runs between the four parts, the first taking any remainder", () => {
    expect([1, 2, 3, 4].map((part) => runsFor(undefined, part))).toEqual([250, 250, 250, 250]);
    expect([1, 2, 3, 4].map((part) => runsFor("5", part))).toEqual([2, 1, 1, 1]);
    expect([1, 2, 3, 4].map((part) => runsFor("4", part))).toEqual([1, 1, 1, 1]);
  });

  it.each(["3", "0", "-8", "many", "12.5"])(
    "refuses %s runs, saying how many it needs",
    (written) => {
      expect(() => runsFor(written, 1)).toThrow(
        `HISTORY_RUNS must be a whole number of at least 4, one run for each of the 4 parts; it is "${written}".`,
      );
    },
  );

  it("starts from whole sites and from each kind of site with problems", () => {
    const codes = Array.from({ length: startCount }, (_, n) =>
      checkInvariants(startSite(n), testRegistry)
        .map((problem) => problem.code)
        .join(","),
    );
    expect(codes).toEqual([
      "",
      "",
      "",
      "",
      "",
      "",
      "broken-link",
      "fact-path-missing",
      "fact-repeated",
      "fact-section-missing",
    ]);
  });
});
