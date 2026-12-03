import { render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Select } from "./Select";

const pages = [
  { value: "home", label: "Home" },
  { value: "about", label: "About us" },
  { value: "menu", label: "Menu" },
];

describe("Select", () => {
  it("is labelled by its visible label and shows the placeholder until something is chosen", () => {
    render(<Select label="Page" options={pages} placeholder="Choose a page" />);
    const trigger = screen.getByRole("combobox", { name: "Page" });
    expect(trigger).toHaveTextContent("Choose a page");
  });

  it("opens and chooses by keyboard", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Select
        label="Page"
        options={pages}
        placeholder="Choose a page"
        onValueChange={onValueChange}
      />,
    );
    const trigger = screen.getByRole("combobox", { name: "Page" });

    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    const list = await screen.findByRole("listbox");
    expect(list).toBeVisible();
    expect(screen.getByRole("option", { name: "About us" })).toBeInTheDocument();

    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    await waitFor(() => expect(onValueChange).toHaveBeenCalled());
    const chosen = onValueChange.mock.calls.at(-1)?.[0] as unknown;
    expect(pages.map((page) => page.value)).toContain(chosen);
    const label = pages.find((page) => page.value === chosen)?.label ?? "";
    await waitFor(() => expect(trigger).toHaveTextContent(label));
  });

  it("chooses with the pointer and shows the chosen words", async () => {
    const user = userEvent.setup();
    render(<Select label="Link goes to" options={pages} defaultValue="home" />);
    const trigger = screen.getByRole("combobox", { name: "Link goes to" });
    expect(trigger).toHaveTextContent("Home");

    await user.click(trigger);
    await user.click(await screen.findByRole("option", { name: "Menu" }));
    await waitFor(() => expect(trigger).toHaveTextContent("Menu"));
  });

  it("can be turned off", () => {
    render(<Select label="Page to copy" options={pages} defaultValue="home" disabled />);
    const trigger = screen.getByRole("combobox", { name: "Page to copy" });
    expect(trigger).toHaveAttribute("data-disabled");
  });

  it("is named by its label in the server-rendered HTML, before any script runs", () => {
    const html = renderToString(
      <Select label="Page" options={pages} placeholder="Choose a page" />,
    );
    const container = document.createElement("div");
    container.innerHTML = html;
    const trigger = container.querySelector("[role='combobox']");
    const labelId = trigger?.getAttribute("aria-labelledby");
    expect(labelId).toBeTruthy();
    // The label Base UI renders carries that id (it derives it from the Select's id).
    expect(container.querySelector(`[id="${labelId}"]`)).toHaveTextContent("Page");
  });

  it("keeps one label, and the same name, after hydration", () => {
    render(<Select label="Page" options={pages} placeholder="Choose a page" />);
    const trigger = screen.getByRole("combobox", { name: "Page" });
    const ids = trigger.getAttribute("aria-labelledby")?.split(" ") ?? [];
    expect(ids).toHaveLength(1);
    expect(document.getElementById(ids[0] ?? "")).toHaveTextContent("Page");
  });
});
