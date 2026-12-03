import { existsSync } from "node:fs";

import {
  atWidth,
  emptyProblems,
  layoutProblems,
  openSample,
  sampleHoldsWords,
  sampleUrl,
  scanSample,
  whenPicturesSettle,
  type SampleAddress,
} from "./block-scan";
import { expect, test, type Frame, type Page } from "./test";

// The browser scan's own checks (M2-T10), on toy markup put into a real sample's
// frame: a block that scrolls sideways inside itself on purpose is not a fault,
// the page scrolling sideways is, and a control inside a scrolling row must be
// reachable by scrolling it; a section drawn empty for content with words is a
// fault, one empty by design is not; a sample that does not exist fails at once;
// a sample is measured once its pictures have loaded or failed (M2-T15).

/** Puts a toy block's markup in place of the sample's section, inside the site root. */
async function toyBlock(frame: Frame, markup: string): Promise<void> {
  await frame.evaluate((html) => {
    const section = document.querySelector(".sb-site .sb-section");
    if (!section) throw new Error("No section");
    section.innerHTML = html;
  }, markup);
}

/** Six cards in a row, each 260px wide with a link, too wide for any screen from 320 to 1440. */
const cards = (rowStyle: string, firstCard = "") =>
  `<div class="sb-toy__row" style="display: flex; gap: 16px; ${rowStyle}">` +
  Array.from(
    { length: 6 },
    (_, index) =>
      `<div class="sb-toy__card" style="flex: 0 0 260px; padding: 8px; ${index === 0 ? firstCard : ""}">` +
      `<p>Card ${index + 1}</p><a href="#card-${index + 1}" style="display: inline-block; padding: 12px">Read more ${index + 1}</a></div>`,
  ).join("") +
  "</div>";

async function openToy(page: Page): Promise<Frame> {
  return openSample(page, {
    block: "hero",
    layout: "centred",
    sample: "starting",
    brand: "standard",
    mode: "export",
  });
}

test.describe("the block scan's checks", () => {
  test("waits for every picture to load or fail, one far down the page that waits to come into view too", async ({
    page,
  }) => {
    // A picture whose file arrives half a second after it is asked for, and is not a picture.
    await page.route("**/slow-missing-picture.png", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.fulfill({ status: 200, contentType: "image/png", body: "not a picture" });
    });
    const frame = await openToy(page);
    await atWidth(page, frame, 390);
    await frame.evaluate(() => {
      const section = document.querySelector(".sb-site .sb-section");
      if (!section) throw new Error("No section");
      section.innerHTML = '<div style="height: 5000px"></div>';
      const image = document.createElement("img");
      image.loading = "lazy";
      image.width = 100;
      image.height = 100;
      // As the builder does with a file that fails (SiteImage).
      image.addEventListener("error", () => {
        image.hidden = true;
      });
      image.src = "/slow-missing-picture.png";
      section.append(image);
    });
    await whenPicturesSettle(frame);
    const image = await frame.evaluate(() => {
      const found = document.querySelector<HTMLImageElement>(".sb-site img");
      return { complete: found?.complete, hidden: found?.hidden };
    });
    expect(image).toEqual({ complete: true, hidden: true });
  });

  test("a row that scrolls sideways inside its block passes; the same row making the page scroll sideways fails", async ({
    page,
  }) => {
    const frame = await openToy(page);
    for (const width of [320, 1440]) {
      await atWidth(page, frame, width);
      await toyBlock(frame, cards("overflow-x: auto"));
      expect(await layoutProblems(frame), `${width} wide, scrolling inside the block`).toEqual([]);
      await toyBlock(frame, cards(""));
      const problems = await layoutProblems(frame);
      expect(problems.join("\n"), `${width} wide, the page scrolling`).toMatch(
        /the page scrolls sideways by \d+px/u,
      );
      expect(problems.join("\n")).toMatch(/reaches past the page's edge/u);
    }
  });

  test("a control inside a scrolling row must be reachable by scrolling it", async ({ page }) => {
    const frame = await openToy(page);
    await atWidth(page, frame, 390);
    // The last card's link covered by a box over it: found once the row is scrolled to it.
    await toyBlock(frame, cards("overflow-x: auto; position: relative"));
    await frame.evaluate(() => {
      const row = document.querySelector(".sb-toy__row");
      const last = row?.lastElementChild;
      if (!row || !(last instanceof HTMLElement)) throw new Error("No row");
      last.style.position = "relative";
      const cover = document.createElement("div");
      cover.className = "sb-toy__cover";
      cover.setAttribute("style", "position: absolute; inset: 0; background: white");
      last.append(cover);
    });
    expect((await layoutProblems(frame)).join("\n")).toMatch(
      /a "Read more 6" is covered at its middle by div\.sb-toy__cover/u,
    );
    // The first card pulled before where the row starts: no scrolling reaches it.
    await toyBlock(frame, cards("overflow-x: auto", "margin-inline-start: -400px"));
    const pulled = (await layoutProblems(frame)).join("\n");
    expect(pulled).toMatch(
      /before the start of div\.sb-toy__row "[^"]*", where scrolling it cannot reach/u,
    );
    expect(pulled).toMatch(
      /the middle of a "Read more 1" cannot be scrolled into view in div\.sb-toy__row/u,
    );
    // The row is where it was left: the check scrolls it back.
    expect(await frame.evaluate(() => document.querySelector(".sb-toy__row")?.scrollLeft)).toBe(0);
  });

  test("a line of text whose own element scrolls sideways passes, unless it starts before where scrolling reaches", async ({
    page,
  }) => {
    const frame = await openToy(page);
    const line = (style: string) =>
      `<p class="sb-toy__line" style="overflow-x: auto; white-space: nowrap; ${style}">` +
      "A line of words that scrolls sideways inside its own box. ".repeat(4) +
      "</p>";
    for (const width of [320, 390, 1440]) {
      await atWidth(page, frame, width);
      await toyBlock(frame, line(""));
      expect(await layoutProblems(frame), `${width} wide`).toEqual([]);
      await toyBlock(frame, line("text-indent: -400px"));
      expect((await layoutProblems(frame)).join("\n"), `${width} wide, indented`).toMatch(
        /text in p\.sb-toy__line "[^"]*" runs before the start of p\.sb-toy__line "[^"]*", where scrolling it cannot reach/u,
      );
      // The line itself pushed past the page's edge: measured against the page,
      // not against where its own scrolling starts, which moves with it.
      await toyBlock(frame, line("margin-inline-start: -60px"));
      expect((await layoutProblems(frame)).join("\n"), `${width} wide, pushed left`).toMatch(
        /p\.sb-toy__line "[^"]*" reaches past the page's edge/u,
      );
    }
  });

  test("a scroller inside a scroller: a control in the inner one is reached by scrolling both", async ({
    page,
  }) => {
    const frame = await openToy(page);
    for (const width of [320, 390, 1440]) {
      await atWidth(page, frame, width);
      await toyBlock(
        frame,
        `<div class="sb-toy__outer" style="overflow-x: auto">${cards("overflow-x: auto; width: 900px")}</div>`,
      );
      expect(await layoutProblems(frame), `${width} wide`).toEqual([]);
    }
  });

  test("controls overlap inside a scroller's hidden part, and not where a scroller's hidden part passes under a control beside it", async ({
    page,
  }) => {
    const frame = await openToy(page);
    await atWidth(page, frame, 390);
    // Two links in the last card, out of sight, the second laid 20px over the
    // first's end: both middles stay clear, so only the overlap check sees it.
    await toyBlock(frame, cards("overflow-x: auto"));
    await frame.evaluate(() => {
      const last = document.querySelector(".sb-toy__row")?.lastElementChild;
      if (!last) throw new Error("No row");
      last.insertAdjacentHTML(
        "beforeend",
        '<a href="#over" style="display: inline-block; padding: 12px; margin-inline-start: -20px">Over</a>',
      );
    });
    expect(await layoutProblems(frame)).toEqual([
      expect.stringMatching(/^a "Read more 6" and a "Over" overlap \(20×\d+px\)$/u),
    ]);
    // A button beside the row: the row's hidden cards lie under the button's box,
    // but they are not drawn there.
    await toyBlock(
      frame,
      '<div class="sb-toy__bar" style="display: flex">' +
        cards("overflow-x: auto; flex: 1 1 auto; min-width: 0") +
        '<button type="button" style="flex: 0 0 48px">Next</button></div>',
    );
    expect(await layoutProblems(frame)).toEqual([]);
  });

  test("a section drawn with nothing to see fails when its content has words, and is photographed when it is not drawn at all", async ({
    page,
  }, testInfo) => {
    const frame = await openToy(page);
    expect(await emptyProblems(frame, "hero")).toEqual([]);
    // The wrapper drawn, everything inside it hidden; then only visually hidden words.
    await frame.evaluate(() => {
      const inner = document.querySelector<HTMLElement>(".sb-hero__inner");
      if (!inner) throw new Error("No hero");
      inner.style.display = "none";
    });
    expect(await emptyProblems(frame, "hero")).toEqual([
      'the "hero" block is drawn with nothing in it to see, though its content has words a visitor reads',
    ]);
    await toyBlock(frame, '<h1 class="sb-visually-hidden">Kirkstall Crumb</h1>');
    expect(await emptyProblems(frame, "hero")).toHaveLength(1);
    // Content that is not valid: the builder's placeholder, reported and photographed.
    const address: SampleAddress = {
      block: "header",
      layout: "simple",
      content: { name: "", menu: [], menuButton: "Menu" },
      brand: "standard",
      mode: "builder",
    };
    const problems = await scanSample(page, testInfo, address, address.content);
    expect(problems.join("\n")).toMatch(/the sample did not draw its "header" block/u);
    const photo = testInfo.attachments.find((attachment) => attachment.name.endsWith("not-drawn"));
    expect(photo?.contentType).toBe("image/png");
    expect(photo?.path !== undefined && existsSync(photo.path)).toBe(true);
  });

  test("a block empty by design is not asked to show anything: only content with words a visitor reads is", () => {
    // Words: a heading, a link's label, a list item's text.
    expect(sampleHoldsWords("hero", "centred", { heading: "Bread", action: { label: "" } })).toBe(
      true,
    );
    expect(
      sampleHoldsWords("header", "simple", {
        name: " ",
        menu: [{ label: "Home", to: { kind: "url", href: "https://example.com" } }],
        menuButton: "",
      }),
    ).toBe(true);
    // No words: blank texts, a picture's description and note, a link with no label.
    expect(
      sampleHoldsWords("hero", "centred", {
        heading: "  ",
        action: { label: "", to: { kind: "url", href: "https://example.com" } },
        picture: { alt: "The shop", wanted: "A photo of the shop" },
      }),
    ).toBe(false);
    expect(sampleHoldsWords("header", "simple", { name: "", menu: [], menuButton: "" })).toBe(
      false,
    );
  });

  test("a sample that does not exist fails at once, naming its address", async ({
    page,
    pageProblems,
  }) => {
    const address: SampleAddress = {
      block: "hero",
      layout: "split",
      sample: "no-such-sample",
      brand: "standard",
      mode: "export",
    };
    const started = Date.now();
    await expect(openSample(page, address)).rejects.toThrow(
      `The sample at ${sampleUrl(address)} does not exist (the page answered 404)`,
    );
    expect(Date.now() - started).toBeLessThan(10_000);
    // The browser logs the 404 as a console error; that error is this test's subject.
    expect(pageProblems.every((problem) => problem.includes("404"))).toBe(true);
    pageProblems.length = 0;
  });
});
