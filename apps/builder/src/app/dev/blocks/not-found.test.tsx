import { siteCatalogue } from "@builder/blocks/components";
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { galleryHref } from "./gallery-query";
import BlockNotFound from "./not-found";

const search = vi.hoisted(() => ({ current: new URLSearchParams() }));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => search.current,
}));

afterEach(() => {
  search.current = new URLSearchParams();
});

describe("the gallery's not-found page", () => {
  it("says the block the address names is not there, and links to every block that is", () => {
    search.current = new URLSearchParams("block=carousel");
    render(<BlockNotFound />);
    expect(screen.getByRole("heading", { level: 1, name: "Block not found" })).toBeInTheDocument();
    expect(screen.getByText('There is no block "carousel".')).toBeInTheDocument();
    const list = screen.getByRole("navigation", { name: "Blocks in the gallery" });
    expect(
      within(list)
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual(
      siteCatalogue.blocks.map(({ definition }) => [definition.type, galleryHref(definition.type)]),
    );
  });

  it("says an address that names two blocks names more than one", () => {
    search.current = new URLSearchParams("block=header&block=hero");
    render(<BlockNotFound />);
    expect(
      screen.getByText("The address names more than one block; name one."),
    ).toBeInTheDocument();
  });
});
