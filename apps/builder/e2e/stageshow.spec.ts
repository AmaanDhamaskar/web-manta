import { expect, test } from "./test";

// The copied Stageshow kit renders in this app (M0-T04). The shared fixture fails
// the test on any console error or page error.
test("the Stageshow check page shows one stage with one window", async ({ page }) => {
  await page.goto("/dev/stageshow");

  const stage = page.locator(".ss-stage");
  await expect(stage).toHaveCount(1);
  await expect(stage).toBeVisible();

  const appWindow = page.getByTestId("stageshow-window");
  await expect(appWindow).toHaveCount(1);
  await expect(appWindow).toBeVisible();
  await expect(appWindow.getByText("Welcome banner")).toBeVisible();

  // The builder's shared tokens reach the kit through src/ui/stageshow-look.css:
  // the builder's accent (the kit's own default is #3b82f6) and its gradient
  // stop (the kit's is #8b5cf6).
  await expect(stage).toHaveCSS("--ss-accent", "#2a5bd7");
  await expect(stage).toHaveCSS("--ss-accent-2", "#2a5bd7");
});

test("the Stageshow check page uses the compact design on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dev/stageshow");

  await expect(page.locator(".ss-stage")).toHaveAttribute("data-layout", "compact");
  await expect(page.getByTestId("stageshow-window")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});
