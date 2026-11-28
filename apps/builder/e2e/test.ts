import { expect, test as base } from "@playwright/test";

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
export type { Locator, Page } from "@playwright/test";
