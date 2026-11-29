import {
  describeViolations,
  expect,
  scanAccessibility,
  test,
  type Locator,
  type Page,
} from "./test";

// The interface parts gallery (M0-T05): accessibility, keyboard operation,
// reduced motion and the phone width. The shared fixture fails a test on any
// console error or page error.

/** Presses Tab until `target` has focus, so the page is crossed in tab order. */
async function tabTo(page: Page, target: Locator, maxPresses = 120): Promise<void> {
  for (let presses = 0; presses < maxPresses; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${target.toString()}`);
}

/** Waits until no transition or animation is running, so a scan sees popups at full opacity. */
async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== "running"),
  );
}

/** The node Chrome's accessibility tree has for the element matching `selector`. */
async function accessibilityNode(
  page: Page,
  selector: string,
): Promise<{ ignored: boolean; role?: { value?: unknown } }> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    const { nodes } = await cdp.send("Accessibility.getPartialAXTree", {
      nodeId,
      fetchRelatives: false,
    });
    const node = nodes[0];
    if (!node) throw new Error(`No accessibility node for ${selector}`);
    return node;
  } finally {
    await cdp.detach();
  }
}

/** The gallery section with this heading. */
function section(page: Page, id: string): Locator {
  return page.locator(`[data-gallery-section="${id}"]`);
}

/** A tooltip's words as shown on screen (copies hidden for screen readers are skipped). */
function shownText(page: Page, text: string): Locator {
  return page.getByText(text, { exact: true }).filter({ visible: true });
}

test.describe("the interface parts gallery", () => {
  test("has no accessibility problems at WCAG 2.2 AA, with and without its popups open", async ({
    page,
  }) => {
    await page.goto("/dev/ui");
    await expect(page.getByRole("heading", { level: 1, name: "Interface parts" })).toBeVisible();
    expect(describeViolations(await scanAccessibility(page))).toEqual([]);

    // A tooltip open
    await section(page, "buttons-with-only-an-icon").getByRole("button", { name: "Undo" }).focus();
    await expect(shownText(page, "Undo")).toBeVisible();
    await settle(page);
    expect(describeViolations(await scanAccessibility(page))).toEqual([]);

    // The select's list open
    await page.getByRole("combobox", { name: "Page", exact: true }).click();
    await expect(page.getByRole("listbox")).toBeVisible();
    await settle(page);
    expect(describeViolations(await scanAccessibility(page))).toEqual([]);
  });

  test("has no accessibility problems before any script runs (the server-rendered page)", async ({
    page,
  }) => {
    // Serve every script of the app empty, so the page is never hydrated: what a
    // person meets before hydration, or when the scripts fail to load.
    await page.route("**/_next/static/**/*.js", (route) =>
      route.fulfill({ status: 200, contentType: "text/javascript", body: "" }),
    );
    await page.goto("/dev/ui");
    await expect(page.getByRole("heading", { level: 1, name: "Interface parts" })).toBeVisible();

    // Not hydrated: a switch and a Segmented option ignore a click.
    const firstSwitch = page.locator("[role=switch]").first();
    await firstSwitch.click();
    const mobile = page.locator("[role=radio]", { hasText: "Mobile" });
    await mobile.click();
    await page.waitForTimeout(300);
    await expect(firstSwitch).toHaveAttribute("aria-checked", "false");
    await expect(mobile).toHaveAttribute("aria-checked", "false");

    expect(describeViolations(await scanAccessibility(page))).toEqual([]);
  });

  test("every part can be reached and operated with the keyboard alone", async ({ page }) => {
    await page.goto("/dev/ui");
    const buttons = section(page, "buttons");
    const buttonsLog = page.getByTestId("buttons-log");

    // Buttons: each variant runs its action on Enter or Space.
    const build = buttons.getByRole("button").first();
    await tabTo(page, build);
    await expect(build).toHaveAccessibleName("Build my site");
    await page.keyboard.press("Enter");
    await expect(buttonsLog).toHaveText("Last pressed: Build my site (1 press so far).");
    // Loading: the words change in place, the button keeps focus and ignores a second press.
    await expect(build).toHaveAccessibleName("Building your site");
    await expect(build).toHaveAttribute("aria-busy", "true");
    await expect(build).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    await expect(buttonsLog).toHaveText("Last pressed: Build my site (1 press so far).");
    await expect(build).toHaveAccessibleName("Build my site");

    const presses: Array<[name: string, key: string]> = [
      ["Check my site", "Space"],
      ["Delete page", "Enter"],
      ["Use this layout", "Enter"],
      ["Keep the old one", "Space"],
      ["Remove section", "Enter"],
    ];
    for (const [index, [name, key]] of presses.entries()) {
      const button = buttons.getByRole("button", { name, exact: true }).first();
      await tabTo(page, button);
      await page.keyboard.press(key);
      await expect(buttonsLog).toHaveText(`Last pressed: ${name} (${index + 2} presses so far).`);
    }

    // Working buttons and the button that is off with a reason are reached but do nothing.
    const quietPresses = "Last pressed: Remove section (6 presses so far).";
    for (const name of ["Building your site", "Checking your site"]) {
      const busy = buttons.getByRole("button", { name, exact: true });
      await page.keyboard.press("Tab");
      await expect(busy).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(buttonsLog).toHaveText(quietPresses);
    }
    // "Rename page" is off without a reason, so Tab passes it.
    const download = buttons.getByRole("button", { name: "Download your site" });
    await page.keyboard.press("Tab");
    await expect(download).toBeFocused();
    await expect(shownText(page, "Build your site first, then you can download it.")).toBeVisible();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    await expect(buttonsLog).toHaveText(quietPresses);

    // Icon buttons: the words show on focus; the one that is off says why and does nothing.
    const iconLog = page.getByTestId("icon-buttons-log");
    const iconButtons = section(page, "buttons-with-only-an-icon");
    for (const [index, name] of ["Undo", "More options"].entries()) {
      const button = iconButtons.getByRole("button", { name });
      await tabTo(page, button);
      await expect(shownText(page, name)).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(iconLog).toHaveText(
        `Last pressed: ${name} (${index + 1} ${index === 0 ? "press" : "presses"} so far).`,
      );
    }
    await tabTo(page, iconButtons.getByRole("button", { name: "Redo" }));
    await expect(shownText(page, "Nothing to redo yet.")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(iconLog).toHaveText("Last pressed: More options (2 presses so far).");

    // A tooltip on its own: shows on focus; the button under it still works.
    const hinted = section(page, "hints").getByRole("button", { name: "Check my site" });
    await tabTo(page, hinted);
    await expect(
      shownText(
        page,
        "Looks for missing picture descriptions, broken links and hard-to-read text.",
      ),
    ).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(buttonsLog).toHaveText("Last pressed: Check my site (7 presses so far).");

    // Text boxes: typing goes in; the error clears when the field is filled.
    const pageName = page.getByRole("textbox", { name: "Page name", exact: true });
    await tabTo(page, pageName);
    await page.keyboard.press("End");
    await page.keyboard.type(" and team");
    await expect(pageName).toHaveValue("About us and team");

    const hours = page.getByRole("textbox", { name: "Opening hours" });
    await tabTo(page, hours);
    await page.keyboard.type("Every day, 8 to 4");
    await expect(hours).toHaveValue("Every day, 8 to 4");

    const newPage = page.getByRole("textbox", { name: "New page name" });
    await tabTo(page, newPage);
    await expect(newPage).toHaveAttribute("aria-invalid", "true");
    await expect(newPage).toHaveAccessibleDescription(
      "Give the page a name, so people can find it in the menu.",
    );
    await page.keyboard.type("Find us");
    await expect(newPage).not.toHaveAttribute("aria-invalid");
    await expect(
      page.getByText("Give the page a name, so people can find it in the menu."),
    ).toHaveCount(0);

    for (const name of ["Describe your business", "What should change?"]) {
      const area = page.getByRole("textbox", { name });
      await tabTo(page, area);
      await page.keyboard.type("Make the welcome shorter.");
      await expect(area).toHaveValue("Make the welcome shorter.");
    }

    // Lists: open with the keyboard, choose with the arrows and Enter.
    const pageSelect = page.getByRole("combobox", { name: "Page", exact: true });
    await tabTo(page, pageSelect);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    // The library marks an item before it moves focus onto it; a key sent in
    // between starts from the wrong place, so wait for the item's focus.
    await expect(page.getByRole("option", { name: "Home" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(pageSelect).not.toHaveText("Choose a page");
    await expect(pageSelect).toBeFocused();

    const linkSelect = page.getByRole("combobox", { name: "Link goes to" });
    await tabTo(page, linkSelect);
    await page.keyboard.press("Space");
    await expect(page.getByRole("listbox")).toBeVisible();
    // The list opens on the chosen item; the arrow then moves one item on.
    // The library sets data-highlighted a few milliseconds before it moves
    // focus onto the item, so wait for the item's focus before the next key.
    const pointedAt = page.locator("[role=option][data-highlighted]");
    await expect(pointedAt).toHaveText("Menu");
    await expect(page.getByRole("option", { name: "Menu" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(pointedAt).toHaveText("Find us");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(linkSelect).toHaveText("Find us");

    // Switches: Space flips them.
    for (const [name, after] of [
      ["Show opening hours", "true"],
      ["Show a map", "false"],
    ] as const) {
      const control = page.getByRole("switch", { name });
      await tabTo(page, control);
      await page.keyboard.press("Space");
      await expect(control).toHaveAttribute("aria-checked", after);
    }

    // One of a few: Tab reaches the chosen option, the arrows move the choice.
    for (const [from, to] of [
      ["Desktop", "Mobile"],
      ["Modern", "Friendly"],
    ] as const) {
      const option = page.getByRole("radio", { name: from });
      await tabTo(page, option);
      await expect(option).toHaveAttribute("aria-checked", "true");
      await page.keyboard.press("ArrowRight");
      await expect(page.getByRole("radio", { name: to })).toHaveAttribute("aria-checked", "true");
      await expect(page.getByRole("radio", { name: to })).toBeFocused();
    }

    // Tabs: the arrows move between tabs, Enter shows one.
    await tabTo(page, page.getByRole("tab", { name: "Content" }));
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Layout" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("tab", { name: "Layout" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("tabpanel")).toHaveCount(1);
    await expect(page.getByRole("tabpanel", { name: "Layout" })).toHaveText(
      "How the section is arranged: pictures beside the words, or above them.",
    );

    // Progress: the words change as the work does.
    const next = section(page, "progress").getByRole("button", { name: "Next step" });
    await tabTo(page, next);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").first()).toContainText("Planning your pages");
    await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
  });

  test("shows a visible focus ring on every part it can reach", async ({ page }) => {
    await page.goto("/dev/ui");
    const seen = new Set<string>();
    for (let presses = 0; presses < 60; presses += 1) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const element = document.activeElement;
        if (!(element instanceof HTMLElement) || element === document.body) return null;
        const style = getComputedStyle(element);
        return {
          name:
            element.getAttribute("aria-label") ??
            (element.textContent || element.getAttribute("placeholder") || element.id),
          outline: style.outlineStyle,
          width: parseFloat(style.outlineWidth),
        };
      });
      if (focused === null) continue;
      seen.add(focused.name);
      expect(focused.outline, `focus ring on ${focused.name}`).toBe("solid");
      expect(focused.width, `focus ring on ${focused.name}`).toBeGreaterThanOrEqual(2);
    }
    expect(seen.size).toBeGreaterThanOrEqual(15);
  });

  test("an error appears inside a live region that was in the accessibility tree before it", async ({
    page,
  }) => {
    await page.goto("/dev/ui");
    const field = page.getByRole("textbox", { name: "New page name" });
    const error = "Give the page a name, so people can find it in the menu.";
    await field.fill("Find us");
    await expect(page.getByText(error)).toHaveCount(0);

    // Mark the field's (now empty) message region, so the same element can be found again.
    await field.evaluate((input) => {
      const region = input.parentElement?.querySelector("[data-field-messages]");
      if (!region) throw new Error("The field has no message region");
      region.id = "probe-region";
    });
    const region = page.locator("#probe-region");
    await expect(region).toBeEmpty();
    await expect(region).toHaveAttribute("aria-live", "polite");
    const before = await accessibilityNode(page, "#probe-region");
    expect(before.ignored, "the empty live region is in the accessibility tree").toBe(false);

    await field.fill("");
    await expect(region.getByText(error)).toBeVisible();
    await expect(field).toHaveAttribute("aria-invalid", "true");
  });

  test("the item pointed at in an open list stands out at 3:1 or more", async ({ page }) => {
    await page.goto("/dev/ui");
    const trigger = page.getByRole("combobox", { name: "Link goes to" });
    await tabTo(page, trigger);
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("listbox")).toBeVisible();
    // Wait for focus on the chosen item, not only its highlight (set a moment earlier).
    await expect(page.getByRole("option", { name: "Menu" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    const highlighted = page.locator("[role=option][data-highlighted]");
    await expect(highlighted).toHaveCount(1);
    await expect(highlighted).toHaveText("Find us");
    await settle(page);

    const measured = await highlighted.evaluate((option) => {
      const parse = (value: string) => {
        const parts = /rgba?\(([^)]+)\)/u
          .exec(value)?.[1]
          ?.split(/[\s,/]+/u)
          .filter(Boolean);
        if (!parts) throw new Error(`Cannot read ${value}`);
        const [r, g, b, a] = parts.map(Number);
        return { r: r ?? 0, g: g ?? 0, b: b ?? 0, a: a ?? 1 };
      };
      const luminance = ({ r, g, b }: { r: number; g: number; b: number }) => {
        const channel = (value: number) => {
          const v = value / 255;
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      };
      // The popup's own fill: the nearest ancestor with an opaque background.
      let popup = option.parentElement;
      while (popup && parse(getComputedStyle(popup).backgroundColor).a < 1)
        popup = popup.parentElement;
      if (!popup) throw new Error("No popup background");
      const ground = parse(getComputedStyle(popup).backgroundColor);
      const fill = parse(getComputedStyle(option).backgroundColor);
      const mixed = {
        r: fill.r * fill.a + ground.r * (1 - fill.a),
        g: fill.g * fill.a + ground.g * (1 - fill.a),
        b: fill.b * fill.a + ground.b * (1 - fill.a),
      };
      const words = parse(getComputedStyle(option).color);
      const ratio = (one: number, two: number) =>
        (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
      return {
        againstPopup: ratio(luminance(mixed), luminance(ground)),
        words: ratio(luminance(words), luminance(mixed)),
      };
    });
    expect(measured.againstPopup).toBeGreaterThanOrEqual(3);
    expect(measured.words).toBeGreaterThanOrEqual(4.5);
  });

  test("a tab's focus ring is never clipped and never reaches the line under the tabs", async ({
    page,
  }) => {
    await page.goto("/dev/ui");
    const first = page.getByRole("tab", { name: "Content" });
    await tabTo(page, first);
    for (const tab of [first, page.getByRole("tab", { name: "Style" })]) {
      if (tab !== first) {
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowRight");
      }
      await expect(tab).toBeFocused();
      const geometry = await tab.evaluate((element) => {
        const style = getComputedStyle(element);
        const reach = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
        const box = element.getBoundingClientRect();
        let clip = element.parentElement;
        while (clip) {
          const clipStyle = getComputedStyle(clip);
          if (clipStyle.overflowX !== "visible" || clipStyle.overflowY !== "visible") break;
          clip = clip.parentElement;
        }
        if (!clip) throw new Error("No clipping ancestor");
        const outer = clip.getBoundingClientRect();
        const line = getComputedStyle(element, "::after");
        return {
          outline: style.outlineStyle,
          ring: {
            left: box.left - reach,
            right: box.right + reach,
            top: box.top - reach,
            bottom: box.bottom + reach,
          },
          clip: {
            left: outer.left + clip.clientLeft,
            right: outer.left + clip.clientLeft + clip.clientWidth,
            top: outer.top + clip.clientTop,
            bottom: outer.top + clip.clientTop + clip.clientHeight,
          },
          lineTop: box.bottom - parseFloat(line.bottom) - parseFloat(line.height),
        };
      });
      expect(geometry.outline).toBe("solid");
      expect(geometry.ring.left).toBeGreaterThanOrEqual(geometry.clip.left);
      expect(geometry.ring.right).toBeLessThanOrEqual(geometry.clip.right);
      expect(geometry.ring.top).toBeGreaterThanOrEqual(geometry.clip.top);
      expect(geometry.ring.bottom).toBeLessThanOrEqual(geometry.clip.bottom);
      expect(geometry.ring.bottom).toBeLessThanOrEqual(geometry.lineTop);
    }
  });

  test("fits a phone without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dev/ui");
    await expect(page.getByRole("heading", { level: 1, name: "Interface parts" })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    // No part runs past its card.
    const outside = await page.evaluate(() =>
      Array.from(document.querySelectorAll("[data-gallery-section]")).flatMap((card) => {
        const box = card.getBoundingClientRect();
        return Array.from(card.querySelectorAll("button, input, textarea, [role]"))
          .filter((element) => {
            // Visually hidden helpers (Base UI's form inputs) are clipped to nothing.
            if (getComputedStyle(element).clipPath !== "none") return false;
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && (rect.left < box.left || rect.right > box.right);
          })
          .map((element) => element.outerHTML.slice(0, 80));
      }),
    );
    expect(outside).toEqual([]);
  });
});

// Records every transition and animation that starts on the page, with the
// properties it moves, from before the page's own scripts run.
const recordMotion = () => {
  const records: Array<{ property: string; target: string }> = [];
  (window as unknown as { motionRecords: typeof records }).motionRecords = records;
  const describe = (target: EventTarget | null) =>
    target instanceof Element
      ? `${target.tagName.toLowerCase()}${target.getAttribute("role") ? `[role=${target.getAttribute("role")}]` : ""}.${String(target.className).slice(0, 60)}`
      : "the document";
  document.addEventListener(
    "transitionrun",
    (event) => records.push({ property: event.propertyName, target: describe(event.target) }),
    true,
  );
  document.addEventListener(
    "animationstart",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const animations = target ? target.getAnimations() : [];
      for (const animation of animations) {
        if (
          !(animation instanceof CSSAnimation) ||
          animation.animationName !== event.animationName
        ) {
          continue;
        }
        const keyframes =
          animation.effect instanceof KeyframeEffect ? animation.effect.getKeyframes() : [];
        for (const keyframe of keyframes) {
          for (const property of Object.keys(keyframe)) {
            if (["offset", "computedOffset", "easing", "composite"].includes(property)) continue;
            records.push({ property, target: describe(target) });
          }
        }
      }
    },
    true,
  );
};

/** Properties that move or resize an element: none may animate under reduced motion. */
const travelling =
  /^(?:transform|translate|scale|rotate|left|right|top|bottom|inset.*|margin.*|width|height|min-width|max-width|min-height|max-height)$/u;

async function operateMovingParts(page: Page): Promise<void> {
  // The Segmented choice
  await page.getByRole("radio", { name: "Mobile" }).click();
  await page.getByRole("radio", { name: "Classic" }).click();
  // The Button's loading change
  await section(page, "buttons").getByRole("button", { name: "Build my site" }).first().click();
  await expect(page.getByRole("button", { name: "Building your site" })).toHaveCount(2);
  // A tooltip
  await section(page, "buttons-with-only-an-icon").getByRole("button", { name: "Undo" }).hover();
  await expect(shownText(page, "Undo")).toBeVisible();
  // The select's list
  await page.getByRole("combobox", { name: "Page", exact: true }).click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.getByRole("option", { name: "Menu" }).click();
  // The switch, the tabs and the progress words
  await page.getByRole("switch", { name: "Show opening hours" }).click();
  await page.getByRole("tab", { name: "Style" }).click();
  await section(page, "progress").getByRole("button", { name: "Next step" }).click();
  // Let anything that started finish and report
  await page.waitForTimeout(600);
}

async function motionRecords(page: Page) {
  return page.evaluate(
    () =>
      (window as unknown as { motionRecords: Array<{ property: string; target: string }> })
        .motionRecords,
  );
}

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("operating the moving parts starts no animation of position or size", async ({ page }) => {
    await page.addInitScript(recordMotion);
    await page.goto("/dev/ui");
    await operateMovingParts(page);

    const records = await motionRecords(page);
    // Something did change (fades and colour), so the recorder was listening.
    expect(records.length).toBeGreaterThan(0);
    expect(records.filter((record) => travelling.test(record.property))).toEqual([]);
  });
});

test.describe("without reduced motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the same parts do travel, so the reduced-motion check can see travel", async ({ page }) => {
    await page.addInitScript(recordMotion);
    await page.goto("/dev/ui");
    await operateMovingParts(page);

    const moved = (await motionRecords(page)).filter((record) => travelling.test(record.property));
    const properties = new Set(moved.map((record) => record.property));
    // The Segmented thumb and the tab line travel; the button's width eases.
    expect(properties).toContain("translate");
    expect(properties).toContain("width");
  });
});

test("the Stageshow check page renders on the shared tokens with no console warnings", async ({
  page,
}) => {
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "warning") warnings.push(message.text());
  });
  await page.goto("/dev/stageshow");
  await expect(page.getByTestId("stageshow-window")).toBeVisible();
  // The kit reads the builder's tokens, mapped by src/ui/stageshow-look.css.
  const stage = page.locator(".ss-stage");
  const mapped = await stage.evaluate((element) => {
    const kit = getComputedStyle(element);
    const builder = getComputedStyle(document.documentElement);
    return ["surface", "text-strong", "accent", "radius-md", "control", "font"].map((token) => [
      kit.getPropertyValue(`--ss-${token}`).trim(),
      builder.getPropertyValue(`--ui-${token}`).trim(),
    ]);
  });
  for (const [kit, builder] of mapped) {
    expect(builder).not.toBe("");
    expect(kit).toBe(builder);
  }
  // The builder's base styles reach the page itself: no browser margin on the body.
  await expect(page.locator("body")).toHaveCSS("margin", "0px");
  await page.waitForTimeout(300);
  expect(warnings).toEqual([]);
});
