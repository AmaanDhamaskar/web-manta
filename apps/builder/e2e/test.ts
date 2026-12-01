import { AxeBuilder } from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";

// The `test` every browser test uses. It fails the test if the page logs a
// console error or throws an uncaught error, so a broken page cannot pass by
// looking right.
export const test = base.extend<{ pageProblems: string[] }>({
  pageProblems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") problems.push(`console error: ${message.text()}`);
      });
      page.on("pageerror", (error) => {
        problems.push(`page error: ${error.message}`);
      });
      await use(problems);
      expect(problems, "The page reported errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** The WCAG rule sets an accessibility scan checks: WCAG 2.0, 2.1 and 2.2, levels A and AA (axe tags its 2.2 rules at AA only). */
export const wcagAA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] as const;

/** One accessibility problem an axe scan found, with the elements it found it on. */
export type AccessibilityViolation = Awaited<
  ReturnType<AxeBuilder["analyze"]>
>["violations"][number];

/**
 * Scans the page as it is now with axe and returns the problems it finds,
 * against WCAG 2.2 AA by default. Specs get it from "./test", so they need not
 * import Playwright or the scanner themselves.
 *
 * @param options.include Only scan inside these CSS selectors.
 * @param options.exclude Leave out these CSS selectors.
 * @param options.tags The axe rule tags to run; WCAG 2.2 A and AA unless given.
 */
export async function scanAccessibility(
  page: Page,
  options: { include?: string[]; exclude?: string[]; tags?: readonly string[] } = {},
): Promise<AccessibilityViolation[]> {
  let builder = new AxeBuilder({ page }).withTags([...(options.tags ?? wcagAA)]);
  for (const selector of options.include ?? []) builder = builder.include(selector);
  for (const selector of options.exclude ?? []) builder = builder.exclude(selector);
  const results = await builder.analyze();
  return results.violations;
}

/** A violation list reduced to what a failing test should print: the rule, its help and where. */
export function describeViolations(violations: readonly AccessibilityViolation[]): string[] {
  return violations.map(
    (violation) =>
      `${violation.id}: ${violation.help} (${violation.nodes.map((node) => node.target.join(" ")).join(", ")})`,
  );
}
export type { CDPSession, Frame, Locator, Page, TestInfo } from "@playwright/test";
