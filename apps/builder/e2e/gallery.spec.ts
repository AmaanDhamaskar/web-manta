import { siteCatalogue } from "@builder/blocks/components";
import { blockSamples } from "@builder/blocks/definitions";

import { describeViolations, expect, scanAccessibility, test, type Page } from "./test";

// The block gallery, /dev/blocks (M2-T07): every block, layout and sample, in
// frames the builder's styles cannot reach, with a brand that changes in place.

const sampleCount = siteCatalogue.blocks.reduce(
  (sum, block) => sum + blockSamples(block).length,
  0,
);

/** Waits until every sample frame has drawn its content in its fonts. */
async function framesReady(page: Page): Promise<void> {
  await expect(page.locator("iframe[data-sample-frame]")).toHaveCount(sampleCount * 2);
  await expect(page.locator('iframe[data-sample-frame]:not([data-ready="true"])')).toHaveCount(0, {
    timeout: 30_000,
  });
}

test.describe("the block gallery", () => {
  test("lists every block's layouts with their starting content, fixtures and longest words, at two widths", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/dev/blocks");
    await framesReady(page);
    for (const block of siteCatalogue.blocks) {
      for (const layout of block.definition.layouts) {
        const region = page.getByRole("region", { name: `Layout ${layout.id}: ${layout.label}` });
        const names = blockSamples(block)
          .filter((sample) => sample.layout === layout.id)
          .map((sample) => sample.name);
        await expect(region.getByRole("heading", { level: 4 })).toHaveText(names);
      }
    }
    // The header's full sample, simple layout: a phone frame and a desktop frame,
    // each laid out at its own width.
    const article = page
      .getByRole("region", { name: "Layout simple: Name on the left, menu on the right" })
      .locator('article[data-sample="full"]');
    const widths = await article
      .locator("iframe")
      .evaluateAll((frames) =>
        frames.map(
          (frame) => (frame as HTMLIFrameElement).contentDocument?.documentElement.clientWidth,
        ),
      );
    expect(widths).toEqual([390, 1440]);
    expect(describeViolations(await scanAccessibility(page))).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("gallery-1440.png"), fullPage: true });
  });

  test("keeps the builder's styles out of the frames", async ({ page }) => {
    await page.goto("/dev/blocks");
    await framesReady(page);
    const inside = await page
      .locator("iframe[data-sample-frame]")
      .first()
      .evaluate((element) => {
        const frame = (element as HTMLIFrameElement).contentDocument;
        if (!frame) throw new Error("No frame document");
        const root = getComputedStyle(frame.documentElement);
        return {
          uiToken: root.getPropertyValue("--ui-canvas"),
          sheets: [...frame.styleSheets].length,
          tailwind: [...frame.querySelectorAll("style")].some((style) =>
            (style.textContent ?? "").includes("tailwindcss"),
          ),
          links: frame.querySelectorAll('link[rel="stylesheet"]').length,
        };
      });
    const outside = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--ui-canvas"),
    );
    expect(outside).not.toBe("");
    expect(inside.uiToken).toBe("");
    expect(inside.tailwind).toBe(false);
    expect(inside.links).toBe(0);
    // The fonts, the site's styles and the brand's.
    expect(inside.sheets).toBe(3);
  });

  test("restyles every sample when the brand changes, without loading anything again", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dev/blocks");
    await framesReady(page);
    const navigations: string[] = [];
    page.on("framenavigated", (frame) => navigations.push(frame.url()));
    const frames = page.locator("iframe[data-sample-frame]");
    const backgrounds = () =>
      frames.evaluateAll((list) =>
        list.map((element) => {
          const frame = (element as HTMLIFrameElement).contentDocument;
          const root = frame?.querySelector<HTMLElement>(".sb-site");
          return root ? getComputedStyle(root).backgroundColor : "none";
        }),
      );
    // A mark on the page and in each frame's window: a reload would lose them.
    await page.evaluate(() => {
      (window as unknown as { galleryMark: number }).galleryMark = 1;
    });
    await frames.evaluateAll((list) => {
      for (const element of list) {
        const view = (element as HTMLIFrameElement).contentWindow as unknown as { mark?: number };
        view.mark = 1;
      }
    });
    expect(new Set(await backgrounds())).toEqual(new Set(["rgb(255, 250, 243)"]));

    await page.getByRole("combobox", { name: "Brand" }).click();
    await page.getByRole("option", { name: "Dark, other fonts" }).click();
    await expect
      .poll(async () => new Set(await backgrounds()))
      .toEqual(new Set(["rgb(21, 24, 29)"]));
    await expect(page.locator("[data-block-gallery]")).toHaveAttribute("data-brand", "contrast");
    const fonts = await frames.first().evaluate((element) => {
      const frame = (element as HTMLIFrameElement).contentDocument;
      const root = frame?.querySelector<HTMLElement>(".sb-site");
      return root ? getComputedStyle(root).fontFamily : "";
    });
    expect(fonts.startsWith('"DM Sans Variable"')).toBe(true);
    expect(
      await page.evaluate(() => (window as unknown as { galleryMark?: number }).galleryMark),
    ).toBe(1);
    expect(
      await frames.evaluateAll((list) =>
        list.every(
          (element) =>
            ((element as HTMLIFrameElement).contentWindow as unknown as { mark?: number }).mark ===
            1,
        ),
      ),
    ).toBe(true);
    expect(navigations).toEqual([]);
    await framesReady(page);
    await page.screenshot({ path: testInfo.outputPath("gallery-390-dark.png"), fullPage: true });
  });

  test("draws builder markup or export markup, and says which", async ({ page }) => {
    await page.goto("/dev/blocks");
    await framesReady(page);
    const fields = () =>
      page
        .locator("iframe[data-sample-frame]")
        .evaluateAll((list) =>
          list.reduce(
            (sum, element) =>
              sum +
              ((element as HTMLIFrameElement).contentDocument?.querySelectorAll("[data-field]")
                .length ?? 0),
            0,
          ),
        );
    await expect(page.locator("[data-mode-note]")).toHaveText(
      /^Builder markup, drawn by a client component/u,
    );
    expect(await fields()).toBeGreaterThan(0);
    await page.getByRole("radio", { name: "Export markup" }).click();
    await expect(page.locator("[data-mode-note]")).toHaveText(/^Export markup/u);
    await expect.poll(fields).toBe(0);
  });

  test("loads the site's fonts from the builder's own address", async ({ page }) => {
    const origins = new Set<string>();
    page.on("request", (request) => origins.add(new URL(request.url()).origin));
    await page.goto(
      "/dev/blocks/sample?block=header&layout=centred&sample=example-a-bakery-centred&brand=standard&mode=export",
    );
    const frame = page.frameLocator("iframe[data-sample-frame]");
    await expect(page.locator('iframe[data-sample-frame][data-ready="true"]')).toHaveCount(1);
    const loaded = await frame
      .locator("body")
      .evaluate(() =>
        [...document.fonts].filter((face) => face.status === "loaded").map((face) => face.family),
      );
    expect(loaded).toContain("Lora Variable");
    expect(loaded).toContain("Work Sans Variable");
    expect(
      [...origins].filter((origin) => origin !== new URL(page.url()).origin && origin !== "null"),
    ).toEqual([]);
  });

  test("says plainly when the address names no sample", async ({ page }) => {
    await page.goto("/dev/blocks/sample?block=header&layout=simple&sample=nope");
    await expect(page.getByRole("heading", { level: 1, name: "Sample not found" })).toBeVisible();
    await expect(
      page.getByText('The simple layout of "header" has no sample "nope".'),
    ).toBeVisible();
  });
});
