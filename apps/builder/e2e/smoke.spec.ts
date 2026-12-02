import { expect, test } from "./test";

test("the home page says what the builder is for", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: "Website Builder" })).toBeVisible();
  await expect(page.getByText("This is where you’ll describe your website")).toBeVisible();
  await expect(page.getByText("@builder/")).toHaveCount(0);
});
