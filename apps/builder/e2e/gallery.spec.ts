import { siteCatalogue } from "@builder/blocks/components";
import { blockSamples } from "@builder/blocks/samples";

import { describeViolations, expect, scanAccessibility, test, type Page } from "./test";

// The block gallery, /dev/blocks (M2-T07): one block at a time, each layout and
// sample, in frames the builder's styles cannot reach, with a brand that changes
// in place. The address names the block (M2-T12); without one it shows the first.

type Block = (typeof siteCatalogue.blocks)[number];

/** The block the gallery shows when the address names none: the catalogue's first. */
function catalogueFirst(): Block {
  const block = siteCatalogue.blocks[0];
  if (!block) throw new Error("The catalogue has no block.");
  return block;
}
const firstBlock = catalogueFirst();

/** Waits until the block's every sample frame, and no other, has drawn its content in its fonts. */
async function framesReady(page: Page, block: Block = firstBlock): Promise<void> {
  await expect(page.locator("iframe[data-sample-frame]")).toHaveCount(
    blockSamples(block).length * 2,
  );
  await expect(page.locator('iframe[data-sample-frame]:not([data-ready="true"])')).toHaveCount(0, {
    timeout: 30_000,
  });
}

/** Checks the gallery shows this block alone, with each layout's samples in order. */
async function showsBlock(page: Page, block: Block): Promise<void> {
  const { type, label } = block.definition;
  await expect(page.locator("[data-block-gallery]")).toHaveAttribute("data-block", type);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([`${type}: ${label}`]);
  for (const layout of block.definition.layouts) {
    const region = page.getByRole("region", { name: `Layout ${layout.id}: ${layout.label}` });
    const names = blockSamples(block)
      .filter((sample) => sample.layout === layout.id)
      .map((sample) => sample.name);
    await expect(region.getByRole("heading", { level: 4 })).toHaveText(names);
    await expect(region.locator("iframe[data-sample-frame]")).toHaveCount(names.length * 2);
  }
}

test.describe("the block gallery", () => {
  for (const block of siteCatalogue.blocks) {
    test(`shows ${block.definition.type} alone, its layouts with their starting content, fixtures and longest words, at two widths`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/dev/blocks?block=${block.definition.type}`);
      await framesReady(page, block);
      await showsBlock(page, block);
      // The full sample of the first layout: a phone frame and a desktop frame,
      // each laid out at its own width.
      const first = block.definition.layouts[0];
      if (!first) throw new Error(`Block "${block.definition.type}" has no layout.`);
      const widths = await page
        .getByRole("region", { name: `Layout ${first.id}: ${first.label}` })
        .locator('article[data-sample="full"] iframe')
        .evaluateAll((frames) =>
          frames.map(
            (frame) => (frame as HTMLIFrameElement).contentDocument?.documentElement.clientWidth,
          ),
        );
      expect(widths).toEqual([390, 1440]);
      expect(describeViolations(await scanAccessibility(page))).toEqual([]);
      await page.screenshot({
        path: testInfo.outputPath(`gallery-${block.definition.type}-1440.png`),
        fullPage: true,
      });
    });
  }

  test("opens on the first block, draws another when it is chosen, and keeps it in the address", async ({
    page,
  }) => {
    const last = siteCatalogue.blocks.at(-1);
    if (!last) throw new Error("The catalogue has no block.");
    await page.goto("/dev/blocks");
    await framesReady(page);
    await showsBlock(page, firstBlock);

    await page.getByRole("combobox", { name: "Block" }).click();
    await page.getByRole("option", { name: last.definition.type, exact: true }).click();
    await framesReady(page, last);
    await showsBlock(page, last);
    expect(new URL(page.url()).search).toBe(`?block=${last.definition.type}`);

    await page.reload();
    await framesReady(page, last);
    await showsBlock(page, last);
  });

  test("answers 404 for a block that is not there", async ({ request }) => {
    expect((await request.get("/dev/blocks?block=carousel")).status()).toBe(404);
    expect((await request.get("/dev/blocks?block=header&block=hero")).status()).toBe(404);
    expect((await request.get("/dev/blocks?block=header")).status()).toBe(200);
  });

  test("says a block is not there, and names the blocks that are, at a desktop's and a phone's width", async ({
    page,
    pageProblems,
  }, testInfo) => {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const response = await page.goto("/dev/blocks?block=carousel");
      expect(response?.status()).toBe(404);
      await expect(page.getByRole("heading", { level: 1, name: "Block not found" })).toBeVisible();
      await expect(page.getByText('There is no block "carousel".')).toBeVisible();
      const links = page
        .getByRole("navigation", { name: "Blocks in the gallery" })
        .getByRole("link");
      await expect(links).toHaveText(siteCatalogue.blocks.map((block) => block.definition.type));
      expect(describeViolations(await scanAccessibility(page))).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await page.screenshot({
        path: testInfo.outputPath(`gallery-block-not-found-${width}.png`),
        fullPage: true,
      });
    }
    // A link leads to that block's gallery.
    await page.getByRole("link", { name: firstBlock.definition.type, exact: true }).click();
    await framesReady(page);
    await showsBlock(page, firstBlock);
    // The browser reports the 404 of each not-found page itself as an error; those are expected.
    const expected = pageProblems.filter((problem) =>
      /^console error: Failed to load resource: the server responded with a status of 404/u.test(
        problem,
      ),
    );
    expect(expected).toHaveLength(2);
    pageProblems.splice(
      0,
      pageProblems.length,
      ...pageProblems.filter((p) => !expected.includes(p)),
    );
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

  test("answers 404 for an address that names no sample, and says why", async ({
    page,
    pageProblems,
  }) => {
    const response = await page.goto("/dev/blocks/sample?block=header&layout=simple&sample=nope");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "Sample not found" })).toBeVisible();
    await expect(
      page.getByText('The simple layout of "header" has no sample "nope".'),
    ).toBeVisible();
    // The browser reports the 404 of the page itself as an error; that one is expected.
    const expected = pageProblems.filter((problem) =>
      /^console error: Failed to load resource: the server responded with a status of 404/u.test(
        problem,
      ),
    );
    expect(expected).toHaveLength(1);
    pageProblems.splice(
      0,
      pageProblems.length,
      ...pageProblems.filter((p) => !expected.includes(p)),
    );
  });

  test("answers 404, on the wire, for every way an address can name no sample", async ({
    request,
  }) => {
    const sample = "/dev/blocks/sample?";
    const missing = [
      "block=carousel&layout=simple&sample=full",
      "block=header&layout=sideways&sample=full",
      "block=header&layout=simple&sample=nope",
      "block=header&layout=simple&sample=full&brand=neon",
      "block=header&layout=simple&sample=full&mode=print",
      "block=header&layout=simple&sample=full&sample=starting",
      "block=header&layout=simple&sample=full&content=%7B%7D",
      "block=header&layout=simple&content=%7B",
      "block=Header&layout=simple&sample=full",
      "block=header&layout=simple&sample=full&extra=1",
      "",
    ];
    // The status only: for a page that calls notFound(), Next.js sends a document
    // that the browser fills with the not-found page (checked above).
    for (const query of missing) {
      expect((await request.get(sample + query)).status(), query).toBe(404);
    }
    // What the scan opens, a sample of the catalogue and content of its own, is found.
    for (const query of [
      "block=header&layout=simple&sample=full&brand=standard&mode=export",
      "block=header&layout=centred&sample=longest-wide-bare&brand=largest&mode=builder",
      `block=header&layout=simple&content=${encodeURIComponent('{"name":"Ty","menu":[],"menuButton":"Menu"}')}`,
    ]) {
      expect((await request.get(sample + query)).status(), query).toBe(200);
    }
  });
});
