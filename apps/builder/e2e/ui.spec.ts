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
async function tabTo(page: Page, target: Locator, maxPresses = 250): Promise<void> {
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

/** Waits until keyboard focus is on `container` or inside it. */
async function expectFocusWithin(container: Locator): Promise<void> {
  await expect
    .poll(() => container.evaluate((element) => element.contains(document.activeElement)), {
      message: `focus inside ${container.toString()}`,
    })
    .toBe(true);
}

/**
 * Presses `key` once for each control in `expected`, inside an open dialog,
 * and checks that focus lands on that control and so stays inside the dialog.
 */
async function tabAround(
  page: Page,
  dialog: Locator,
  expected: readonly Locator[],
  key = "Tab",
): Promise<void> {
  for (const control of expected) {
    await page.keyboard.press(key);
    await expect(control).toBeFocused();
    await expectFocusWithin(dialog);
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
    await page.getByRole("option", { name: "Home" }).click();
    await expect(page.getByRole("listbox")).toHaveCount(0);

    // Each overlay open in turn: it opens, the page settles, the scan runs,
    // then the overlay closes once focus is where Escape acts.
    const overlays: Array<{
      name: string;
      open: () => Promise<void>;
      popup: Locator;
      focused: Locator;
    }> = [
      {
        name: "a dialog",
        open: () => page.getByRole("button", { name: "Change page name" }).click(),
        popup: page.getByRole("dialog", { name: "Change page name" }),
        focused: page.getByRole("textbox", { name: "Name in the menu" }),
      },
      {
        name: "a confirming dialog",
        open: () => page.getByRole("button", { name: "Delete the About us page" }).click(),
        popup: page.getByRole("alertdialog", { name: "Delete the About us page?" }),
        focused: page.getByRole("button", { name: "Keep the page" }),
      },
      {
        name: "a menu",
        open: () => page.getByRole("button", { name: "Page options" }).click(),
        popup: page.getByRole("menu"),
        focused: page.getByRole("menu"),
      },
      {
        name: "a popover",
        open: () => page.getByRole("button", { name: "Change link" }).click(),
        popup: page.getByRole("dialog", { name: "Link" }),
        focused: page.getByRole("textbox", { name: "Goes to" }),
      },
    ];
    for (const overlay of overlays) {
      await overlay.open();
      await expect(overlay.popup).toBeVisible();
      await settle(page);
      expect(describeViolations(await scanAccessibility(page)), overlay.name).toEqual([]);
      await expectFocusWithin(overlay.focused);
      await page.keyboard.press("Escape");
      await expect(overlay.popup).toHaveCount(0);
    }

    // A message showing, with its action
    await page.getByRole("button", { name: "Remove opening hours" }).click();
    const message = page.getByRole("region", { name: "Messages", exact: true }).getByRole("dialog");
    await expect(message).toHaveText(/Opening hours removed\./u);
    await settle(page);
    expect(describeViolations(await scanAccessibility(page)), "a message").toEqual([]);
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(message).toHaveCount(0);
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
    // The default Tabs example (the one in the short scrolling box has its own panel).
    await expect(
      page.locator("[role=tabpanel]:not([data-testid=tabs-scroll-box] [role=tabpanel])"),
    ).toHaveCount(1);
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
        // Focus inside the workspace layout's frame: that page's own spec checks its rings.
        if (element instanceof HTMLIFrameElement) return null;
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

  test("panels, dialogs, menus, popovers and messages can be operated with the keyboard alone", async ({
    page,
  }) => {
    await page.goto("/dev/ui");
    const log = page.getByTestId("overlays-log");

    // Panels: a fold control opens and shuts its body with Enter and Space, and says so.
    const layout = page.getByRole("button", { name: "Layout", exact: true });
    await tabTo(page, layout);
    await expect(layout).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Enter");
    await expect(layout).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("radiogroup", { name: "Picture position" })).toBeHidden();
    await page.keyboard.press("Space");
    await expect(layout).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("radiogroup", { name: "Picture position" })).toBeVisible();

    const folded = page.getByRole("button", { name: "More settings" });
    await tabTo(page, folded);
    await page.keyboard.press("Enter");
    await expect(folded).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("switch", { name: "Show a button under the words" })).toBeFocused();

    await tabTo(page, page.getByRole("button", { name: "Add a step" }));
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("steps-list").getByRole("listitem")).toHaveCount(3);

    // A dialog: focus moves in, Tab and Shift+Tab stay inside, Escape closes
    // and focus returns to the button that opened it.
    const rename = page.getByRole("button", { name: "Change page name" });
    const renameDialog = page.getByRole("dialog", { name: "Change page name" });
    const nameField = page.getByRole("textbox", { name: "Name in the menu" });
    await tabTo(page, rename);
    await page.keyboard.press("Enter");
    await expect(nameField).toBeFocused();
    const cancel = renameDialog.getByRole("button", { name: "Cancel" });
    const save = renameDialog.getByRole("button", { name: "Save name" });
    const close = renameDialog.getByRole("button", { name: "Close" });
    // Past the last control Tab wraps to the first; Shift+Tab wraps back.
    await tabAround(page, renameDialog, [cancel, save, close, nameField, cancel]);
    await tabAround(page, renameDialog, [nameField, close, save], "Shift+Tab");
    await page.keyboard.press("Escape");
    await expect(renameDialog).toHaveCount(0);
    await expect(rename).toBeFocused();
    // Its main action runs, closes it and returns focus too.
    await page.keyboard.press("Enter");
    await expect(nameField).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.type(" and team");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Save name" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(renameDialog).toHaveCount(0);
    await expect(log).toHaveText("Last done: Saved the page name “About us and team”.");
    await expect(rename).toBeFocused();

    // A confirming dialog: focus starts on the safe choice and stays between the two.
    const remove = page.getByRole("button", { name: "Delete the About us page" });
    const confirm = page.getByRole("alertdialog", { name: "Delete the About us page?" });
    await tabTo(page, remove);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Keep the page" })).toBeFocused();
    await tabAround(page, confirm, [
      confirm.getByRole("button", { name: "Delete page" }),
      confirm.getByRole("button", { name: "Keep the page" }),
    ]);
    await page.keyboard.press("Escape");
    await expect(confirm).toHaveCount(0);
    await expect(remove).toBeFocused();
    await expect(log).toHaveText("Last done: Saved the page name “About us and team”.");
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Keep the page" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Delete page" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(confirm).toHaveCount(0);
    await expect(log).toHaveText("Last done: Deleted the About us page.");
    await expect(remove).toBeFocused();

    // A menu: the arrows move through it (the item that is off is reached and
    // read, and does nothing), Escape closes it, focus returns to its trigger.
    const options = page.getByRole("button", { name: "Page options" });
    const menu = page.getByRole("menu");
    await tabTo(page, options);
    await page.keyboard.press("Enter");
    const copy = page.getByRole("menuitem", { name: "Make a copy" });
    const moveUp = page.getByRole("menuitem", { name: "Move up It’s already the first page." });
    const deletePage = page.getByRole("menuitem", { name: "Delete page" });
    await expect(copy).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(moveUp).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(menu).toBeVisible();
    await expect(log).toHaveText("Last done: Deleted the About us page.");
    await page.keyboard.press("ArrowDown");
    await expect(deletePage).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(options).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(copy).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(menu).toHaveCount(0);
    await expect(log).toHaveText("Last done: Make a copy.");
    await expect(options).toBeFocused();

    const add = page.getByRole("button", { name: "Add a section" });
    await tabTo(page, add);
    await page.keyboard.press("Space");
    await expect(page.getByRole("menuitem", { name: "Welcome banner" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "Opening hours" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "Map" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(log).toHaveText("Last done: Add a section: Map.");
    await expect(add).toBeFocused();

    // A popover: focus moves to its control; Escape closes it and returns focus.
    const changeLink = page.getByRole("button", { name: "Change link" });
    const linkPopover = page.getByRole("dialog", { name: "Link" });
    const goesTo = page.getByRole("textbox", { name: "Goes to" });
    await tabTo(page, changeLink);
    await page.keyboard.press("Enter");
    await expect(goesTo).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(linkPopover).toHaveCount(0);
    await expect(changeLink).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(goesTo).toBeFocused();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("Menu");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Save link" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(linkPopover).toHaveCount(0);
    await expect(log).toHaveText("Last done: Saved the link to “Menu”.");
    await expect(changeLink).toBeFocused();

    // A popover with no control: the popover itself takes focus.
    const about = page.getByRole("button", { name: "What is a picture description?" });
    const explanation = page.getByRole("dialog", { name: "Picture descriptions" });
    await tabTo(page, about);
    await page.keyboard.press("Enter");
    await expect(explanation).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(explanation).toHaveCount(0);
    await expect(about).toBeFocused();

    // Messages: announced in a polite region without taking focus; F6 moves
    // focus to them; the action runs; Escape and the Dismiss button close them.
    const messages = page.getByRole("region", { name: "Messages", exact: true });
    await expect(messages).toHaveAttribute("aria-live", "polite");
    const removeHours = page.getByRole("button", { name: "Remove opening hours" });
    await tabTo(page, removeHours);
    await page.keyboard.press("Enter");
    const undoMessage = messages.getByRole("dialog", { name: "Opening hours removed." });
    await expect(undoMessage).toBeVisible();
    await expect(removeHours).toBeFocused();
    await page.keyboard.press("F6");
    await expect(messages).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(undoMessage).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(messages.getByRole("button", { name: "Undo" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(undoMessage).toHaveCount(0);
    await expect(log).toHaveText("Last done: Undo: the opening hours are back.");

    const duplicate = page.getByRole("button", { name: "Duplicate page" });
    await duplicate.focus();
    await page.keyboard.press("Enter");
    const plain = messages.getByRole("dialog", { name: /Page duplicated/u });
    await expect(plain).toBeVisible();
    await expect(duplicate).toBeFocused();
    await page.keyboard.press("F6");
    await expect(messages).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(plain).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(plain).toHaveCount(0);

    await duplicate.focus();
    await page.keyboard.press("Enter");
    await expect(plain).toBeVisible();
    await page.keyboard.press("F6");
    await expect(messages).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(plain).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Dismiss" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(plain).toHaveCount(0);
  });

  test("a focused tab panel in a short scrolling box shows its whole focus ring", async ({
    page,
  }) => {
    await page.goto("/dev/ui");
    const box = page.getByTestId("tabs-scroll-box");
    await tabTo(page, box.getByRole("tab", { name: "Picture" }));
    await page.keyboard.press("Tab");
    const panel = box.getByRole("tabpanel");
    await expect(panel).toBeFocused();
    const geometry = await panel.evaluate((element) => {
      const style = getComputedStyle(element);
      // How far the ring reaches outside the panel's box (negative: inside it).
      const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      const ring = element.getBoundingClientRect();
      const clip = element.closest("[data-testid=tabs-scroll-box]");
      if (!(clip instanceof HTMLElement)) throw new Error("No scrolling box");
      const outer = clip.getBoundingClientRect();
      return {
        outline: style.outlineStyle,
        width: parseFloat(style.outlineWidth),
        scrolls: clip.scrollHeight > clip.clientHeight,
        ring: {
          left: ring.left - Math.max(0, reach),
          right: ring.right + Math.max(0, reach),
          top: ring.top - Math.max(0, reach),
        },
        clip: {
          left: outer.left + clip.clientLeft,
          right: outer.left + clip.clientLeft + clip.clientWidth,
          top: outer.top + clip.clientTop,
        },
        reach,
      };
    });
    expect(geometry.scrolls, "the box is short enough to scroll").toBe(true);
    expect(geometry.outline).toBe("solid");
    expect(geometry.width).toBeGreaterThanOrEqual(2);
    // Drawn inside the panel's box, so the sides the box clips never cut it.
    expect(geometry.reach).toBeLessThanOrEqual(0);
    expect(geometry.ring.left).toBeGreaterThanOrEqual(geometry.clip.left);
    expect(geometry.ring.right).toBeLessThanOrEqual(geometry.clip.right);
    expect(geometry.ring.top).toBeGreaterThanOrEqual(geometry.clip.top);
  });

  for (const close of ["Escape", "Dismiss", "Undo"] as const) {
    test(`a new message replaces the one showing for good, and closing it with ${close} returns focus`, async ({
      page,
    }) => {
      await page.goto("/dev/ui");
      const messages = page.getByRole("region", { name: "Messages", exact: true });
      // The second message carries the action only when that is how it is closed.
      const [first, second] =
        close === "Undo"
          ? (["Duplicate page", "Remove opening hours"] as const)
          : (["Remove opening hours", "Duplicate page"] as const);
      await page.getByRole("button", { name: first }).click();
      await expect(messages.getByRole("dialog")).toHaveCount(1);
      const opener = page.getByRole("button", { name: second });
      await opener.focus();
      await page.keyboard.press("Enter");
      // Only the new message is in the page: the older one is gone, not hidden.
      await expect(messages.getByRole("dialog")).toHaveCount(1);
      const shown = messages.getByRole("dialog");
      await expect(shown).toHaveAccessibleName(
        second === "Duplicate page" ? /Page duplicated/u : "Opening hours removed.",
      );
      await page.keyboard.press("F6");
      await expect(messages).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(shown).toBeFocused();
      if (close === "Escape") {
        await page.keyboard.press("Escape");
      } else {
        await page.keyboard.press("Tab");
        const button = messages.getByRole("button", {
          name: close === "Undo" ? "Undo" : "Dismiss",
        });
        await expect(button).toBeFocused();
        await page.keyboard.press("Enter");
      }
      // Focus goes back to where it was before F6, and no older message comes back.
      await expect(opener).toBeFocused();
      // (Before the fix the older message came back here, for the rest of its time.)
      await expect(messages.getByRole("dialog")).toHaveCount(0);
    });
  }

  test("a popover closed by a press outside it returns focus to its trigger", async ({ page }) => {
    await page.goto("/dev/ui");
    for (const [trigger, popup] of [
      ["Change link", page.getByRole("dialog", { name: "Link" })],
      [
        "What is a picture description?",
        page.getByRole("dialog", { name: "Picture descriptions" }),
      ],
    ] as const) {
      const button = page.getByRole("button", { name: trigger });
      await button.click();
      await expect(popup).toBeVisible();
      // A press on plain words outside it, nothing focusable
      await page.getByRole("heading", { level: 1, name: "Interface parts" }).click();
      await expect(popup).toHaveCount(0);
      await expect(button).toBeFocused();
    }
  });

  test("every overlay stays inside the window at phone width", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dev/ui");
    const inside = async (popup: Locator) => {
      await expect(popup).toBeVisible();
      await settle(page);
      const box = await popup.boundingBox();
      if (!box) throw new Error(`No box for ${popup.toString()}`);
      expect(box.x, popup.toString()).toBeGreaterThanOrEqual(0);
      expect(box.y, popup.toString()).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, popup.toString()).toBeLessThanOrEqual(390);
      expect(box.y + box.height, popup.toString()).toBeLessThanOrEqual(844);
    };
    const cases: Array<[trigger: string, popup: Locator, focused: Locator]> = [
      [
        "Change page name",
        page.getByRole("dialog", { name: "Change page name" }),
        page.getByRole("textbox", { name: "Name in the menu" }),
      ],
      [
        "Delete the About us page",
        page.getByRole("alertdialog"),
        page.getByRole("button", { name: "Keep the page" }),
      ],
      ["Page options", page.getByRole("menu"), page.getByRole("menu")],
      ["Add a section", page.getByRole("menu"), page.getByRole("menu")],
      [
        "Change link",
        page.getByRole("dialog", { name: "Link" }),
        page.getByRole("textbox", { name: "Goes to" }),
      ],
      [
        "What is a picture description?",
        page.getByRole("dialog", { name: "Picture descriptions" }),
        page.getByRole("dialog", { name: "Picture descriptions" }),
      ],
    ];
    for (const [trigger, popup, focused] of cases) {
      await page.getByRole("button", { name: trigger }).click();
      await inside(popup);
      await expectFocusWithin(focused);
      await page.keyboard.press("Escape");
      await expect(popup).toHaveCount(0);
    }
    await page.getByRole("button", { name: "Remove opening hours" }).click();
    await inside(page.getByRole("region", { name: "Messages", exact: true }).getByRole("dialog"));
  });

  test("the item pointed at in a menu stands out at 3:1 or more, its words at 4.5:1", async ({
    page,
  }) => {
    await page.goto("/dev/ui");
    await tabTo(page, page.getByRole("button", { name: "Page options" }));
    await page.keyboard.press("Enter");
    for (const name of ["Make a copy", "Move up", "Delete page"]) {
      const item = page.getByRole("menuitem", { name: new RegExp(`^${name}`, "u") });
      if (name !== "Make a copy") await page.keyboard.press("ArrowDown");
      await expect(item).toBeFocused();
      await expect(item).toHaveAttribute("data-highlighted");
      await settle(page);
      const measured = await item.evaluate((element) => {
        const parse = (value: string) => {
          const parts = /rgba?\(([^)]+)\)/u
            .exec(value)?.[1]
            ?.split(/[\s,/]+/u)
            .filter(Boolean)
            .map(Number);
          if (!parts) throw new Error(`Cannot read ${value}`);
          return { r: parts[0] ?? 0, g: parts[1] ?? 0, b: parts[2] ?? 0, a: parts[3] ?? 1 };
        };
        const luminance = ({ r, g, b }: { r: number; g: number; b: number }) => {
          const channel = (value: number) => {
            const v = value / 255;
            return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
        };
        const ratio = (one: number, two: number) =>
          (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
        const menu = element.closest("[role=menu]");
        if (!menu) throw new Error("No menu");
        const ground = parse(getComputedStyle(menu).backgroundColor);
        const fill = parse(getComputedStyle(element).backgroundColor);
        const words = parse(getComputedStyle(element).color);
        const icon = element.querySelector("svg");
        const iconColour = icon ? parse(getComputedStyle(icon).color) : words;
        const reasons = Array.from(element.querySelectorAll("[data-reason]")).map((span) =>
          parse(getComputedStyle(span).color),
        );
        return {
          fill: ratio(luminance(fill), luminance(ground)),
          words: ratio(luminance(words), luminance(fill)),
          icon: ratio(luminance(iconColour), luminance(fill)),
          reasons: reasons.map((colour) => ratio(luminance(colour), luminance(fill))),
        };
      });
      expect(measured.fill, `${name}: the fill against the menu`).toBeGreaterThanOrEqual(3);
      expect(measured.words, `${name}: the words`).toBeGreaterThanOrEqual(4.5);
      expect(measured.icon, `${name}: the icon`).toBeGreaterThanOrEqual(3);
      for (const reason of measured.reasons) expect(reason).toBeGreaterThanOrEqual(4.5);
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

/** Opens and closes each overlay, folds and unfolds a panel, and shows and dismisses a message. */
async function operateOverlays(page: Page): Promise<void> {
  const layout = page.getByRole("button", { name: "Layout", exact: true });
  await layout.click();
  await expect(layout).toHaveAttribute("aria-expanded", "false");
  await settle(page);
  await layout.click();
  await expect(layout).toHaveAttribute("aria-expanded", "true");

  const openAndClose = async (trigger: string, popup: Locator, focused: Locator) => {
    await page.getByRole("button", { name: trigger }).click();
    await expect(popup).toBeVisible();
    await settle(page);
    await expectFocusWithin(focused);
    await page.keyboard.press("Escape");
    await expect(popup).toHaveCount(0);
  };
  await openAndClose(
    "Change page name",
    page.getByRole("dialog", { name: "Change page name" }),
    page.getByRole("textbox", { name: "Name in the menu" }),
  );
  await openAndClose(
    "Delete the About us page",
    page.getByRole("alertdialog"),
    page.getByRole("button", { name: "Keep the page" }),
  );
  await openAndClose("Page options", page.getByRole("menu"), page.getByRole("menu"));
  await openAndClose(
    "Change link",
    page.getByRole("dialog", { name: "Link" }),
    page.getByRole("textbox", { name: "Goes to" }),
  );
  await page.getByRole("button", { name: "Remove opening hours" }).click();
  const message = page.getByRole("region", { name: "Messages", exact: true }).getByRole("dialog");
  await expect(message).toBeVisible();
  await settle(page);
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(message).toHaveCount(0);
}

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
  await operateOverlays(page);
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
    // The popups scale as they fade, and a panel's body eases its height.
    const scaled = moved.filter((record) => record.property === "scale").map((r) => r.target);
    for (const role of ["dialog", "alertdialog", "menu"]) {
      expect(
        scaled.some((target) => target.includes(`[role=${role}]`)),
        role,
      ).toBe(true);
    }
    expect(moved.some((record) => record.property === "height")).toBe(true);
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
