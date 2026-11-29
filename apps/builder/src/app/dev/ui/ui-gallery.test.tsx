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
});
