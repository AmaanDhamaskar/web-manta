import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Tabs } from "./Tabs";

const tabs = [
  { value: "content", label: "Content", content: "The words and pictures in this section." },
  { value: "layout", label: "Layout", content: "How the section is arranged." },
  { value: "style", label: "Style", content: "Colours and fonts." },
] as const;

describe("Tabs", () => {
  it("shows the first tab's view in a named tab list", () => {
    render(<Tabs label="Section settings" tabs={tabs} />);
    expect(screen.getByRole("tablist", { name: "Section settings" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Content" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent(
      "The words and pictures in this section.",
    );
  });

  it("moves with the arrow keys, shows a tab with Enter and with a click", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Tabs label="Section settings" tabs={tabs} onValueChange={onValueChange} />);

    await user.tab();
    expect(screen.getByRole("tab", { name: "Content" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Layout" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("tab", { name: "Layout" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("How the section is arranged.");
    expect(onValueChange).toHaveBeenLastCalledWith("layout");

    await user.click(screen.getByRole("tab", { name: "Style" }));
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Colours and fonts.");
    expect(onValueChange).toHaveBeenLastCalledWith("style");
  });

  it("starts on the tab it is given", () => {
    render(<Tabs label="Section settings" tabs={tabs} defaultValue="style" />);
    expect(screen.getByRole("tab", { name: "Style" })).toHaveAttribute("aria-selected", "true");
  });
});
