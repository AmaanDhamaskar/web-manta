import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArrowUp, Copy, Ellipsis, Trash2 } from "lucide-react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { Menu, type MenuEntry } from "./Menu";

function pageMenu() {
  const chosen = vi.fn<(label: string) => void>();
  const entries: MenuEntry[] = [
    {
      type: "group",
      label: "This page",
      items: [
        { label: "Make a copy", icon: Copy, onSelect: () => chosen("Make a copy") },
        {
          label: "Move up",
          icon: ArrowUp,
          disabledReason: "It’s already the first page.",
          onSelect: () => chosen("Move up"),
        },
      ],
    },
    { type: "separator" },
    { label: "Delete page", icon: Trash2, tone: "danger", onSelect: () => chosen("Delete page") },
  ];
  render(<Menu trigger={<IconButton label="Page options" icon={Ellipsis} />} entries={entries} />);
  return chosen;
}

describe("Menu", () => {
  it("opens from its trigger with groups, a separator, an item that is off and a danger item", async () => {
    const user = userEvent.setup();
    pageMenu();
    const trigger = screen.getByRole("button", { name: "Page options" });
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await user.click(trigger);

    const menu = await screen.findByRole("menu");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("group", { name: "This page" })).toBeInTheDocument();
    expect(screen.getByRole("separator")).toBeInTheDocument();
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Make a copy",
      "Move upIt’s already the first page.",
      "Delete page",
    ]);
    // Its visible reason is part of its name, so what is read matches what is shown.
    const off = screen.getByRole("menuitem", {
      // jsdom joins the two lines with no space; a browser lays them out as blocks and adds one.
      name: /^Move up\s*It’s already the first page\.$/u,
    });
    expect(off).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: "Delete page" })).toHaveAttribute(
      "data-tone",
      "danger",
    );
    expect(menu).toBeVisible();
  });

  it("chooses an item by keyboard, closes and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    const chosen = pageMenu();
    const trigger = screen.getByRole("button", { name: "Page options" });
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    const first = await screen.findByRole("menuitem", { name: "Make a copy" });
    await waitFor(() => expect(first).toHaveFocus());
    expect(first).toHaveAttribute("data-highlighted");
    await user.keyboard("{Enter}");
    expect(chosen).toHaveBeenCalledWith("Make a copy");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it("does nothing for an item that is off", async () => {
    const user = userEvent.setup();
    const chosen = pageMenu();
    await user.click(screen.getByRole("button", { name: "Page options" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Move up/u }));
    expect(chosen).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    pageMenu();
    const trigger = screen.getByRole("button", { name: "Page options" });
    await user.click(trigger);
    await screen.findByRole("menu");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it("opens from a button with words too", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <Menu trigger={<Button>Add a section</Button>} entries={[{ label: "Map", onSelect }]} />,
    );
    await user.click(screen.getByRole("button", { name: "Add a section" }));
    await user.click(await screen.findByRole("menuitem", { name: "Map" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("names its trigger and says it opens a menu in the server-rendered HTML", () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(
      <>
        <Menu trigger={<IconButton label="Page options" icon={Ellipsis} />} entries={[]} />
        <Menu trigger={<Button>Add a section</Button>} entries={[]} />
      </>,
    );
    const [icon, words] = Array.from(container.querySelectorAll("button"));
    expect(icon).toHaveAttribute("aria-label", "Page options");
    expect(icon).toHaveAttribute("aria-haspopup", "menu");
    expect(icon).toHaveAttribute("aria-expanded", "false");
    expect(words).toHaveTextContent("Add a section");
    expect(words).toHaveAttribute("aria-haspopup", "menu");
  });
});
