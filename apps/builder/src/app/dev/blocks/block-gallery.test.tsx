import { siteCatalogue } from "@builder/blocks/components";
import { blockSamples } from "@builder/blocks/definitions";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BlockGallery } from "./block-gallery";
import { frameDocument } from "./sample-frame";

describe("BlockGallery", () => {
  it("lists every block, each layout, and each sample with a link to it on its own", () => {
    const { container } = render(<BlockGallery />);
    for (const block of siteCatalogue.blocks) {
      const section = screen.getByRole("region", {
        name: `${block.definition.type}: ${block.definition.label}`,
      });
      for (const layout of block.definition.layouts) {
        const layoutSection = within(section).getByRole("region", {
          name: `Layout ${layout.id}: ${layout.label}`,
        });
        const names = within(layoutSection)
          .getAllByRole("heading", { level: 4 })
          .map((heading) => heading.textContent);
        expect(names).toEqual(
          blockSamples(block)
            .filter((sample) => sample.layout === layout.id)
            .map((sample) => sample.name),
        );
      }
    }
    const links = [
      ...container.querySelectorAll<HTMLAnchorElement>("a[href^='/dev/blocks/sample']"),
    ];
    expect(links).toHaveLength(
      siteCatalogue.blocks.reduce((sum, block) => sum + blockSamples(block).length, 0),
    );
    expect(links[0]?.getAttribute("href")).toBe(
      "/dev/blocks/sample?block=header&layout=simple&sample=starting&brand=standard&mode=builder",
    );
  });

  it("starts on the test brand in builder markup, and says which markup it draws", () => {
    const { container } = render(<BlockGallery />);
    const gallery = container.querySelector("[data-block-gallery]");
    expect(gallery?.getAttribute("data-brand")).toBe("standard");
    expect(gallery?.getAttribute("data-mode")).toBe("builder");
    expect(container.querySelector("[data-mode-note]")?.textContent).toMatch(
      /^Builder markup, drawn by a client component/u,
    );
    expect(screen.getByRole("radio", { name: "Export markup" })).toBeInTheDocument();
  });
});

describe("the sample frame's document", () => {
  it("is a page of its own with the fonts from the app's origin and every block's styles, and none of the builder's", () => {
    const text = frameDocument();
    expect(text.startsWith("<!doctype html>")).toBe(true);
    expect(text).toContain("data-sample-frame");
    expect(text).toContain('src: url("/dev/blocks/fonts/lora-latin-wght-normal.woff2")');
    expect(text).toContain(".sb-header__inner");
    expect(text).not.toMatch(/https?:\/\//u);
    expect(text).not.toContain("--ui-");
    expect(text).not.toContain("tailwind");
  });
});
