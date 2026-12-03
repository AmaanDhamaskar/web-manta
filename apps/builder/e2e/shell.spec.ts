import {
  describeViolations,
  expect,
  scanAccessibility,
  test,
  type Locator,
  type Page,
} from "./test";

// The workspace shell (M0-T07) on its developer page, /dev/ui/shell: the
// site's share of the width, folding the columns by keyboard, accessibility
// with and without scripts, the phone width and reduced motion. The shared
// fixture fails a test on any console error or page error.

const shellPage = "/dev/ui/shell";

/** Presses Tab until `target` has focus, so the page is crossed in tab order. */
async function tabTo(page: Page, target: Locator, maxPresses = 60): Promise<void> {
  for (let presses = 0; presses < maxPresses; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${target.toString()}`);
}

/** Waits until no transition or animation is running. */
async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== "running"),
  );
}

function shell(page: Page) {
  return {
    banner: page.getByRole("banner"),
    chat: page.getByRole("region", { name: "Chat" }),
    site: page.getByRole("main", { name: "Your site" }),
    details: page.getByRole("complementary", { name: "Details" }),
    chatButton: page.locator("[data-shell-toggle=chat]"),
    detailsButton: page.locator("[data-shell-toggle=details]"),
  };
}

async function width(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  return box?.width ?? 0;
}

/** Sideways overflow of the page, in pixels. */
async function overflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** Whether the element at the middle of `locator`'s box belongs to it (nothing covers it). */
async function uncovered(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return top !== null && element.contains(top);
  });
}

test.describe("the workspace shell", () => {
  for (const windowWidth of [1440, 1280]) {
    test(`at ${windowWidth} wide with both columns open, the site keeps at least 60% of the width`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: windowWidth, height: 900 });
      await page.goto(shellPage);
      const { chat, site, details, chatButton, detailsButton, banner } = shell(page);
      await expect(chatButton).toHaveAttribute("aria-expanded", "true");
      await expect(detailsButton).toHaveAttribute("aria-expanded", "true");
      await expect(chat).toBeVisible();
      await expect(details).toBeVisible();

      const share = (await width(site)) / windowWidth;
      test.info().annotations.push({
        type: "site share",
        description: `${windowWidth}px: ${(share * 100).toFixed(1)}%`,
      });
      expect(share).toBeGreaterThanOrEqual(0.6);
      // The columns sit beside the site, not over it, and the top bar runs across the window.
      const [chatBox, siteBox, detailsBox, bannerBox] = await Promise.all(
        [chat, site, details, banner].map((locator) => locator.boundingBox()),
      );
      expect(chatBox?.x).toBe(0);
      expect((chatBox?.x ?? 0) + (chatBox?.width ?? 0)).toBeLessThanOrEqual(siteBox?.x ?? 0);
      expect((siteBox?.x ?? 0) + (siteBox?.width ?? 0)).toBeLessThanOrEqual(detailsBox?.x ?? 0);
      expect(Math.round((detailsBox?.x ?? 0) + (detailsBox?.width ?? 0))).toBe(windowWidth);
      expect(bannerBox?.width).toBe(windowWidth);
      // The columns run the full height under the top bar.
      expect(Math.round((chatBox?.y ?? 0) + (chatBox?.height ?? 0))).toBe(900);
      expect(Math.round((detailsBox?.y ?? 0) + (detailsBox?.height ?? 0))).toBe(900);
    });
  }

  test("each column folds away and back by keyboard, saying so, and the site takes the room", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(shellPage);
    const { chat, site, details, chatButton, detailsButton } = shell(page);
    const before = await width(site);

    for (const [button, column, name] of [
      [chatButton, chat, "chat"],
      [detailsButton, details, "details"],
    ] as const) {
      const columnId = await column.getAttribute("id");
      await expect(button).toHaveAttribute("aria-controls", columnId ?? "");
      await tabTo(page, button);
      await expect(button).toHaveAccessibleName(`Hide ${name}`);
      await expect(button).toHaveAttribute("aria-expanded", "true");

      await page.keyboard.press("Enter");
      await expect(button).toHaveAttribute("aria-expanded", "false");
      await expect(button).toHaveAccessibleName(`Show ${name}`);
      await expect(button).toBeFocused();
      await expect(column).toBeHidden();
      await settle(page);
      expect(await width(site)).toBeGreaterThan(before + 200);

      await page.keyboard.press("Space");
      await expect(button).toHaveAttribute("aria-expanded", "true");
      await expect(button).toHaveAccessibleName(`Hide ${name}`);
      await expect(column).toBeVisible();
      await settle(page);
      expect(Math.round(await width(site))).toBe(Math.round(before));
    }
  });

  test("a folded column's controls are out of the tab order", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(shellPage);
    const { chat, chatButton } = shell(page);
    await tabTo(page, chatButton);
    await page.keyboard.press("Enter");
    await expect(chat).toBeHidden();
    // Hidden, the column is out of the accessibility tree, so find it by its marker.
    const folded = page.locator("[data-shell-column=chat]");
    for (let presses = 0; presses < 30; presses += 1) {
      await page.keyboard.press("Tab");
      const insideChat = await folded.evaluate((element) =>
        element.contains(document.activeElement),
      );
      expect(insideChat, `Tab ${presses + 1} reached the folded chat`).toBe(false);
    }
  });

  test("has no accessibility problems, with each column open or folded, at 1440 and 390 wide", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(shellPage);
    const { chat, details, chatButton, detailsButton } = shell(page);
    await expect(chat).toBeVisible();
    expect(describeViolations(await scanAccessibility(page)), "both open").toEqual([]);
    await chatButton.click();
    await expect(chat).toBeHidden();
    await settle(page);
    expect(describeViolations(await scanAccessibility(page)), "chat folded").toEqual([]);
    await detailsButton.click();
    await expect(details).toBeHidden();
    await settle(page);
    expect(describeViolations(await scanAccessibility(page)), "both folded").toEqual([]);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(shellPage);
    await expect(chat).toBeVisible();
    await settle(page);
    expect(describeViolations(await scanAccessibility(page)), "phone, chat open").toEqual([]);
    await detailsButton.click();
    await expect(details).toBeVisible();
    await settle(page);
    expect(describeViolations(await scanAccessibility(page)), "phone, details open").toEqual([]);
  });

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    test(`has no accessibility problems before any script runs, at ${viewport.width} wide`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.route("**/_next/static/**/*.js", (route) =>
        route.fulfill({ status: 200, contentType: "text/javascript", body: "" }),
      );
      await page.goto(shellPage);
      const { chat, site, chatButton } = shell(page);
      await expect(site).toBeVisible();
      await expect(chat).toBeVisible();
      // Not hydrated: the column button ignores a press.
      await chatButton.click();
      await page.waitForTimeout(300);
      await expect(chatButton).toHaveAttribute("aria-expanded", "true");
      await expect(chatButton).toHaveAccessibleName("Hide chat");
      expect(describeViolations(await scanAccessibility(page))).toEqual([]);
    });
  }

  test("at 390 wide nothing overflows sideways and every region can be reached, one layer at a time", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(shellPage);
    const { chat, site, details, chatButton, detailsButton } = shell(page);
    expect(await overflow(page)).toBe(0);

    // The chat opens over the site, inside the window, and its controls take focus.
    await expect(chat).toBeVisible();
    const chatBox = await chat.boundingBox();
    expect(chatBox?.x).toBe(0);
    expect(chatBox?.width).toBe(390);
    const describe = page.getByRole("textbox", { name: "Describe a change" });
    await tabTo(page, describe);
    await expect(describe).toBeInViewport();

    // The details: their button opens them and shuts the chat.
    await tabTo(page, detailsButton);
    await page.keyboard.press("Enter");
    await expect(details).toBeVisible();
    await expect(chat).toBeHidden();
    await expect(chatButton).toHaveAttribute("aria-expanded", "false");
    await settle(page);
    expect(await overflow(page)).toBe(0);
    const heading = page.getByRole("textbox", { name: "Heading" });
    await tabTo(page, heading);
    await expect(heading).toBeInViewport();
    expect(await uncovered(heading)).toBe(true);

    // With both shut, the site is uncovered.
    await tabTo(page, detailsButton);
    await page.keyboard.press("Enter");
    await expect(details).toBeHidden();
    await settle(page);
    expect(await uncovered(site)).toBe(true);
    expect(await overflow(page)).toBe(0);

    // The chat comes back by keyboard too.
    await tabTo(page, chatButton);
    await page.keyboard.press("Enter");
    await expect(chat).toBeVisible();
    await expect(details).toBeHidden();
    await settle(page);
    expect(await uncovered(describe)).toBe(true);
  });

  for (const windowWidth of [390, 1000]) {
    for (const layer of ["chat", "details"] as const) {
      test(`at ${windowWidth} wide with the ${layer} layer open, focus never goes under it`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: windowWidth, height: 844 });
        await page.goto(shellPage);
        const { chat, details, detailsButton } = shell(page);
        if (layer === "details") {
          await detailsButton.click();
          await expect(details).toBeVisible();
        }
        await expect(layer === "chat" ? chat : details).toBeVisible();
        await settle(page);
        const open = `[data-shell-column=${layer}]`;
        // The sample site holds a button and a frame with a button of its own,
        // as the site preview will; neither may take focus under the layer.
        await expect(
          page.getByRole("button", { name: "See the menu", includeHidden: true }),
        ).toHaveCount(1);
        await expect(page.locator("main iframe")).toHaveCount(1);

        const stops: string[] = [];
        for (let presses = 0; presses < 40; presses += 1) {
          await page.keyboard.press("Tab");
          const stop = await page.evaluate((layerSelector) => {
            const element = document.activeElement;
            if (!(element instanceof HTMLElement) || element === document.body) return null;
            const box = element.getBoundingClientRect();
            const top = document.elementFromPoint(
              box.left + box.width / 2,
              box.top + box.height / 2,
            );
            const layerBox = document.querySelector(layerSelector)?.getBoundingClientRect();
            const inLayer = Boolean(element.closest(layerSelector));
            const overlapsLayer =
              !inLayer &&
              layerBox !== undefined &&
              box.right > layerBox.left &&
              box.left < layerBox.right &&
              box.bottom > layerBox.top &&
              box.top < layerBox.bottom;
            return {
              name: `${element.tagName.toLowerCase()} ${element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 30) ?? ""}`,
              inBannerOrLayer: Boolean(element.closest("header")) || inLayer,
              uncovered: top !== null && (element === top || element.contains(top)),
              overlapsLayer,
            };
          }, open);
          if (stop === null) continue;
          stops.push(stop.name);
          expect(
            stop.inBannerOrLayer,
            `${stop.name} is outside the top bar and the open layer`,
          ).toBe(true);
          expect(stop.uncovered, `${stop.name} is covered`).toBe(true);
          expect(stop.overlapsLayer, `${stop.name} lies under the layer`).toBe(false);
        }
        expect(stops.length).toBeGreaterThan(4);
      });
    }
  }

  test("focus moves to a column's button when a resize hides the column, and Escape shuts a layer", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(shellPage);
    const { details, chat, chatButton, detailsButton } = shell(page);
    const heading = page.getByRole("textbox", { name: "Heading" });
    await tabTo(page, heading);
    // Narrower than a laptop: the chat layer is the one open, so the details hide.
    await page.setViewportSize({ width: 1000, height: 844 });
    await expect(details).toBeHidden();
    await expect(detailsButton).toBeFocused();

    // Escape in the open layer shuts it and puts focus on its button.
    const describe = page.getByRole("textbox", { name: "Describe a change" });
    await tabTo(page, describe);
    await page.keyboard.press("Escape");
    await expect(chat).toBeHidden();
    await expect(chatButton).toBeFocused();
    await expect(chatButton).toHaveAttribute("aria-expanded", "false");
    // A press on the part of the site a layer leaves uncovered shuts the layer.
    await chatButton.click();
    await expect(chat).toBeVisible();
    await expect(page.locator("main")).toHaveAttribute("inert");
    await page.mouse.click(800, 600);
    await expect(chat).toBeHidden();
    await expect(page.locator("main")).not.toHaveAttribute("inert");
    // Back at a laptop width the docked columns are as they were: both open.
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(chatButton).toHaveAttribute("aria-expanded", "true");
    await expect(detailsButton).toHaveAttribute("aria-expanded", "true");
  });

  test("a control's focus ring is never cut off by a folding group in the details column", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(shellPage);
    const details = page.locator("[data-shell-column=details]");
    const more = details.getByRole("button", { name: "More options" });
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await settle(page);
    // The first and the last control in each folding group's body.
    const controls = [
      details.getByRole("textbox", { name: "Heading" }),
      details.getByRole("radio", { name: "Left" }),
      details.getByRole("radio", { name: "Right" }),
      details.getByRole("switch", { name: "Show a button under the words" }),
    ];
    await page.locator("[data-shell-toggle=details]").focus();
    for (const control of controls) {
      if (
        (await control.getAttribute("role")) === "radio" &&
        (await control.textContent()) === "Right"
      ) {
        // Tab reaches the chosen option ("Left"); the arrow moves to the last one.
        await page.keyboard.press("ArrowRight");
      } else {
        await tabTo(page, control);
      }
      await expect(control).toBeFocused();
      const geometry = await control.evaluate((element) => {
        const style = getComputedStyle(element);
        const reach = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
        const box = element.getBoundingClientRect();
        const ring = {
          left: box.left - reach,
          right: box.right + reach,
          top: box.top - reach,
          bottom: box.bottom + reach,
        };
        // Every box between the control and the column that clips what it holds
        const clips: Array<{ left: number; right: number; top: number; bottom: number }> = [];
        for (let node = element.parentElement; node; node = node.parentElement) {
          const clipStyle = getComputedStyle(node);
          if (clipStyle.overflowX !== "visible" || clipStyle.overflowY !== "visible") {
            const outer = node.getBoundingClientRect();
            clips.push({
              left: outer.left + node.clientLeft,
              right: outer.left + node.clientLeft + node.clientWidth,
              top: outer.top + node.clientTop,
              bottom: outer.top + node.clientTop + node.clientHeight,
            });
          }
          if (node.matches("[data-shell-column]")) break;
        }
        return { outline: style.outlineStyle, ring, clips };
      });
      const name = control.toString();
      expect(geometry.outline, name).toBe("solid");
      expect(geometry.clips.length, name).toBeGreaterThan(0);
      for (const clip of geometry.clips) {
        expect(geometry.ring.top, `${name}: top`).toBeGreaterThanOrEqual(clip.top);
        expect(geometry.ring.bottom, `${name}: bottom`).toBeLessThanOrEqual(clip.bottom);
        expect(geometry.ring.left, `${name}: left`).toBeGreaterThanOrEqual(clip.left);
        expect(geometry.ring.right, `${name}: right`).toBeLessThanOrEqual(clip.right);
      }
    }
  });

  test("shows a visible focus ring on everything it can reach", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(shellPage);
    let seen = 0;
    for (let presses = 0; presses < 25; presses += 1) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const element = document.activeElement;
        if (!(element instanceof HTMLElement) || element === document.body) return null;
        // Focus inside the sample site's frame: the frame's own page draws that ring.
        if (element instanceof HTMLIFrameElement) return null;
        const style = getComputedStyle(element);
        return {
          name: element.getAttribute("aria-label") ?? element.textContent ?? "",
          outline: style.outlineStyle,
          width: parseFloat(style.outlineWidth),
        };
      });
      if (focused === null) continue;
      seen += 1;
      expect(focused.outline, `focus ring on ${focused.name}`).toBe("solid");
      expect(focused.width, `focus ring on ${focused.name}`).toBeGreaterThanOrEqual(2);
    }
    expect(seen).toBeGreaterThanOrEqual(12);
  });
});

// Records every transition and animation that starts on the page, with the
// property it moves, from before the page's own scripts run.
const recordMotion = () => {
  const records: Array<{ property: string; target: string }> = [];
  (window as unknown as { motionRecords: typeof records }).motionRecords = records;
  const describe = (target: EventTarget | null) =>
    target instanceof Element
      ? `${target.tagName.toLowerCase()}${target.getAttribute("aria-label") ? `[${target.getAttribute("aria-label")}]` : ""}`
      : "the document";
  document.addEventListener(
    "transitionrun",
    (event) => records.push({ property: event.propertyName, target: describe(event.target) }),
    true,
  );
  document.addEventListener(
    "animationstart",
    (event) =>
      records.push({
        property: `animation:${event.animationName}`,
        target: describe(event.target),
      }),
    true,
  );
};

const travelling =
  /^(?:transform|translate|scale|rotate|left|right|top|bottom|inset.*|margin.*|width|height|min-width|max-width|min-height|max-height|animation:.*)$/u;

async function operateColumns(page: Page): Promise<void> {
  const { chat, details, chatButton, detailsButton } = shell(page);
  for (const [button, column] of [
    [chatButton, chat],
    [detailsButton, details],
  ] as const) {
    await button.click();
    await expect(column).toBeHidden();
    await settle(page);
    await button.click();
    await expect(column).toBeVisible();
    await settle(page);
  }
  // The panels in the details column fold too.
  const words = page.getByRole("button", { name: "Words" });
  await words.click();
  await expect(words).toHaveAttribute("aria-expanded", "false");
  await settle(page);
  await words.click();
  await expect(words).toHaveAttribute("aria-expanded", "true");
  await settle(page);
}

async function motionRecords(page: Page) {
  return page.evaluate(
    () =>
      (window as unknown as { motionRecords: Array<{ property: string; target: string }> })
        .motionRecords,
  );
}

test.describe("the workspace shell with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("folding the columns and panels moves nothing, at 1440 and 390 wide", async ({ page }) => {
    await page.addInitScript(recordMotion);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(shellPage);
    await operateColumns(page);
    const wide = await motionRecords(page);
    expect(wide.filter((record) => travelling.test(record.property))).toEqual([]);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(shellPage);
    const { chat, details, detailsButton, chatButton } = shell(page);
    await detailsButton.click();
    await expect(details).toBeVisible();
    await settle(page);
    await chatButton.click();
    await expect(chat).toBeVisible();
    await settle(page);
    const narrow = await motionRecords(page);
    // The layers fade, so the recorder was listening.
    expect(narrow.some((record) => record.property === "opacity")).toBe(true);
    expect(narrow.filter((record) => travelling.test(record.property))).toEqual([]);
  });
});

test.describe("the workspace shell without reduced motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the docked columns ease their width, so the reduced-motion check can see travel", async ({
    page,
  }) => {
    await page.addInitScript(recordMotion);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(shellPage);
    await operateColumns(page);
    const properties = new Set((await motionRecords(page)).map((record) => record.property));
    expect(properties).toContain("width");
    expect(properties).toContain("height");
    expect(properties).toContain("rotate");
  });
});

/**
 * Presses the uncovered site at 1000px wide while a layer is open, on "See
 * the menu" or on the frame's "Book a table", with a mouse click or a touch
 * tap, and checks that only the press-catcher took the press.
 */
async function pressThroughLayer(
  page: Page,
  layer: "chat" | "details",
  target: "See the menu" | "Book a table",
  how: "mouse" | "touch",
): Promise<void> {
  await page.setViewportSize({ width: 1000, height: 844 });
  await page.goto(shellPage);
  const { chat, details, chatButton, detailsButton } = shell(page);
  if (layer === "details") {
    await detailsButton.click();
    await expect(details).toBeVisible();
  }
  const column = layer === "chat" ? chat : details;
  const button = layer === "chat" ? chatButton : detailsButton;
  await expect(column).toBeVisible();
  await settle(page);

  // Count every press the control receives, on the page or in the frame.
  const frameHandle = await page.locator("main iframe").elementHandle();
  const frame = await frameHandle?.contentFrame();
  if (!frame) throw new Error("No frame in the sample site");
  const owner = target === "Book a table" ? frame : page.mainFrame();
  const control = owner.getByRole("button", { name: target, includeHidden: true });
  await control.evaluate((element) => {
    const counts = { pointerdown: 0, mousedown: 0, mouseup: 0, click: 0, focus: 0 };
    (window as unknown as { pressCounts: typeof counts }).pressCounts = counts;
    for (const type of Object.keys(counts) as Array<keyof typeof counts>) {
      element.addEventListener(type, () => {
        counts[type] += 1;
      });
    }
  });
  const box = await control.boundingBox();
  if (!box) throw new Error(`No box for ${target}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  // The control is beside the layer, not under it: the press reaches the site area.
  const layerBox = await column.boundingBox();
  expect(x < (layerBox?.x ?? 0) || x > (layerBox?.x ?? 0) + (layerBox?.width ?? 0)).toBe(true);

  if (how === "mouse") await page.mouse.click(x, y);
  else await page.touchscreen.tap(x, y);

  await expect(column).toBeHidden();
  await expect(page.locator("[data-shell-press-catcher]")).toHaveCount(0);
  const counts = await control.evaluate(
    () => (window as unknown as { pressCounts: Record<string, number> }).pressCounts,
  );
  expect(counts, `${target} received part of the press`).toEqual({
    pointerdown: 0,
    mousedown: 0,
    mouseup: 0,
    click: 0,
    focus: 0,
  });
  await expect(button).toBeFocused();
  await expect(page.locator("main iframe")).not.toBeFocused();
}

for (const how of ["mouse", "touch"] as const) {
  test.describe(`a ${how} press on the site beside an open layer`, () => {
    test.use({ hasTouch: how === "touch" });

    for (const layer of ["chat", "details"] as const) {
      for (const target of ["See the menu", "Book a table"] as const) {
        test(`at 1000 wide with the ${layer} layer, on “${target}”, shuts the layer and activates nothing`, async ({
          page,
        }) => {
          await pressThroughLayer(page, layer, target, how);
        });
      }
    }
  });
}

test.describe("the workspace shell when a layer covers the site that holds focus", () => {
  for (const where of ["See the menu", "the site's frame"] as const) {
    test(`focus on ${where} at 1440, then a resize to 1000: focus goes to the chat button`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(shellPage);
      const { chat, chatButton } = shell(page);
      const target =
        where === "See the menu"
          ? page.getByRole("button", { name: "See the menu" })
          : page.locator("main iframe");
      await tabTo(page, target);
      if (where === "the site's frame") {
        // The frame is the page's active element while its own button has focus.
        const frame = await (await target.elementHandle())?.contentFrame();
        expect(await frame?.evaluate(() => document.activeElement?.textContent)).toBe(
          "Book a table",
        );
      }
      await page.setViewportSize({ width: 1000, height: 844 });
      await expect(chat).toBeVisible();
      await expect(chatButton).toBeFocused();
      // The next Tab moves on from the chat button to another top-bar control,
      // not to the page's start and not staying put.
      await page.keyboard.press("Tab");
      await expect
        .poll(() =>
          page.evaluate(() => {
            const active = document.activeElement;
            return (
              active !== null &&
              active.closest("header") !== null &&
              active.getAttribute("data-shell-toggle") !== "chat"
            );
          }),
        )
        .toBe(true);
    });
  }
});

test.describe("the workspace shell's regions keep their own stacking", () => {
  for (const [windowWidth, layer] of [
    [640, "chat"],
    [640, "details"],
    [1000, "chat"],
    [1000, "details"],
  ] as const) {
    test(`at ${windowWidth} wide with the ${layer} layer open, the site's high z-index and fixed elements stay under it`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: windowWidth, height: 844 });
      await page.goto(shellPage);
      const { chat, details, detailsButton } = shell(page);
      if (layer === "details") {
        await detailsButton.click();
        await expect(details).toBeVisible();
      }
      const column = layer === "chat" ? chat : details;
      await expect(column).toBeVisible();
      await settle(page);
      const layerBox = await column.boundingBox();
      if (!layerBox) throw new Error("No box for the layer");

      // A grid of points over the site's high z-index toolbar and over its
      // position: fixed element.
      const points: Array<{ x: number; y: number; inLayer: boolean }> = [];
      for (const testId of ["site-floating-toolbar", "site-fixed"]) {
        const box = await page.getByTestId(testId).boundingBox();
        if (!box) throw new Error(`No box for ${testId}`);
        const own: typeof points = [];
        for (const fx of [0.1, 0.3, 0.5, 0.7, 0.9]) {
          for (const fy of [0.25, 0.5, 0.75]) {
            const x = box.x + box.width * fx;
            const y = box.y + box.height * fy;
            const inLayer =
              x > layerBox.x &&
              x < layerBox.x + layerBox.width &&
              y > layerBox.y &&
              y < layerBox.y + layerBox.height;
            own.push({ x, y, inLayer });
          }
        }
        if (testId === "site-floating-toolbar") {
          // At 640 each layer overlaps the toolbar; at 1000 only the press-catcher covers it.
          expect(own.some((point) => point.inLayer)).toBe(windowWidth === 640);
        }
        points.push(...own);
      }

      const results = await page.evaluate(
        ({ points: probes, layerSelector }) => {
          const site = document.querySelector("main");
          if (!site) throw new Error("No site region");
          const describe = (element: Element | null) => {
            if (!element) return "nothing";
            if (element.closest(layerSelector)) return "layer";
            if (element.matches("[data-shell-press-catcher]")) return "press-catcher";
            if (site.contains(element)) return "site";
            return element.tagName.toLowerCase();
          };
          return probes.map(({ x, y }) => {
            // What a press there lands on (the site is inert, so it is never hit).
            const pressed = describe(document.elementFromPoint(x, y));
            // What is painted on top there: with the site made hit-testable for
            // this probe only, hit testing follows the painting order.
            site.removeAttribute("inert");
            const painted = describe(document.elementFromPoint(x, y));
            site.setAttribute("inert", "");
            return { pressed, painted };
          });
        },
        { points, layerSelector: `[data-shell-column=${layer}]` },
      );
      results.forEach((result, index) => {
        const expected = points[index]?.inLayer ? "layer" : "press-catcher";
        expect(result, `point ${index + 1}`).toEqual({ pressed: expected, painted: expected });
      });
    });
  }

  for (const windowWidth of [640, 1000, 1440]) {
    test(`at ${windowWidth} wide with no layer open, the site's toolbar shows and takes a press`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: windowWidth, height: 844 });
      await page.goto(shellPage);
      const { chat, chatButton } = shell(page);
      if (windowWidth < 1280) {
        await chatButton.click();
        await expect(chat).toBeHidden();
      }
      await expect(page.locator("main")).not.toHaveAttribute("inert");
      const move = page.getByRole("button", { name: "Move this section" });
      await expect(move).toBeVisible();
      await move.evaluate((element) => {
        (window as unknown as { moveClicks: number }).moveClicks = 0;
        element.addEventListener("click", () => {
          (window as unknown as { moveClicks: number }).moveClicks += 1;
        });
      });
      expect(await uncovered(move)).toBe(true);
      await move.click();
      expect(
        await page.evaluate(() => (window as unknown as { moveClicks: number }).moveClicks),
      ).toBe(1);
      await expect(move).toBeFocused();
    });
  }
});

test.describe("the workspace shell's columns are reachable the moment they open", () => {
  for (const windowWidth of [390, 1000]) {
    test(`at ${windowWidth} wide, Enter on “Show details” and Tab at once puts focus in the details layer`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: windowWidth, height: 844 });
      await page.goto(shellPage);
      const { detailsButton } = shell(page);
      await tabTo(page, detailsButton);
      await expect(detailsButton).toHaveAccessibleName("Show details");
      // No wait between the two keys.
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await expect
        .poll(() =>
          page.evaluate(
            () => document.activeElement?.closest("[data-shell-column=details]") !== null,
          ),
        )
        .toBe(true);
    });
  }

  // Tab from the chat button goes on through the top bar (the page's order),
  // so for both columns the same instant is checked directly as well: the
  // button is pressed and, in the same task (after React's microtask, before
  // any frame), a control in the opened column is given focus. A column still
  // hidden for its first frame refuses it.
  for (const windowWidth of [390, 1000, 1440]) {
    for (const which of ["chat", "details"] as const) {
      test(`at ${windowWidth} wide, the ${which} column takes focus in the same instant its button opens it`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: windowWidth, height: 844 });
        await page.goto(shellPage);
        const { chat, details, chatButton, detailsButton } = shell(page);
        const column = which === "chat" ? chat : details;
        const button = which === "chat" ? chatButton : detailsButton;
        // Shut it first where it starts open.
        if (await column.isVisible()) {
          await button.click();
          await expect(column).toBeHidden();
          await settle(page);
        }
        const tookFocus = await page.evaluate(async (name) => {
          const toggle = document.querySelector<HTMLElement>(`[data-shell-toggle=${name}]`);
          const control = document.querySelector<HTMLElement>(
            `[data-shell-column=${name}] textarea, [data-shell-column=${name}] input:not([type=hidden])`,
          );
          if (!toggle || !control) throw new Error("No button or control");
          toggle.click();
          // React applies the click's update in a microtask: wait for that,
          // still within the same task, before any frame is drawn.
          await new Promise<void>((resolve) => queueMicrotask(resolve));
          control.focus();
          return document.activeElement === control;
        }, which);
        expect(tookFocus).toBe(true);
        await expect(column).toBeVisible();
      });
    }
  }
});

test("a press that starts on the press-catcher and ends over the layer changes nothing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 844 });
  await page.goto(shellPage);
  const { chat } = shell(page);
  await expect(chat).toBeVisible();
  const describe = page.getByRole("textbox", { name: "Describe a change" });
  await describe.click();
  await expect(describe).toBeFocused();
  // Count clicks on what lies under the start and the end of the press.
  const heading = chat.getByRole("heading", { name: "Chat" });
  for (const target of [
    heading,
    page.getByRole("button", { name: "See the menu", includeHidden: true }),
  ]) {
    await target.evaluate((element) => {
      const counts = (window as unknown as { dragClicks?: number }).dragClicks ?? 0;
      (window as unknown as { dragClicks: number }).dragClicks = counts;
      element.addEventListener("click", () => {
        (window as unknown as { dragClicks: number }).dragClicks += 1;
      });
    });
  }
  const start = await page
    .getByRole("button", { name: "See the menu", includeHidden: true })
    .boundingBox();
  const end = await heading.boundingBox();
  if (!start || !end) throw new Error("No box");
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 5 });
  await page.mouse.up();

  await expect(chat).toBeVisible();
  await expect(page.locator("[data-shell-press-catcher]")).toHaveCount(1);
  await expect(describe).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as { dragClicks: number }).dragClicks)).toBe(
    0,
  );
});

test.describe("the workspace shell's docked regions contain fixed-position content", () => {
  for (const windowWidth of [1440, 1280]) {
    test(`at ${windowWidth} wide with both columns open, fixed elements stay in their own region`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: windowWidth, height: 900 });
      await page.goto(shellPage);
      const { chat, details } = shell(page);
      await expect(chat).toBeVisible();
      await expect(details).toBeVisible();
      await settle(page);
      const viewport = { width: windowWidth, height: 900 };

      // Where each fixed element would be if it were placed against the window,
      // and the neighbouring region it would then lie over.
      const cases = [
        {
          testId: "site-fixed",
          own: "main",
          neighbour: "[data-shell-column=chat]",
          // left-4 top-1/2, 160px wide
          rect: { left: 16, top: viewport.height / 2, width: 160 },
        },
        {
          testId: "details-fixed",
          own: "[data-shell-column=details]",
          neighbour: "main",
          // left-1/2 -translate-x-1/2 top-1/2, 160px wide
          rect: { left: viewport.width / 2 - 80, top: viewport.height / 2, width: 160 },
        },
      ] as const;

      for (const item of cases) {
        const element = page.getByTestId(item.testId);
        const box = await element.boundingBox();
        if (!box) throw new Error(`No box for ${item.testId}`);
        const points: Array<{ x: number; y: number }> = [];
        for (const fx of [0.1, 0.3, 0.5, 0.7, 0.9]) {
          for (const fy of [0.2, 0.5, 0.8]) {
            points.push({
              x: item.rect.left + item.rect.width * fx,
              y: item.rect.top + box.height * fy,
            });
          }
        }
        const results = await page.evaluate(
          ({ probes, neighbour, testId }) => {
            const region = document.querySelector(neighbour);
            if (!region) throw new Error(`No ${neighbour}`);
            const regionBox = region.getBoundingClientRect();
            return probes.map(({ x, y }) => {
              const top = document.elementFromPoint(x, y);
              return {
                insideNeighbour:
                  x > regionBox.left &&
                  x < regionBox.right &&
                  y > regionBox.top &&
                  y < regionBox.bottom,
                topInNeighbour: top !== null && region.contains(top),
                topIsFixed: top?.closest(`[data-testid=${testId}]`) !== null,
              };
            });
          },
          { probes: points, neighbour: item.neighbour, testId: item.testId },
        );
        // The window-placed position really lies over the neighbour ...
        expect(
          results.every((result) => result.insideNeighbour),
          item.testId,
        ).toBe(true);
        // ... and there the neighbour is on top and takes the press (at docked
        // widths nothing is inert, so hit testing follows the painting order).
        results.forEach((result, index) => {
          expect(result, `${item.testId}, point ${index + 1}`).toEqual({
            insideNeighbour: true,
            topInNeighbour: true,
            topIsFixed: false,
          });
        });

        // The fixed element is placed and clipped within its own region, shows and takes a press.
        const ownBox = await page.locator(item.own).first().boundingBox();
        if (!ownBox) throw new Error(`No box for ${item.own}`);
        expect(box.x).toBeGreaterThanOrEqual(ownBox.x);
        expect(box.x + box.width).toBeLessThanOrEqual(ownBox.x + ownBox.width + 0.5);
        const button = element.getByRole("button");
        await expect(button).toBeVisible();
        expect(await uncovered(button)).toBe(true);
        await button.evaluate((target) => {
          (window as unknown as { fixedClicks: number }).fixedClicks = 0;
          target.addEventListener("click", () => {
            (window as unknown as { fixedClicks: number }).fixedClicks += 1;
          });
        });
        await button.click();
        expect(
          await page.evaluate(() => (window as unknown as { fixedClicks: number }).fixedClicks),
        ).toBe(1);
      }
    });
  }
});
