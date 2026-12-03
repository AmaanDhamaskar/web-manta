// The accessibility scan in jsdom: axe-core over rendered markup, with the rules
// that need a real browser's layout or colours turned off. The same WCAG rule
// sets as the browser scans (apps/builder/e2e/test.ts); M2-T07 runs those, at five
// widths, on every block and layout, with every rule on.

import axe from "axe-core";

/** WCAG 2.0, 2.1 and 2.2, levels A and AA: the rule sets the browser scans check. */
export const wcagAA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] as const;

/**
 * Rules that cannot give a true answer in jsdom, which lays nothing out and
 * paints nothing, so they are off here and left to the browser scan:
 * - `color-contrast`: needs the painted colours of text and what is behind it;
 * - `link-in-text-block`: needs the colours of a link and the text around it;
 * - `target-size`: needs the size and position of every control.
 */
export const rulesOffInJsdom = ["color-contrast", "link-in-text-block", "target-size"] as const;

/** One problem the scan found, reduced to what a failing test should print. */
export interface AccessibilityProblem {
  readonly rule: string;
  readonly help: string;
  readonly where: readonly string[];
}

/** Scans `element` and what is inside it; returns every violation (an empty list is a pass). */
export async function scanAccessibility(element: Element): Promise<AccessibilityProblem[]> {
  const results = await axe.run(element, {
    runOnly: { type: "tag", values: [...wcagAA] },
    rules: Object.fromEntries(rulesOffInJsdom.map((rule) => [rule, { enabled: false }])),
    resultTypes: ["violations"],
  });
  return results.violations.map((violation) => ({
    rule: violation.id,
    help: violation.help,
    where: violation.nodes.map((node) => node.target.join(" ")),
  }));
}
