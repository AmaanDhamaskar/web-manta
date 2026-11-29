import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { UiGallery } from "./ui-gallery";

describe("UiGallery", () => {
  it("shows a section for every part in src/ui", () => {
    render(<UiGallery />);
    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual([
      "Buttons",
      "Buttons with only an icon",
      "Hints",
      "Text boxes",
      "Lists to choose from",
      "On and off",
      "One of a few",
      "Tabs",
      "Labels",
      "Progress",
      "Titled groups",
      "Dialogs",
      "Menus",
      "Popovers",
      "Short messages",
      "Workspace layout",
    ]);
  });

  it("shows each part's states", () => {
    render(<UiGallery />);
    expect(screen.getByRole("button", { name: "Rename page" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Download your site" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getAllByRole("button", { name: "Building your site" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Checking your site" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(screen.getByRole("button", { name: "Redo" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("textbox", { name: "New page name" })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByRole("switch", { name: "Show a map" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("radiogroup", { name: "Page width" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getAllByRole("status")).toHaveLength(2);
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });

  it("shows the overlays' triggers, a panel in each state and the workspace layout", () => {
    render(<UiGallery />);
    expect(screen.getByRole("button", { name: "Layout" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "More settings" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.getByRole("button", { name: "Change page name" })).toHaveAttribute(
      "aria-haspopup",
      "dialog",
    );
    expect(screen.getByRole("button", { name: "Page options" })).toHaveAttribute(
      "aria-haspopup",
      "menu",
    );
    expect(screen.getByRole("button", { name: "Add a section" })).toHaveAttribute(
      "aria-haspopup",
      "menu",
    );
    expect(screen.getByRole("button", { name: "Change link" })).toHaveAttribute(
      "aria-haspopup",
      "dialog",
    );
    expect(screen.getByRole("button", { name: "Remove opening hours" })).toBeInTheDocument();
    expect(screen.getByTitle("The workspace layout, with sample content")).toHaveAttribute(
      "src",
      "/dev/ui/shell",
    );
    expect(
      screen.getByRole("link", { name: "Open the workspace layout on its own page" }),
    ).toHaveAttribute("href", "/dev/ui/shell");
  });

  it("has a caption that uses a hyphenated word in ordinary prose", () => {
    render(<UiGallery />);
    expect(screen.getByText(/to-do list/u)).toBeInTheDocument();
  });
});
