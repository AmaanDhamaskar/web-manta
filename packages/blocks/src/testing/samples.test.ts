import { brandSchema, contrastRatio, passesAA, validateSection } from "@builder/site-model";
import { makeBakerySite } from "@builder/site-model/fixtures";
import { describe, expect, it } from "vitest";

import { headerDefinition } from "../blocks/header/definition";
import { headerFixtures } from "../blocks/header/fixtures";
import { heroDefinition } from "../blocks/hero/definition";
import { heroFixtures } from "../blocks/hero/fixtures";
import { blockRegistry } from "../definitions";
import { longestWordsKinds } from "./longest-words";
import {
  blockSamples,
  longestSampleOf,
  findSample,
  sampleBrand,
  sampleBrands,
  sampleAssets,
  sampleContext,
  samplePageAddress,
  samplePictureAddress,
} from "./samples";

const header = { definition: headerDefinition, fixtures: headerFixtures };
const hero = { definition: heroDefinition, fixtures: heroFixtures };

describe("blockSamples", () => {
  it("lists each layout's starting content, full sample and longest words, then the examples", () => {
    const samples = blockSamples(header);
    const perLayout = [
      "starting",
      "full",
      "longest-wide",
      "longest-japanese",
      "longest-mixed",
      "longest-wide-bare",
      "longest-picture-to-add",
      "longest-file-fails",
    ];
    expect(samples.map((sample) => `${sample.layout}/${sample.id}`)).toEqual([
      ...perLayout.map((id) => `simple/${id}`),
      ...perLayout.map((id) => `centred/${id}`),
      "simple/example-a-bakery-name-in-words",
      "centred/example-a-bakery-centred",
      "simple/example-a-logo-still-to-add-and-every-kind-of-link",
      "centred/example-the-longest-name-in-welsh-with-no-menu",
    ]);
    expect(samples.find((sample) => sample.id === "starting")?.props).toEqual(
      headerDefinition.defaults("simple"),
    );
    expect(samples.find((sample) => sample.id === "full")?.props).toBe(headerFixtures.full.simple);
  });

  it("gives every sample content its layout accepts", () => {
    for (const sample of blockSamples(header)) {
      const result = validateSection(
        { id: "sec_sample", block: "header", layout: sample.layout, props: sample.props },
        blockRegistry,
        { placement: "header" },
      );
      expect(result.ok, `${sample.layout}/${sample.id}`).toBe(true);
    }
  });

  it("gives each layout with a picture the wide letters with every picture still to add, for builder markup only", () => {
    const wide = longestWordsKinds.find((kind) => kind.id === "wide");
    if (!wide) throw new Error("No wide kind");
    for (const [block, type, placement, field] of [
      [header, "header", "header", "logo"],
      [hero, "hero", "page", "picture"],
    ] as const) {
      const found = blockSamples(block).filter((sample) => sample.id === "longest-picture-to-add");
      expect(found.map((sample) => sample.layout)).toEqual(
        block.definition.layouts.map((layout) => layout.id),
      );
      for (const sample of found) {
        expect(sample).toMatchObject({ kind: "longest", variant: "wide", markup: "builder" });
        const props = sample.props as Record<string, Record<string, unknown>>;
        const longest = longestSampleOf(block, sample.layout, wide) as typeof props;
        const picture = props[field];
        expect(picture && "assetId" in picture).toBe(false);
        expect(picture?.wanted).toMatch(/^[WM]{300}$/u);
        expect({ ...props, [field]: undefined }).toEqual({ ...longest, [field]: undefined });
        const result = validateSection(
          { id: "sec_sample", block: type, layout: sample.layout, props },
          blockRegistry,
          { placement },
        );
        expect(result.ok, `${type} ${sample.layout}`).toBe(true);
      }
    }
    expect(blockSamples(header).filter((sample) => sample.markup !== undefined)).toHaveLength(4);
  });

  it("gives each layout with a picture the wide letters with every picture's file failing, for builder markup only", () => {
    const wide = longestWordsKinds.find((kind) => kind.id === "wide");
    if (!wide) throw new Error("No wide kind");
    for (const [block, type, placement, field] of [
      [header, "header", "header", "logo"],
      [hero, "hero", "page", "picture"],
    ] as const) {
      const found = blockSamples(block).filter((sample) => sample.id === "longest-file-fails");
      expect(found.map((sample) => sample.layout)).toEqual(
        block.definition.layouts.map((layout) => layout.id),
      );
      for (const sample of found) {
        expect(sample).toMatchObject({ kind: "longest", variant: "wide", markup: "builder" });
        const props = sample.props as Record<string, Record<string, unknown>>;
        const longest = longestSampleOf(block, sample.layout, wide) as typeof props;
        expect(props[field]).toEqual({ ...longest[field], assetId: "ast_fails" });
        expect(props[field]?.alt).toMatch(/^[WM]{300}$/u);
        expect({ ...props, [field]: undefined }).toEqual({ ...longest, [field]: undefined });
        const result = validateSection(
          { id: "sec_sample", block: type, layout: sample.layout, props },
          blockRegistry,
          { placement },
        );
        expect(result.ok, `${type} ${sample.layout}`).toBe(true);
      }
    }
  });

  it("keeps example ids unique within a layout", () => {
    const twice = {
      definition: headerDefinition,
      fixtures: {
        full: headerFixtures.full,
        examples: [headerFixtures.examples[0], headerFixtures.examples[0]].filter(
          (example) => example !== undefined,
        ),
      },
    };
    const ids = blockSamples(twice)
      .filter((sample) => sample.kind === "example")
      .map((sample) => sample.id);
    expect(ids).toEqual(["example-a-bakery-name-in-words", "example-a-bakery-name-in-words-2"]);
  });

  it("finds a sample by layout and id, and nothing for a layout or id it does not have", () => {
    expect(findSample(header, "centred", "longest-mixed")?.variant).toBe("mixed");
    expect(findSample(header, "centred", "example-a-bakery-name-in-words")).toBeUndefined();
    expect(findSample(header, "sideways", "full")).toBeUndefined();
  });
});

describe("sampleBrands", () => {
  it("are valid brands with fonts the registry has, each id once", () => {
    expect(new Set(sampleBrands.map((entry) => entry.id)).size).toBe(sampleBrands.length);
    const fonts = new Set(blockRegistry.fonts().map((font) => font.id));
    for (const { id, brand } of sampleBrands) {
      expect(brandSchema.safeParse(brand).success, id).toBe(true);
      expect(fonts.has(brand.type.heading) && fonts.has(brand.type.body), id).toBe(true);
    }
    expect(sampleBrand("largest")?.brand.type.scale).toBe("large");
    expect(sampleBrand("smallest")?.brand.space).toBe("tight");
    expect(sampleBrand("nope")).toBeUndefined();
  });

  it("have readable colours, since the browser scan checks contrast", () => {
    for (const { id, brand } of sampleBrands) {
      const { color } = brand;
      for (const [text, ground] of [
        [color.text, color.background],
        [color.text, color.surface],
        [color.mutedText, color.background],
        [color.onPrimary, color.primary],
      ] as const) {
        const ratio = contrastRatio(text, ground);
        expect(ratio.ok && passesAA(ratio.value, "text"), `${id}: ${text} on ${ground}`).toBe(true);
      }
    }
  });
});

describe("the sample context", () => {
  it("renders on the home page, keeps links on the page, and gives each picture a file of its size", () => {
    const site = makeBakerySite();
    const context = sampleContext(site, "export");
    expect(context.page.slug).toBe("");
    expect(context.mode).toBe("export");
    const menu = site.pages.find((page) => page.slug === "menu");
    if (!menu) throw new Error("The bakery has a menu page");
    expect(samplePageAddress(menu)).toBe("#page-menu");
    const asset = Object.values(site.assets).find((entry) => entry.id === "ast_shopfront");
    if (!asset) throw new Error("The bakery has a picture");
    const address = samplePictureAddress(asset);
    expect(address.startsWith("data:image/svg+xml,")).toBe(true);
    expect(decodeURIComponent(address)).toContain(
      `width="${asset.width}" height="${asset.height}"`,
    );
  });

  it("gives the scan's two failing pictures an address that is not a picture, and the others one that is", () => {
    for (const [id, asset] of Object.entries(sampleAssets)) {
      expect(samplePictureAddress(asset), id).toEqual(
        id === "ast_fails" || id === "ast_failswide"
          ? "data:image/png;base64,AAAA"
          : expect.stringMatching(/^data:image\/svg\+xml,/u),
      );
    }
    expect(sampleAssets.ast_failswide).toMatchObject({ width: 5000, height: 100 });
  });
});
