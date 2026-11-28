import { expect, test } from "./test";

test("the home page shows every package entry point", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: "Website Builder" })).toBeVisible();
  const items = page.locator("[data-package]");
  await expect(items).toHaveCount(6);
  const packages = await items.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute("data-package")),
  );
  expect(packages).toEqual([
    "@builder/site-model",
    "@builder/blocks/definitions",
    "@builder/harness",
    "@builder/checks",
    "@builder/exporter",
    "@builder/blocks/components",
  ]);
});
