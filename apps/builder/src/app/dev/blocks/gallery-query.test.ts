import { siteCatalogue } from "@builder/blocks/components";
import { describe, expect, it } from "vitest";

import { galleryBlock, galleryBlocks, galleryHref, resolveGalleryBlock } from "./gallery-query";

describe("galleryBlock", () => {
  it("shows the block the address names, or the catalogue's first", () => {
    for (const block of siteCatalogue.blocks) {
      expect(galleryBlock({ block: block.definition.type })).toBe(block.definition.type);
    }
    expect(galleryBlock({})).toBe(siteCatalogue.blocks[0]?.definition.type);
    expect(galleryBlock({ brand: "standard" })).toBe(siteCatalogue.blocks[0]?.definition.type);
  });

  it("shows nothing for a block that is not there, or one named twice", () => {
    expect(galleryBlock({ block: "carousel" })).toBeUndefined();
    expect(galleryBlock({ block: "" })).toBeUndefined();
    expect(galleryBlock({ block: ["header", "hero"] })).toBeUndefined();
  });
});

describe("resolveGalleryBlock", () => {
  it("says why an address shows no block", () => {
    expect(resolveGalleryBlock({ block: "carousel" })).toEqual({
      ok: false,
      reason: 'There is no block "carousel".',
    });
    expect(resolveGalleryBlock({ block: ["header", "hero"] })).toEqual({
      ok: false,
      reason: "The address names more than one block; name one.",
    });
    expect(resolveGalleryBlock({ block: "hero" })).toEqual({ ok: true, block: "hero" });
  });
});

describe("galleryBlocks", () => {
  it("lists the catalogue's blocks in order, each with its label", () => {
    expect(galleryBlocks()).toEqual(
      siteCatalogue.blocks.map(({ definition }) => ({
        type: definition.type,
        label: definition.label,
      })),
    );
  });
});

describe("galleryHref", () => {
  it("names the block in the address", () => {
    expect(galleryHref("hero")).toBe("/dev/blocks?block=hero");
    expect(
      galleryBlock(Object.fromEntries(new URL(galleryHref("hero"), "http://x").searchParams)),
    ).toBe("hero");
  });
});
