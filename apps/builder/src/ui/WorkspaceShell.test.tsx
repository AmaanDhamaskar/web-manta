import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { WorkspaceShell, type WorkspaceShellProps } from "./WorkspaceShell";

const regions: Pick<WorkspaceShellProps, "topBar" | "chat" | "canvas" | "details"> = {
  topBar: <p>Sunrise Café</p>,
  chat: (
    <label>
      Describe a change <textarea />
    </label>
  ),
  canvas: <button type="button">See the menu</button>,
  details: (
    <label>
      Heading <input />
    </label>
  ),
};

/**
 * Makes `matchMedia` report the window as narrower or wider than a laptop,
 * and returns a function that resizes it later, telling the listeners.
 */
function windowIs(width: "narrow" | "wide") {
  let wide = width === "wide";
  const listeners = new Set<() => void>();
  vi.stubGlobal(
    "matchMedia",
    (query: string): MediaQueryList =>
      ({
        get matches() {
          return wide;
        },
        media: query,
        onchange: null,
        addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  );
  return (next: "narrow" | "wide") => {
    act(() => {
      wide = next === "wide";
      for (const listener of listeners) listener();
    });
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function column(name: "Chat" | "Details") {
  return name === "Chat"
    ? screen.getByRole("region", { name: "Chat", hidden: true })
    : screen.getByRole("complementary", { name: "Details", hidden: true });
}

describe("WorkspaceShell", () => {
  it("lays out a banner, the chat, the site and the details as named landmarks", () => {
    render(<WorkspaceShell {...regions} showDetails />);
    expect(screen.getByRole("banner")).toHaveTextContent("Sunrise Café");
    expect(screen.getByRole("region", { name: "Chat" })).toHaveTextContent("Describe a change");
    expect(screen.getByRole("main", { name: "Your site" })).toHaveTextContent("See the menu");
    expect(screen.getByRole("complementary", { name: "Details" })).toHaveTextContent("Heading");
    // A region for messages, from the ToastProvider the shell mounts
    expect(screen.getByRole("region", { name: "Messages" })).toBeInTheDocument();
  });

  it("folds each column away and back from a button that says what it does and what it controls", async () => {
    const user = userEvent.setup();
    render(<WorkspaceShell {...regions} showDetails />);
    for (const [name, region] of [
      ["chat", "Chat"],
      ["details", "Details"],
    ] as const) {
      const hide = screen.getByRole("button", { name: `Hide ${name}` });
      expect(hide).toHaveAttribute("aria-expanded", "true");
      expect(hide).toHaveAttribute("aria-controls", column(region).id);
      expect(column(region)).not.toHaveAttribute("inert");

      hide.focus();
      await user.keyboard("{Enter}");
      const show = screen.getByRole("button", { name: `Show ${name}` });
      expect(show).toBe(hide);
      expect(show).toHaveAttribute("aria-expanded", "false");
      expect(show).toHaveFocus();
      expect(column(region)).toHaveAttribute("inert");
      expect(column(region)).not.toHaveAttribute("data-open");

      await user.keyboard(" ");
      expect(screen.getByRole("button", { name: `Hide ${name}` })).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      expect(column(region)).toHaveAttribute("data-open");
    }
  });

  it("keeps the details shut while nothing is selected, with the button off and saying why", async () => {
    const user = userEvent.setup();
    render(<WorkspaceShell {...regions} />);
    const button = screen.getByRole("button", { name: "Show details" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription("Choose something on your site to see its details.");
    await user.click(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(column("Details")).toHaveAttribute("inert");
  });

  it("gives the site the room a folded column frees, and keeps folded columns mounted", async () => {
    const user = userEvent.setup();
    render(<WorkspaceShell {...regions} showDetails />);
    await user.click(screen.getByRole("button", { name: "Hide chat" }));
    const chat = column("Chat");
    expect(chat.className).toContain("xl:w-0");
    expect(chat).toHaveTextContent("Describe a change");
  });

  it("on a narrow window, opens the columns over the site one at a time", async () => {
    windowIs("narrow");
    const user = userEvent.setup();
    render(<WorkspaceShell {...regions} showDetails />);
    // The chat starts open; the details wait underneath, shut.
    expect(screen.getByRole("button", { name: "Hide chat" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByRole("button", { name: "Show details" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(column("Details")).toHaveAttribute("inert");

    await user.click(screen.getByRole("button", { name: "Show details" }));
    expect(screen.getByRole("button", { name: "Hide details" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByRole("button", { name: "Show chat" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(column("Chat")).toHaveAttribute("inert");

    await user.click(screen.getByRole("button", { name: "Show chat" }));
    expect(screen.getByRole("button", { name: "Show details" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    // Shutting the chat does not uncover the details the person shut.
    await user.click(screen.getByRole("button", { name: "Hide chat" }));
    expect(screen.getByRole("button", { name: "Show details" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(column("Details")).toHaveAttribute("inert");
  });

  it("below the docked width, makes the site inert while a layer covers it", async () => {
    windowIs("narrow");
    const user = userEvent.setup();
    render(<WorkspaceShell {...regions} showDetails />);
    const site = screen.getByRole("main", { name: "Your site", hidden: true });
    // The chat layer starts open over the site.
    expect(site).toHaveAttribute("inert");
    await user.click(screen.getByRole("button", { name: "Show details" }));
    expect(site).toHaveAttribute("inert");
    await user.click(screen.getByRole("button", { name: "Hide details" }));
    // No layer: the site is an ordinary region again.
    expect(site).not.toHaveAttribute("inert");
    expect(screen.getByRole("main", { name: "Your site" })).toBe(site);
  });

  it("keeps the site usable beside docked columns", () => {
    render(<WorkspaceShell {...regions} showDetails />);
    expect(screen.getByRole("main", { name: "Your site" })).not.toHaveAttribute("inert");
  });

  it("shuts an open layer on Escape and puts focus on its button", async () => {
    windowIs("narrow");
    const user = userEvent.setup();
    render(<WorkspaceShell {...regions} showDetails />);
    await user.click(screen.getByRole("textbox", { name: "Describe a change" }));
    await user.keyboard("{Escape}");
    const chatButton = screen.getByRole("button", { name: "Show chat" });
    expect(chatButton).toHaveAttribute("aria-expanded", "false");
    expect(chatButton).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Show details" }));
    await user.click(screen.getByRole("textbox", { name: "Heading" }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Show details" })).toHaveFocus();
  });

  it("does not let a layer shut at a narrow width change the docked columns", async () => {
    const resize = windowIs("wide");
    const user = userEvent.setup();
    render(<WorkspaceShell {...regions} showDetails />);
    expect(screen.getByRole("button", { name: "Hide details" })).toBeInTheDocument();
    resize("narrow");
    await user.click(screen.getByRole("button", { name: "Hide chat" }));
    expect(screen.getByRole("button", { name: "Show chat" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    resize("wide");
    // Back at a laptop width, both columns are as the person left them: open.
    expect(screen.getByRole("button", { name: "Hide chat" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByRole("button", { name: "Hide details" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("hands focus to a column's button when the column hides while holding focus", async () => {
    const resize = windowIs("wide");
    const user = userEvent.setup();
    const { rerender } = render(<WorkspaceShell {...regions} showDetails />);

    // Resizing below the docked width hides the details (the chat layer is the one open).
    await user.click(screen.getByRole("textbox", { name: "Heading" }));
    resize("narrow");
    expect(screen.getByRole("button", { name: "Show details" })).toHaveFocus();

    // Nothing selected any more, with focus in the details.
    resize("wide");
    await user.click(screen.getByRole("textbox", { name: "Heading" }));
    rerender(<WorkspaceShell {...regions} showDetails={false} />);
    expect(screen.getByRole("button", { name: "Show details" })).toHaveFocus();

    // Resizing back to a laptop width with focus in the chat layer, while the
    // docked chat is shut, hands focus to the chat's button.
    rerender(<WorkspaceShell {...regions} showDetails />);
    await user.click(screen.getByRole("button", { name: "Hide chat" }));
    resize("narrow");
    await user.click(screen.getByRole("textbox", { name: "Describe a change" }));
    resize("wide");
    expect(screen.getByRole("button", { name: "Show chat" })).toHaveFocus();
  });

  it("names every control and landmark in the server-rendered HTML, before any script runs", () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(<WorkspaceShell {...regions} showDetails />);
    const chatButton = container.querySelector('[data-shell-toggle="chat"]');
    const detailsButton = container.querySelector('[data-shell-toggle="details"]');
    expect(chatButton).toHaveAttribute("aria-label", "Hide chat");
    expect(chatButton).toHaveAttribute("aria-expanded", "true");
    expect(detailsButton).toHaveAttribute("aria-label", "Hide details");
    const chat = container.querySelector(`[id="${chatButton?.getAttribute("aria-controls")}"]`);
    const details = container.querySelector(
      `[id="${detailsButton?.getAttribute("aria-controls")}"]`,
    );
    expect(chat).toHaveAttribute("aria-label", "Chat");
    expect(details).toHaveAttribute("aria-label", "Details");
    expect(container.querySelector("main")).toHaveAttribute("aria-label", "Your site");
    expect(container.querySelector("header")).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Every arrangement × every place focus can start × every change.
//
// jsdom runs the real component but has no layout and does not move focus out
// of an element that turns inert or hidden. So here the checks are on the
// component's own state and attributes: after each change, focus is not on
// the page and not inside an inert or hidden region (which, in jsdom, means
// the component handed focus on itself), at most one layer is open below
// 1280px, the site is inert exactly when one is, the press-catcher exists
// exactly then, and each button's aria-expanded matches its column. What
// needs a real browser (presses landing on the press-catcher with a mouse and
// with touch, focus after a real resize) is in e2e/shell.spec.ts.
// ---------------------------------------------------------------------------

interface Arrangement {
  name: string;
  width: "wide" | "narrow";
  chat: boolean;
  details: boolean;
}

const arrangements: readonly Arrangement[] = [
  { name: "docked, both open", width: "wide", chat: true, details: true },
  { name: "docked, chat only", width: "wide", chat: true, details: false },
  { name: "docked, details only", width: "wide", chat: false, details: true },
  { name: "docked, neither", width: "wide", chat: false, details: false },
  { name: "layered, chat open", width: "narrow", chat: true, details: false },
  { name: "layered, details open", width: "narrow", chat: false, details: true },
  { name: "layered, neither", width: "narrow", chat: false, details: false },
];

const focusStarts = [
  "the chat button",
  "the details button",
  "a control in the chat",
  "a control in the details",
  "a control in the site",
  "a control in the top bar",
] as const;
type FocusStart = (typeof focusStarts)[number];

const changes = [
  "the chat button",
  "the details button",
  "Escape",
  "the press-to-shut",
  "a resize to below 1280",
  "a resize to 1280 or wider",
  "showDetails turning false",
  "showDetails turning true",
] as const;
type Change = (typeof changes)[number];

const matrixRegions: Pick<WorkspaceShellProps, "topBar" | "chat" | "canvas" | "details"> = {
  topBar: <button type="button">Top bar control</button>,
  chat: (
    <label>
      Chat control <textarea />
    </label>
  ),
  canvas: <button type="button">Site control</button>,
  details: (
    <label>
      Details control <input />
    </label>
  ),
};

function focusTarget(start: FocusStart): HTMLElement {
  const find = (selector: string) => {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`No ${selector}`);
    return element;
  };
  switch (start) {
    case "the chat button":
      return find("[data-shell-toggle=chat]");
    case "the details button":
      return find("[data-shell-toggle=details]");
    case "a control in the chat":
      return find("[data-shell-column=chat] textarea");
    case "a control in the details":
      return find("[data-shell-column=details] input");
    case "a control in the site":
      return find("main button");
    case "a control in the top bar":
      return find("header button:not([data-shell-toggle])");
  }
}

/** Whether a person could have focus on the element: not inside an inert region or a hidden column. */
function reachable(element: Element): boolean {
  return !element.closest("[inert]") && !element.closest("[data-shell-column]:not([data-open])");
}

/** What the shell shows now, read from its attributes. */
function readShell() {
  const chatColumn = document.querySelector("[data-shell-column=chat]");
  const detailsColumn = document.querySelector("[data-shell-column=details]");
  return {
    chatShown: chatColumn?.hasAttribute("data-open") ?? false,
    detailsShown: detailsColumn?.hasAttribute("data-open") ?? false,
    siteInert: document.querySelector("main")?.hasAttribute("inert") ?? false,
    catcher: document.querySelector("[data-shell-press-catcher]"),
    chatExpanded: document.querySelector("[data-shell-toggle=chat]")?.getAttribute("aria-expanded"),
    detailsExpanded: document
      .querySelector("[data-shell-toggle=details]")
      ?.getAttribute("aria-expanded"),
  };
}

interface MatrixCase {
  arrangement: Arrangement;
  selected: boolean;
  start: FocusStart;
  change: Change;
}

/** Why a combination cannot happen, or undefined if it can. */
function skipReason(
  { arrangement, selected, change }: MatrixCase,
  state: ReturnType<typeof readShell>,
  target: HTMLElement,
): string | undefined {
  if (!reachable(target)) return "focus cannot start in a hidden column or the covered site";
  if (change === "the press-to-shut" && !state.siteInert) {
    return "the press-to-shut exists only while a layer covers the site";
  }
  if (change === "a resize to below 1280" && arrangement.width === "narrow") {
    return "already below 1280";
  }
  if (change === "a resize to 1280 or wider" && arrangement.width === "wide") {
    return "already 1280 or wider";
  }
  if (change === "showDetails turning false" && !selected) return "nothing is selected already";
  if (change === "showDetails turning true" && selected) return "something is selected already";
  return undefined;
}

const matrix: MatrixCase[] = arrangements.flatMap((arrangement) =>
  [true, false].flatMap((selected) =>
    focusStarts.flatMap((start) =>
      changes.map((change) => ({ arrangement, selected, start, change })),
    ),
  ),
);

describe("WorkspaceShell, every arrangement × focus start × change", () => {
  const skipped = new Map<string, number>();

  afterAll(() => {
    // The skipped combinations, by reason, for the record.
    expect([...skipped.keys()].sort()).toEqual([
      "already 1280 or wider",
      "already below 1280",
      "focus cannot start in a hidden column or the covered site",
      "nothing is selected already",
      "something is selected already",
      "the press-to-shut exists only while a layer covers the site",
    ]);
  });

  it.for(
    matrix.map(
      (matrixCase) =>
        [
          `${matrixCase.arrangement.name}${matrixCase.selected ? "" : ", nothing selected"}; focus on ${matrixCase.start}; ${matrixCase.change}`,
          matrixCase,
        ] as const,
    ),
  )("%s", ([, matrixCase], context) => {
    const { arrangement, selected } = matrixCase;
    const resize = windowIs(arrangement.width);
    const shell = (showDetails: boolean) => (
      <WorkspaceShell
        {...matrixRegions}
        showDetails={showDetails}
        defaultChatOpen={arrangement.chat}
        defaultDetailsOpen={arrangement.width === "wide" ? arrangement.details : true}
      />
    );
    const { rerender } = render(shell(true));
    if (arrangement.width === "narrow" && arrangement.details) {
      act(() => focusTarget("the details button").click());
    }
    if (!selected) rerender(shell(false));

    const target = focusTarget(matrixCase.start);
    const reason = skipReason(matrixCase, readShell(), target);
    if (reason !== undefined) {
      // A combination that cannot occur: reported as skipped, not as passed.
      skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
      context.skip(reason);
      return;
    }
    act(() => target.focus());
    expect(document.activeElement).toBe(target);
    const before = readShell();
    // Escape acts only in an open layer; anywhere else it must change nothing.
    const escapeActs =
      arrangement.width === "narrow" && Boolean(target.closest("[data-shell-column][data-open]"));

    let width = arrangement.width;
    switch (matrixCase.change) {
      case "the chat button":
        act(() => focusTarget("the chat button").click());
        break;
      case "the details button":
        act(() => focusTarget("the details button").click());
        break;
      case "Escape":
        fireEvent.keyDown(target, { key: "Escape" });
        if (!escapeActs) {
          expect(readShell(), "Escape outside an open layer changed the shell").toEqual(before);
          expect(document.activeElement, "Escape outside an open layer moved focus").toBe(target);
        }
        break;
      case "the press-to-shut": {
        const catcher = readShell().catcher;
        expect(catcher, "a press-catcher while a layer covers the site").not.toBeNull();
        if (catcher instanceof HTMLElement) act(() => catcher.click());
        break;
      }
      case "a resize to below 1280":
        resize("narrow");
        width = "narrow";
        break;
      case "a resize to 1280 or wider":
        resize("wide");
        width = "wide";
        break;
      case "showDetails turning false":
        rerender(shell(false));
        break;
      case "showDetails turning true":
        rerender(shell(true));
        break;
    }

    const after = readShell();
    const active = document.activeElement;
    // (a) focus is not dropped on the page
    expect(active, "focus on the page").not.toBe(document.body);
    // (b) nor left inside an inert or hidden region
    expect(
      active && reachable(active),
      `focus left in a hidden or inert region (${active?.outerHTML.slice(0, 60)})`,
    ).toBe(true);
    // (c) at most one layer below 1280, the site inert exactly when one is, a press-catcher exactly then
    if (width === "narrow") {
      expect(Number(after.chatShown) + Number(after.detailsShown)).toBeLessThanOrEqual(1);
      expect(after.siteInert).toBe(after.chatShown || after.detailsShown);
    } else {
      expect(after.siteInert).toBe(false);
    }
    expect(after.catcher !== null).toBe(after.siteInert);
    if (after.catcher) {
      expect(after.catcher).toHaveAttribute("aria-hidden", "true");
      expect(after.catcher).not.toHaveAttribute("tabindex");
    }
    // (d) each button says whether its column is shown
    expect(after.chatExpanded).toBe(String(after.chatShown));
    expect(after.detailsExpanded).toBe(String(after.detailsShown));
  });
});
