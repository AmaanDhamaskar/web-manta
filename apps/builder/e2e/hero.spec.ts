import { inflateSync } from "node:zlib";

import { atWidth, layoutProblems, openSample, settle } from "./block-scan";
import { expect, test, type Frame, type Page } from "./test";

// The hero in a browser (M2-T09): what jsdom and the block scan cannot see.
// - Over a picture, the scrim and the picture cover the section, the scrim is
//   drawn above the picture and below the words, and the words measure at least
//   4.5:1 against the colour actually drawn beside them: over a white picture
//   (the hardest for light words), with no picture (the band) and over a file
//   that fails, in both markups, on the test brand and the dark one, at 320,
//   600, 768 and 1440 (each of the hero's bands: below 30rem, from 30rem, from
//   48rem). The accessibility scan only marks text over a picture "needs review".
// - In the builder, a short note for a picture still to add fills the picture's
//   shape, in every layout; and a box a block holds to a height cuts the note
//   off where the scan sees it (the primitive's `overflow: clip`). That a note
//   at its limit stays inside its box, readable, is the scan's
//   "longest-picture-to-add" sample (blocks.spec.ts).
// - In the builder, beside and below the words, a picture whose file fails to
//   load: a 300-character description stays inside its panel, readable, and the
//   panel is the box's whole height; a short one keeps the box the picture's
//   shape, and the failed file is neither seen nor read aloud (one picture in the
//   accessibility tree, named by the builder's note).
// The colour beside the words is read from a screenshot of the page.

/** A picture's address that loads: one white pixel stretched (an SVG of the asset's shape is not needed). */
const whitePicture =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1067"><rect width="100%" height="100%" fill="#ffffff"/></svg>',
  );
/** A picture's address that fails to decode, without a request a console would report. */
const brokenPicture = "data:image/png;base64,AAAA";

/** One pixel's colour from a PNG screenshot (8-bit RGB or RGBA, not interlaced, as Chromium writes them). */
function pixelOf(png: Buffer, x: number, y: number): [number, number, number] {
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const data: Buffer[] = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("latin1", offset + 4, offset + 8);
    const body = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const colorType = body[9];
      if (body[8] !== 8 || body[12] !== 0 || (colorType !== 2 && colorType !== 6)) {
        throw new Error("Not an 8-bit RGB or RGBA screenshot");
      }
      channels = colorType === 6 ? 4 : 3;
    } else if (type === "IDAT") {
      data.push(body);
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const rows: Uint8Array[] = [];
  for (let row = 0; row < height; row += 1) {
    const filter = raw[row * (stride + 1)];
    const line = raw.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1));
    const prior = rows[row - 1] ?? new Uint8Array(stride);
    const out = new Uint8Array(stride);
    for (let index = 0; index < stride; index += 1) {
      const left = index >= channels ? (out[index - channels] ?? 0) : 0;
      const up = prior[index] ?? 0;
      const upLeft = index >= channels ? (prior[index - channels] ?? 0) : 0;
      const value = line[index] ?? 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = Math.floor((left + up) / 2);
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const [a, b, c] = [estimate - left, estimate - up, estimate - upLeft].map(Math.abs) as [
          number,
          number,
          number,
        ];
        predicted = a <= b && a <= c ? left : b <= c ? up : upLeft;
      }
      out[index] = (value + predicted) & 0xff;
    }
    rows.push(out);
  }
  const line = rows[y];
  if (!line) throw new Error("No such pixel");
  return [line[x * channels] ?? 0, line[x * channels + 1] ?? 0, line[x * channels + 2] ?? 0];
}

const luminance = ([red, green, blue]: readonly number[]): number => {
  const linear = (channel = 0) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
};
const contrast = (a: readonly number[], b: readonly number[]): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

/** The colour drawn at a point of the frame, in the frame's pixels, read from a screenshot of the page. */
async function drawnColour(page: Page, x: number, y: number): Promise<[number, number, number]> {
  const frame = await page.locator("iframe[data-sample-frame]").boundingBox();
  if (!frame) throw new Error("No frame");
  const png = await page.screenshot({
    fullPage: true,
    clip: { x: frame.x + Math.round(x), y: frame.y + Math.round(y), width: 1, height: 1 },
  });
  return pixelOf(png, 0, 0);
}

const rgb = (value: string): [number, number, number] => {
  const [red = 0, green = 0, blue = 0] = (value.match(/[\d.]+/gu) ?? []).map(Number);
  return [red, green, blue];
};

/** What the image-behind layout draws now: boxes, the stacking at a point beside the words, colours. */
async function readBehind(frame: Frame) {
  return frame.evaluate(() => {
    const box = (element: Element | null) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    };
    const section = document.querySelector(".sb-hero");
    const heading = document.querySelector(".sb-hero__heading");
    const scrim = document.querySelector(".sb-hero__scrim");
    const backdrop = document.querySelector(".sb-hero__backdrop");
    const headingBox = heading?.getBoundingClientRect();
    if (!section || !heading || !headingBox) throw new Error("No hero");
    // Beside the words: in the space above the heading, a little in from its start.
    const point = { x: headingBox.left + 4, y: headingBox.top - 10 };
    const stack = document.elementsFromPoint(point.x, point.y);
    const at = (element: Element | null) =>
      element ? stack.findIndex((found) => found === element || element.contains(found)) : -1;
    const middle = document.elementFromPoint(
      headingBox.left + Math.min(headingBox.width / 2, 20),
      headingBox.top + headingBox.height / 2,
    );
    return {
      section: box(section),
      scrim: box(scrim),
      backdrop: box(backdrop),
      point,
      scrimAt: at(scrim),
      backdropAt: at(backdrop),
      wordsOnTop: middle !== null && (middle === heading || heading.contains(middle)),
      words: getComputedStyle(heading).color,
      text: getComputedStyle(document.querySelector(".sb-hero__text") ?? heading).color,
    };
  });
}

type Box = { left: number; top: number; right: number; bottom: number } | null;
const covers = (outer: Box, inner: Box) =>
  outer !== null &&
  inner !== null &&
  outer.left <= inner.left + 1 &&
  outer.top <= inner.top + 1 &&
  outer.right >= inner.right - 1 &&
  outer.bottom >= inner.bottom - 1;

for (const brand of ["standard", "contrast"]) {
  for (const mode of ["export", "builder"] as const) {
    test(`the words over a picture stay readable whatever is behind them, ${brand} brand, ${mode} markup`, async ({
      page,
    }) => {
      const problems: string[] = [];
      for (const picture of ["white", "none", "fails"] as const) {
        const frame = await openSample(page, {
          block: "hero",
          layout: "image-behind",
          sample: picture === "none" ? "example-a-picture-still-to-add-behind-the-words" : "full",
          brand,
          mode,
        });
        if (picture !== "none") {
          await frame.evaluate(
            async (src) => {
              const image = document.querySelector<HTMLImageElement>(".sb-hero__backdrop img");
              if (!image) throw new Error("No picture");
              image.src = src;
              await image.decode().catch(() => undefined);
            },
            picture === "white" ? whitePicture : brokenPicture,
          );
        }
        for (const width of [320, 600, 768, 1440]) {
          await atWidth(page, frame, width);
          await settle(page, frame);
          const where = `${picture} picture, ${width} wide`;
          const drawn = await readBehind(frame);
          if (picture === "none") {
            if (drawn.scrim || drawn.backdrop)
              problems.push(`${where}: a scrim or picture is drawn`);
          } else {
            if (!covers(drawn.scrim, drawn.section))
              problems.push(`${where}: the scrim does not cover the section`);
            if (!covers(drawn.backdrop, drawn.section))
              problems.push(`${where}: the picture does not cover the section`);
            if (!(drawn.scrimAt >= 0 && drawn.backdropAt > drawn.scrimAt))
              problems.push(
                `${where}: beside the words the scrim is not drawn over the picture (scrim ${drawn.scrimAt}, picture ${drawn.backdropAt})`,
              );
          }
          if (!drawn.wordsOnTop) problems.push(`${where}: the heading is covered`);
          const behind = await drawnColour(page, drawn.point.x, drawn.point.y);
          for (const [name, colour] of [
            ["heading", drawn.words],
            ["text", drawn.text],
          ] as const) {
            const ratio = contrast(rgb(colour), behind);
            if (ratio < 4.5)
              problems.push(
                `${where}: the ${name} (${colour}) is at ${ratio.toFixed(2)}:1 over rgb(${behind.join(", ")})`,
              );
          }
        }
      }
      expect(problems).toEqual([]);
    });
  }
}

/**
 * What is wrong with the builder's note for a picture (still to add, or whose
 * file failed) as drawn now: a line outside its panel, the panel outside the
 * picture's box, the box outside the section, or the note under 4.5:1 against
 * the panel's colour measured inside its padding.
 */
async function noteProblems(page: Page, frame: Frame): Promise<string[]> {
  const found = await frame.evaluate(() => {
    const out: string[] = [];
    const section = document.querySelector(".sb-hero")?.getBoundingClientRect();
    const picture = document.querySelector(".sb-hero__picture");
    const panel = picture?.querySelector(".sb-image__placeholder");
    const words = panel?.querySelector(".sb-image__placeholder-words");
    if (!section || !picture || !panel || !words || !panel.checkVisibility()) {
      return { out: ["no note is shown"], colour: "", probe: null };
    }
    const outer = picture.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const inside = (a: DOMRect, b: DOMRect) =>
      a.left >= b.left - 0.5 &&
      a.right <= b.right + 0.5 &&
      a.top >= b.top - 0.5 &&
      a.bottom <= b.bottom + 0.5;
    const size = (rect: DOMRect) => `${Math.round(rect.width)}×${Math.round(rect.height)}px`;
    if (!inside(box, outer))
      out.push(`the panel (${size(box)}) is cut off by the picture's box (${size(outer)})`);
    if (!inside(outer, section)) out.push("the picture's box leaves the section");
    const range = document.createRange();
    range.selectNodeContents(words);
    for (const line of range.getClientRects()) {
      if (line.width > 0.5 && !inside(line, box)) {
        out.push("a line of the note is outside its panel");
        break;
      }
    }
    const style = getComputedStyle(panel);
    return {
      out,
      colour: style.color,
      // Inside the panel's padding at mid-height: clear of its dashed edge, its
      // rounded corners and its words.
      probe: {
        x:
          box.left +
          Number.parseFloat(style.borderLeftWidth) +
          Number.parseFloat(style.paddingLeft) / 2,
        y: box.top + box.height / 2,
      },
    };
  });
  const problems = [...found.out];
  if (found.probe) {
    const behind = await drawnColour(page, found.probe.x, found.probe.y);
    const ratio = contrast(rgb(found.colour), behind);
    if (ratio < 4.5) problems.push(`the note is at ${ratio.toFixed(2)}:1`);
  }
  return problems;
}

/** 300 Japanese characters: as wide as a note gets, with no spaces to wrap at. */
const japaneseNote =
  "ケーキのご注文はお気軽にどうぞ。誕生日や結婚式のケーキを、ご希望に合わせて心を込めてお作りします。"
    .repeat(10)
    .slice(0, 300);

test("the description of a picture whose file fails stays inside its panel, readable, beside and below the words", async ({
  page,
}) => {
  const problems: string[] = [];
  for (const layout of ["split", "centred"] as const) {
    const frame = await openSample(page, {
      block: "hero",
      layout,
      content: {
        heading: "Kirkstall Crumb",
        text: "Sourdough, rye and cakes made to order, baked every morning.",
        action: { label: "Order a cake", to: { kind: "page", pageId: "pg_cakes" } },
        picture: { assetId: "ast_shopfront", alt: japaneseNote },
      },
      brand: "largest",
      mode: "builder",
    });
    await frame.evaluate(async (src) => {
      const image = document.querySelector<HTMLImageElement>(".sb-hero__picture img");
      if (!image) throw new Error("No picture");
      image.src = src;
      await image.decode().catch(() => undefined);
    }, brokenPicture);
    // The builder hides a file that fails, uncovering its panel.
    await frame.waitForFunction(
      () => document.querySelector<HTMLImageElement>(".sb-hero__picture img")?.hidden === true,
    );
    await atWidth(page, frame, 320);
    problems.push(...(await noteProblems(page, frame)).map((problem) => `${layout}: ${problem}`));
    // The panel lies over the unseen file in its cell: the box is the panel's
    // height, not the file's shape and the panel stacked.
    const sizes = await frame.evaluate(() => {
      const picture = document.querySelector(".sb-hero__picture")?.getBoundingClientRect();
      const panel = document
        .querySelector(".sb-hero__picture .sb-image__placeholder")
        ?.getBoundingClientRect();
      return { picture: picture?.height ?? 0, panel: panel?.height ?? 0 };
    });
    if (Math.abs(sizes.picture - sizes.panel) > 1)
      problems.push(
        `${layout}: the picture's box is ${Math.round(sizes.picture)}px high around a ${Math.round(sizes.panel)}px panel`,
      );
  }
  expect(problems).toEqual([]);
});

test("a picture whose file fails keeps its shape and is read aloud once, beside and below the words", async ({
  page,
}) => {
  const problems: string[] = [];
  const description = "The green shop front";
  for (const layout of ["split", "centred"] as const) {
    const frame = await openSample(page, {
      block: "hero",
      layout,
      content: {
        heading: "Kirkstall Crumb",
        text: "Sourdough, rye and cakes made to order, baked every morning.",
        action: { label: "Order a cake", to: { kind: "page", pageId: "pg_cakes" } },
        picture: { assetId: "ast_shopfront", alt: description },
      },
      brand: "largest",
      mode: "builder",
    });
    await atWidth(page, frame, 320);
    const boxOf = () =>
      frame.evaluate(() => {
        const rect = document.querySelector(".sb-hero__picture")?.getBoundingClientRect();
        return rect ? { width: rect.width, height: rect.height } : { width: 0, height: 0 };
      });
    // The box while the file is drawn: the picture's own shape, capped.
    const loaded = await boxOf();
    await frame.evaluate(async (src) => {
      const image = document.querySelector<HTMLImageElement>(".sb-hero__picture img");
      if (!image) throw new Error("No picture");
      image.src = src;
      await image.decode().catch(() => undefined);
    }, brokenPicture);
    await frame.waitForFunction(
      () => document.querySelector<HTMLImageElement>(".sb-hero__picture img")?.hidden === true,
    );
    await settle(page, frame);
    const failed = await boxOf();
    const size = (box: { width: number; height: number }) =>
      `${Math.round(box.width)}×${Math.round(box.height)}px`;
    if (
      Math.abs(failed.width - loaded.width) > 0.5 ||
      Math.abs(failed.height - loaded.height) > 0.5
    ) {
      problems.push(
        `${layout}: the picture's box is ${size(failed)} once its file fails, not the picture's shape (${size(loaded)} while it was drawn)`,
      );
    }
    const seen = await frame.evaluate(
      () =>
        document
          .querySelector(".sb-hero__picture img")
          ?.checkVisibility({ visibilityProperty: true }) ?? false,
    );
    if (seen) problems.push(`${layout}: the failed file is still drawn under the builder's note`);
    const note =
      (await frame
        .locator(".sb-hero__picture .sb-image__placeholder")
        .getAttribute("aria-label")) ?? "";
    const tree = await frame.locator(".sb-hero__picture").ariaSnapshot();
    // ARIA snapshot lines: `- img "name"`, quoted whole (`- 'img "a: b"'`) when the name has a colon.
    const images = [...tree.matchAll(/^\s*- '?img(?: "((?:[^"\\]|\\.)*)")?/gmu)].map(
      (match) => match[1] ?? "",
    );
    if (images.length !== 1 || images[0] !== note) {
      problems.push(
        `${layout}: the picture is read aloud as ${images.length === 0 ? "nothing" : images.map((name) => `"${name}"`).join(", then ")}, not once as the builder's note "${note}"`,
      );
    }
  }
  expect(problems).toEqual([]);
});

test("a short note for a picture still to add fills the picture's shape, in every layout", async ({
  page,
}) => {
  const problems: string[] = [];
  for (const layout of ["split", "centred", "image-behind"]) {
    const starting = await openSample(page, {
      block: "hero",
      layout,
      sample: "starting",
      brand: "largest",
      mode: "builder",
    });
    await atWidth(page, starting, 390);
    const fills = await starting.evaluate(() => {
      const picture = document.querySelector(".sb-hero__picture")?.getBoundingClientRect();
      const panel = document
        .querySelector(".sb-hero__picture .sb-image__placeholder")
        ?.getBoundingClientRect();
      return (
        picture !== undefined &&
        panel !== undefined &&
        Math.abs(picture.height - panel.height) < 1 &&
        Math.abs(picture.width - panel.width) < 1
      );
    });
    if (!fills) problems.push(`${layout}: a short note's panel does not fill the picture's shape`);
  }
  expect(problems).toEqual([]);
});

test("a picture still to add whose box a block holds to a height has its note cut off, which the scan reports", async ({
  page,
}) => {
  const frame = await openSample(page, {
    block: "hero",
    layout: "split",
    sample: "longest-picture-to-add",
    brand: "standard",
    mode: "builder",
  });
  // A block's mistake: a height on its picture, too short for a long note.
  await frame.evaluate(() => {
    const style = document.createElement("style");
    style.textContent = ".sb-hero__picture { height: 10rem; }";
    document.head.append(style);
  });
  await atWidth(page, frame, 390);
  expect(await layoutProblems(frame)).toContainEqual(
    expect.stringMatching(
      /^span\.sb-image\.sb-hero__picture\.sb-image--missing "[^"]*" cuts off its content by \d+px$/u,
    ),
  );
});
