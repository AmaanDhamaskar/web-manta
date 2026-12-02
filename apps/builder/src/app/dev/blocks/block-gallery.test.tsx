import { siteCatalogue } from "@builder/blocks/components";
import { blockSamples } from "@builder/blocks/samples";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { BlockGallery } from "./block-gallery";
import { frameDocument } from "./sample-frame";

describe("BlockGallery", () => {
  it.each(siteCatalogue.blocks.map((block) => [block.definition.type, block] as const))(
    "shows %s alone, each layout, and each sample with a link to it on its own",
    (type, block) => {
      const { container } = render(<BlockGallery initialBlock={type} />);
      // One block's section, and only that one.
      expect(
        screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent),
      ).toEqual([`${type}: ${block.definition.label}`]);
      const section = screen.getByRole("region", { name: `${type}: ${block.definition.label}` });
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
      const links = [
        ...container.querySelectorAll<HTMLAnchorElement>("a[href^='/dev/blocks/sample']"),
      ];
      expect(links).toHaveLength(blockSamples(block).length);
      const first = blockSamples(block)[0];
      expect(links[0]?.getAttribute("href")).toBe(
        `/dev/blocks/sample?block=${type}&layout=${first?.layout}&sample=starting&brand=standard&mode=builder`,
      );
    },
  );

  it("offers every block, and only blocks, and draws the one chosen instead, naming it in the address", async () => {
    const last = siteCatalogue.blocks.at(-1)?.definition;
    if (!last) throw new Error("The catalogue has no block.");
    render(<BlockGallery initialBlock="header" />);
    await userEvent.click(screen.getByRole("combobox", { name: "Block" }));
    expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual(
      siteCatalogue.blocks.map((block) => block.definition.type),
    );
    await userEvent.click(screen.getByRole("option", { name: last.type }));
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent),
    ).toEqual([`${last.type}: ${last.label}`]);
    expect(window.location.pathname + window.location.search).toBe(
      `/dev/blocks?block=${last.type}`,
    );
  });

  it("starts on the test brand in builder markup, and says which markup it draws", () => {
    const { container } = render(<BlockGallery initialBlock="header" />);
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
