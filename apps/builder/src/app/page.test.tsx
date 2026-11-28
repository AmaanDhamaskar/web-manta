import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

// Imported through the app's "@/" alias, so this test also proves Vitest resolves it.
import HomePage from "@/app/page";

describe("HomePage", () => {
  it("shows one item for each package entry point", () => {
    render(<HomePage />);

    expect(screen.getByRole("heading", { level: 1, name: "Website Builder" })).toBeInTheDocument();

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(6);

    const packages = Array.from(document.querySelectorAll("[data-package]"), (element) =>
      element.getAttribute("data-package"),
    );
    expect(packages).toEqual([
      "@builder/site-model",
      "@builder/blocks/definitions",
      "@builder/harness",
      "@builder/checks",
      "@builder/exporter",
      "@builder/blocks/components",
    ]);
    expect(within(items[2]!).getByText(/^@builder\/harness/)).toHaveTextContent(
      "@builder/harness (uses @builder/site-model, @builder/blocks/definitions)",
    );
  });
});
