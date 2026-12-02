import { siteCatalogue } from "@builder/blocks/components";
import { blockSamples, sampleBrands } from "@builder/blocks/samples";

import { atWidth, layoutProblems, openSample, setDisclosures, settle } from "./block-scan";
import { reviewerCases, typicalCases, type HeaderCase } from "./header-contents";
import { expect, test, type Frame, type Page } from "./test";

// The header in a browser (M2-T07): what only a browser can show about when its
// menu sits in the bar. The block scan (blocks.spec.ts) checks every sample of
// the catalogue; this checks the header against the contents M2-T01's reviewers
// measured, the fold estimate against the real row, and the panel and the name
// at desktop widths. With BLOCK_SCAN=full, the reviewers' contents are checked on
// every brand, at thirteen widths, closed and opened then widened.

const full = process.env.BLOCK_SCAN === "full";

/**
 * The header's class as the server wrote it: the sample page renders export
 * markup on the server too, hidden beside the frame (the frame's own content is
 * drawn in the browser).
 */
async function serverClass(page: Page): Promise<string> {
  return page
    .locator("[data-server-markup] header")
    .evaluate((header) => header.getAttribute("class") ?? "");
}

/** How the header's bar is drawn now. */
interface Bar {
  className: string;
  /** The menu button is shown: the menu is folded. */
  folded: boolean;
  /** Links shown, and how many rows and lines they take. */
  links: number;
  rows: number;
  linkLines: number;
  /** The width of the name in words (0 when a logo stands in), and of the bar's content. */
  name: number;
  content: number;
}

async function readBar(frame: Frame): Promise<Bar> {
  return frame.evaluate(() => {
    const header = document.querySelector("header.sb-header");
    const inner = document.querySelector(".sb-header__inner");
    const toggle = document.querySelector(".sb-header__toggle");
    const name = document.querySelector(".sb-header__name");
    const drawn = (element: Element | null) =>
      element !== null && element.checkVisibility() && element.getBoundingClientRect().width > 0.5;
    const links = [...document.querySelectorAll(".sb-header__menu .sb-header__link")].filter(drawn);
    const lines = (element: Element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set(
        [...range.getClientRects()]
          .filter((line) => line.width > 0.5)
          .map((line) => Math.round(line.top / 3)),
      ).size;
    };
    const style = inner ? getComputedStyle(inner) : undefined;
    return {
      className: header?.className ?? "",
      folded: drawn(toggle),
      links: links.length,
      rows: new Set(links.map((link) => Math.round(link.getBoundingClientRect().top / 3))).size,
      linkLines: Math.max(0, ...links.map(lines)),
      name: name?.getBoundingClientRect().width ?? 0,
      content:
        inner && style
          ? inner.getBoundingClientRect().width -
            parseFloat(style.paddingLeft) -
            parseFloat(style.paddingRight)
          : 0,
    };
  });
}

/** What is wrong with a menu shown in the bar: more than one row, or a link on two lines. */
function barProblems(bar: Bar): string[] {
  if (bar.folded || bar.links === 0) return [];
  const problems: string[] = [];
  if (bar.rows > 1) problems.push(`the menu in the bar takes ${bar.rows} rows`);
  if (bar.linkLines > 1) problems.push(`a link in the bar takes ${bar.linkLines} lines`);
  return problems;
}

/** Checks one content at some widths: the layout, the menu in the bar, and the class against the server's. */
async function checkContent(
  page: Page,
  content: HeaderCase,
  brand: string,
  widths: readonly number[],
  options: { openThenWiden?: boolean } = {},
): Promise<string[]> {
  const frame = await openSample(page, {
    block: "header",
    layout: content.layout,
    content: content.props,
    brand,
    mode: "export",
  });
  const problems: string[] = [];
  const expected = await serverClass(page);
  const states = options.openThenWiden ? [false, true] : [false];
  for (const open of states) {
    for (const width of widths) {
      await atWidth(page, frame, width);
      if (open && width === widths[0]) {
        await setDisclosures(frame, true);
        await settle(page, frame);
      }
      const bar = await readBar(frame);
      if (bar.className !== expected) {
        problems.push(`the browser's class "${bar.className}" is not the server's "${expected}"`);
      }
      const found = [...(await layoutProblems(frame)), ...barProblems(bar)];
      problems.push(
        ...found.map(
          (problem) =>
            `${content.id}, ${brand}, ${width} wide${open ? ", opened" : ""}: ${problem}`,
        ),
      );
    }
    await setDisclosures(frame, false);
  }
  return problems;
}

test.describe("the header's menu in the bar", () => {
  const ordinary = typicalCases.filter(
    (content) => content.props.menu.length >= 3 && content.props.menu.length <= 5,
  );
  for (const content of ordinary) {
    test(`sits in the bar at 1280 and 1440 on the test brand: ${content.layout}, "${content.props.name}", ${content.props.menu.length} links, ${content.props.action ? `"${content.props.action.label}"` : "no button"} (${content.id})`, async ({
      page,
    }) => {
      const frame = await openSample(page, {
        block: "header",
        layout: content.layout,
        content: content.props,
        brand: "standard",
        mode: "export",
      });
      for (const width of [1280, 1440]) {
        await atWidth(page, frame, width);
        const bar = await readBar(frame);
        expect(bar.folded, `${width} wide: the menu is folded`).toBe(false);
        expect(bar.links, `${width} wide`).toBe(content.props.menu.length);
        expect(barProblems(bar), `${width} wide`).toEqual([]);
        expect(await layoutProblems(frame), `${width} wide`).toEqual([]);
      }
    });
  }

  // The reviewers' contents, in groups so a browser page is opened once per group.
  const brands = full ? sampleBrands.map((entry) => entry.id) : ["standard"];
  const widths = full
    ? [320, 360, 390, 480, 600, 768, 800, 900, 1024, 1100, 1280, 1440, 1920]
    : [768, 900, 1024, 1280, 1440];
  const groupSize = 24;
  for (const brand of brands) {
    for (let start = 0; start < reviewerCases.length; start += groupSize) {
      const group = reviewerCases.slice(start, start + groupSize);
      test(`never wraps, overlaps or overflows, and agrees with the server, for the reviewers' contents ${start + 1} to ${start + group.length} on the ${brand} brand`, async ({
        page,
      }) => {
        test.setTimeout(full ? 600_000 : 120_000);
        const problems: string[] = [];
        for (const content of group) {
          problems.push(
            ...(await checkContent(page, content, brand, widths, { openThenWiden: full })),
          );
        }
        expect(problems).toEqual([]);
      });
    }
  }
});

test.describe("the header's longest contents on a phone", () => {
  // The reviewers' longest contents (60-letter names in words, eight 80-letter
  // links, a 20-letter menu word, an 80-letter button, emoji, a wide logo) at the
  // narrowest phone and a common one, closed and open, on the test brand and the
  // largest.
  const extremes = reviewerCases.filter((content) =>
    /^(?:max|maxW|maxJa|emoji80|one-short|wlogo)-/u.test(content.id),
  );
  for (const brand of ["standard", "largest"]) {
    test(`stays on the page with nothing clipped, overlapping or covered: ${brand} brand`, async ({
      page,
    }) => {
      const problems: string[] = [];
      for (const content of extremes) {
        problems.push(
          ...(await checkContent(page, content, brand, [320, 390], { openThenWiden: true })),
        );
      }
      expect(problems).toEqual([]);
    });
  }
});

test.describe("the header at desktop widths", () => {
  const header = siteCatalogue.block("header");
  if (!header) throw new Error("No header block");
  const samples = blockSamples(header);
  const sample = (layout: string, id: string) => {
    const found = samples.find((entry) => entry.layout === layout && entry.id === id);
    if (!found) throw new Error(`No sample ${layout}/${id}`);
    return found;
  };

  // The longest names in words (the catalogue's longest-words samples show a
  // logo): 60 letters of W, of Japanese, and of a long word, beside a 20-letter
  // menu word and an 80-letter button.
  for (const id of ["maxW-simple", "maxJa-simple", "max-simple"]) {
    const content = reviewerCases.find((entry) => entry.id === id);
    if (!content) throw new Error(`No content ${id}`);
    test(`keeps the name at least a third of the bar beside a folded menu, the other button moving below: ${id}, largest brand`, async ({
      page,
    }) => {
      const frame = await openSample(page, {
        block: "header",
        layout: "simple",
        content: content.props,
        brand: "largest",
        mode: "export",
      });
      for (const width of [768, 800, 900, 1024, 1440]) {
        await atWidth(page, frame, width);
        const bar = await readBar(frame);
        expect(bar.folded, `${width} wide`).toBe(true);
        expect(bar.name, `${width} wide: the name's width`).toBeGreaterThanOrEqual(
          bar.content * 0.33 - 1,
        );
        expect(await layoutProblems(frame), `${width} wide`).toEqual([]);
      }
    });
  }

  // From 48rem the simple layout gives the name a third of the row (`flex: 1 1
  // 33%`), so a long name wraps beside the folded menu's button instead of
  // pushing it to a row of its own; the other button, when it no longer fits,
  // moves to a row of its own at the end (`margin-inline-start: auto`).
  for (const brand of ["standard", "largest"]) {
    test(`keeps the menu button beside a long name and puts the other button at the end of its own row: ${brand} brand`, async ({
      page,
    }) => {
      const frame = await openSample(page, {
        block: "header",
        layout: "simple",
        content: {
          name: "W".repeat(60),
          menu: Array.from({ length: 8 }, () => ({
            label: "W".repeat(80),
            to: { kind: "url", href: "https://example.com" },
          })),
          menuButton: "Menu",
          action: { label: "W".repeat(40), to: { kind: "phone", number: "0113 496 0000" } },
        },
        brand,
        mode: "export",
      });
      for (const width of [768, 900, 1024, 1440]) {
        await atWidth(page, frame, width);
        const rows = await frame.evaluate(() => {
          const box = (selector: string) => {
            const found = document.querySelector(selector)?.getBoundingClientRect();
            if (!found) throw new Error(`No ${selector}`);
            return { top: found.top, bottom: found.bottom, right: found.right };
          };
          const inner = document.querySelector(".sb-header__inner");
          if (!inner) throw new Error("No bar");
          const end =
            inner.getBoundingClientRect().right - parseFloat(getComputedStyle(inner).paddingRight);
          return {
            home: box(".sb-header__home"),
            toggle: box(".sb-header__toggle"),
            action: box(".sb-header__action"),
            end,
          };
        });
        expect(
          rows.toggle.top < rows.home.bottom && rows.toggle.bottom > rows.home.top,
          `${width} wide: the menu button is on the name's row`,
        ).toBe(true);
        expect(
          rows.action.top,
          `${width} wide: the other button is below the name`,
        ).toBeGreaterThanOrEqual(rows.home.bottom - 1);
        expect(
          Math.abs(rows.action.right - rows.end),
          `${width} wide: the other button ends at the end of the bar`,
        ).toBeLessThanOrEqual(1);
        expect(await layoutProblems(frame), `${width} wide`).toEqual([]);
      }
    });
  }

  for (const layout of ["simple", "centred"]) {
    test(`opens its panel under the bar's content, not the screen's edge, where ::details-content is missing: ${layout}`, async ({
      page,
    }) => {
      const frame = await openSample(page, {
        block: "header",
        layout,
        sample: "full",
        brand: "standard",
        mode: "export",
      });
      // The fallback path: as a browser without ::details-content reads the stylesheet.
      await frame.evaluate(() => {
        const site = document.querySelector("style[data-site]");
        if (!site?.textContent) throw new Error("No site stylesheet");
        site.textContent = site.textContent
          .split("@supports selector(::details-content)")
          .join("@supports selector(::not-a-browser-feature)");
      });
      for (const width of [320, 390, 768, 900, 1440]) {
        await atWidth(page, frame, width);
        expect(await layoutProblems(frame), `${width} wide, closed`).toEqual([]);
        await setDisclosures(frame, true);
        await settle(page, frame);
        expect(await layoutProblems(frame), `${width} wide, open`).toEqual([]);
        if (width >= 768) {
          const edges = await frame.evaluate(() => {
            const inner = document.querySelector(".sb-header__inner");
            const panel = document.querySelector(".sb-header__menu");
            if (!inner || !panel) throw new Error("No bar or panel");
            const box = inner.getBoundingClientRect();
            const style = getComputedStyle(inner);
            const start = box.left + parseFloat(style.paddingLeft);
            const end = box.right - parseFloat(style.paddingRight);
            const drawn = panel.getBoundingClientRect();
            return {
              start,
              end,
              left: drawn.left,
              right: drawn.right,
              screen: document.documentElement.clientWidth,
            };
          });
          if (layout === "simple") {
            expect(
              Math.abs(edges.right - edges.end),
              `${width} wide: the panel's end`,
            ).toBeLessThanOrEqual(1);
          } else {
            expect(
              Math.abs(edges.left - edges.start - (edges.end - edges.right)),
              `${width} wide: the panel centred under the bar`,
            ).toBeLessThanOrEqual(1);
          }
          if (width === 1440) expect(edges.screen - edges.right).toBeGreaterThan(100);
        }
        await setDisclosures(frame, false);
      }
    });

    test(`moves an open menu into the bar when the screen widens: ${layout}`, async ({ page }) => {
      const frame = await openSample(page, {
        block: "header",
        layout,
        sample: "full",
        brand: "standard",
        mode: "export",
      });
      await atWidth(page, frame, 390);
      await setDisclosures(frame, true);
      await settle(page, frame);
      const from = layout === "simple" ? 1024 : 768;
      for (const width of [390, 768, 1024, 1440]) {
        await atWidth(page, frame, width);
        const bar = await readBar(frame);
        expect(bar.className).toBe(await serverClass(page));
        expect(await layoutProblems(frame), `${width} wide`).toEqual([]);
        if (width >= from) {
          expect(bar.folded, `${width} wide`).toBe(false);
          expect(barProblems(bar), `${width} wide`).toEqual([]);
        }
      }
    });
  }

  test("shows a logo still to add with all its words, on every brand", async ({ page }) => {
    for (const brand of sampleBrands.map((entry) => entry.id)) {
      const frame = await openSample(page, {
        block: "header",
        layout: "simple",
        sample: "example-a-logo-still-to-add-and-every-kind-of-link",
        brand,
        mode: "builder",
      });
      for (const width of [320, 1440]) {
        await atWidth(page, frame, width);
        expect(await layoutProblems(frame), `${brand}, ${width} wide`).toEqual([]);
      }
    }
  });

  // Component.tsx counts a logo still to add as 9rem wide when it works out
  // where the menu fits; the stylesheet must draw it that wide.
  test("draws a logo still to add as wide as the menu's fit estimate counts it, whatever its note", async ({
    page,
  }) => {
    const props = sample("simple", "example-a-logo-still-to-add-and-every-kind-of-link").props as {
      logo: { alt: string; wanted: string };
    };
    for (const layout of ["simple", "centred"]) {
      for (const wanted of ["W", "WMWWM".repeat(60)]) {
        const frame = await openSample(page, {
          block: "header",
          layout,
          content: { ...props, logo: { ...props.logo, wanted } },
          brand: "standard",
          mode: "builder",
        });
        await atWidth(page, frame, 1440);
        const sizes = await frame.evaluate(() => ({
          logo: document.querySelector(".sb-header__logo")?.getBoundingClientRect().width ?? 0,
          rem: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
        }));
        expect(sizes.logo, `${layout}, a note of ${wanted.length} letters`).toBeCloseTo(
          9 * sizes.rem,
          0,
        );
      }
    }
  });

  test("names its menu by the menu button's word, in any script", async ({ page }) => {
    for (const id of ["longest-japanese", "longest-mixed", "full"]) {
      const props = sample("centred", id).props as { menuButton: string };
      const frame = await openSample(page, {
        block: "header",
        layout: "centred",
        sample: id,
        brand: "standard",
        mode: "export",
      });
      await atWidth(page, frame, 390);
      await expect(
        frame.getByRole("navigation", { name: props.menuButton, exact: true }),
      ).toBeVisible();
    }
  });
});
