// What the block gallery (/dev/blocks) shows and the browser scan checks: every
// block's samples, the brands they are shown in, and the site and context they
// are rendered in. One list, read from the registry's blocks and their fixtures,
// so a block added later is in the gallery and the scan without touching either.
// No React here, and none of the site model's fixtures: the gallery (in the app)
// and the scan (Playwright, in Node) read it through the samples entry, and
// give it the bakery fixture site themselves.

import type { Asset, BlockDefinition, Brand, Page, Site } from "@builder/site-model";

import type { RenderContext, RenderMode } from "../contract/types";
import type { LongestWordsKind } from "../contract/types";
import { hookProblems } from "./longest-guard";
import {
  longestWithFilesThatFail,
  longestWithPicturesToAdd,
  longestWordsKinds,
  longestWordsSample,
  type LongestWordsVariant,
} from "./longest-words";

/** What a block brings to the gallery: its definition and its fixtures (a `RenderableBlock` has both). */
export interface SampledBlock {
  readonly definition: BlockDefinition;
  readonly fixtures: {
    readonly full: { readonly [layout: string]: unknown };
    readonly examples: readonly {
      readonly name: string;
      readonly layout: string;
      readonly props: unknown;
    }[];
    readonly longest?: {
      readonly [layout: string]:
        ((generated: never, kind: LongestWordsKind) => unknown) | undefined;
    };
  };
}

/** A longest-words sample and how it was made. */
export interface LongestSampleDetail {
  /** The sample from the layout's schema, as the hook is given it. */
  readonly generated: unknown;
  /** What the block's `longest` returned, when it has one for the layout. */
  readonly adjusted?: unknown;
  /** What the hook did that it may not (`hookProblems`); empty when its output is used. */
  readonly refused: readonly string[];
  /** What the hook threw, as text, when it threw instead of returning. */
  readonly thrown?: string;
  /** The sample used: the hook's output, unless it was refused or threw; otherwise the generated one. */
  readonly sample: unknown;
}

/** What a hook threw, as text for its author. */
function thrownText(error: unknown): string {
  try {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  } catch {
    return "a value that cannot be written as text";
  }
}

/**
 * A layout's longest-words sample of one kind, with how it was made: generated
 * from its schema (`longestWordsSample`), then adjusted by the block's own
 * `longest` for that layout, if it has one. The hook is given a copy and is
 * checked against the generated sample (`hookProblems`): a refused hook's output
 * is not used, so the gallery and the browser scan never lay out a sample the
 * guard refused, and `checkBlock` reports it. A hook that throws is treated
 * the same way: this sample is the generated one, and the block's other samples
 * and every other block's are made as before.
 */
export function longestSampleDetail(
  block: SampledBlock,
  layoutId: string,
  kind: LongestWordsKind & { readonly characters: LongestWordsVariant },
): LongestSampleDetail {
  const layout = block.definition.layouts.find((candidate) => candidate.id === layoutId);
  if (!layout) throw new Error(`Block "${block.definition.type}" has no layout "${layoutId}".`);
  const generated = longestWordsSample(layout.schema, kind.characters, {
    optionalFields: kind.optionalFields,
  });
  const adjust = block.fixtures.longest?.[layoutId] as
    ((generated: unknown, kind: LongestWordsKind) => unknown) | undefined;
  if (!adjust) return { generated, refused: [], sample: generated };
  let adjusted: unknown;
  try {
    adjusted = adjust(structuredClone(generated), kind);
  } catch (error) {
    return { generated, refused: [], thrown: thrownText(error), sample: generated };
  }
  const refused = hookProblems({
    schema: layout.schema,
    generated,
    reference: longestWordsSample(layout.schema, kind.characters, { optionalFields: true }),
    adjusted,
  });
  return { generated, adjusted, refused, sample: refused.length === 0 ? adjusted : generated };
}

/** A layout's longest-words sample of one kind, as `longestSampleDetail` makes it. */
export const longestSampleOf = (
  block: SampledBlock,
  layoutId: string,
  kind: LongestWordsKind & { readonly characters: LongestWordsVariant },
): unknown => longestSampleDetail(block, layoutId, kind).sample;

/** Where a sample comes from. */
export type SampleKind = "starting" | "full" | "example" | "longest";

/** One content of one layout of a block, as the gallery shows it and the scan checks it. */
export interface BlockSample {
  /** Unique within the block's layout: "starting", "full", "longest-wide", "longest-wide-bare", "longest-picture-to-add", "longest-file-fails", "example-a-bakery". */
  readonly id: string;
  readonly layout: string;
  /** What the gallery calls it. */
  readonly name: string;
  readonly kind: SampleKind;
  /** For a longest-words sample, its characters ("wide", "japanese", "mixed"). */
  readonly variant?: LongestWordsVariant;
  /** For a longest-words sample, whether its optional fields are present. */
  readonly optionalFields?: boolean;
  /** The only markup the sample is scanned in, when it shows something only that markup draws. */
  readonly markup?: RenderMode;
  readonly props: unknown;
}

/** An example's name as an id: lowercase letters, digits and hyphens. */
const slug = (name: string): string =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "") || "example";

/**
 * Every sample of a block, layout by layout in the definition's order: the
 * starting content, the full sample and the four longest-words samples, and for
 * a layout with a picture the wide-letters one with every picture still to add
 * (`longestWithPicturesToAdd`) and with every picture's file failing to load
 * (`longestWithFilesThatFail`; both builder markup only); then the examples,
 * each in its own layout.
 */
export function blockSamples(block: SampledBlock): BlockSample[] {
  const { definition, fixtures } = block;
  const samples: BlockSample[] = [];
  for (const layout of definition.layouts) {
    samples.push({
      id: "starting",
      layout: layout.id,
      name: "Starting content",
      kind: "starting",
      props: definition.defaults(layout.id),
    });
    samples.push({
      id: "full",
      layout: layout.id,
      name: "Every field filled",
      kind: "full",
      props: fixtures.full[layout.id],
    });
    for (const longest of longestWordsKinds) {
      samples.push({
        id: `longest-${longest.id}`,
        layout: layout.id,
        name: longest.label,
        kind: "longest",
        variant: longest.characters,
        optionalFields: longest.optionalFields,
        props: longestSampleOf(block, layout.id, longest),
      });
    }
    const wide = longestWordsKinds.find((kind) => kind.id === "wide");
    const toAdd =
      wide && longestWithPicturesToAdd(layout.schema, longestSampleOf(block, layout.id, wide));
    if (wide && toAdd !== undefined) {
      samples.push({
        id: "longest-picture-to-add",
        layout: layout.id,
        name: "Longest words, pictures still to add with their longest notes",
        kind: "longest",
        variant: wide.characters,
        optionalFields: wide.optionalFields,
        markup: "builder",
        props: toAdd,
      });
    }
    const failing =
      wide &&
      longestWithFilesThatFail(layout.schema, longestSampleOf(block, layout.id, wide), "ast_fails");
    if (wide && failing !== undefined) {
      samples.push({
        id: "longest-file-fails",
        layout: layout.id,
        name: "Longest words, every picture's file failing to load",
        kind: "longest",
        variant: wide.characters,
        optionalFields: wide.optionalFields,
        markup: "builder",
        props: failing,
      });
    }
  }
  const taken = new Set(samples.map((sample) => `${sample.layout}/${sample.id}`));
  for (const example of fixtures.examples) {
    const base = `example-${slug(example.name)}`;
    let id = base;
    for (let count = 2; taken.has(`${example.layout}/${id}`); count += 1) id = `${base}-${count}`;
    taken.add(`${example.layout}/${id}`);
    samples.push({
      id,
      layout: example.layout,
      name: example.name,
      kind: "example",
      props: example.props,
    });
  }
  return samples;
}

/** The sample of a block with this layout and id, or `undefined`. */
export function findSample(
  block: SampledBlock,
  layout: string,
  id: string,
): BlockSample | undefined {
  return blockSamples(block).find((sample) => sample.layout === layout && sample.id === id);
}

/** A brand the gallery can show and the scan checks. */
export interface SampleBrand {
  readonly id: string;
  readonly label: string;
  readonly brand: Brand;
}

/**
 * The site model's test brand's colours (`makeTestBrand`): warm text on a light
 * background, a dark orange for buttons. Written out here, so the samples
 * entry does not load the site model's fixtures.
 */
const lightColors: Brand["color"] = {
  background: "#fffaf3",
  surface: "#ffffff",
  text: "#2b2118",
  mutedText: "#5f5040",
  primary: "#8a3b12",
  onPrimary: "#ffffff",
  accent: "#d9a441",
  border: "#e6d8c6",
};

const darkColors: Brand["color"] = {
  background: "#15181d",
  surface: "#20252d",
  text: "#f4efe6",
  mutedText: "#c4bcae",
  primary: "#f0b441",
  onPrimary: "#15181d",
  accent: "#5cc8a0",
  border: "#3a424d",
};

const brand = (look: Pick<Brand, "color" | "type" | "space" | "radius">): Brand => ({
  locked: false,
  ...look,
  voice: { tone: "Warm and down to earth", avoid: [] },
});

/**
 * The brands of the gallery's switcher and the scan: the test brand's colours
 * with a shipped pairing; a dark one that differs in every colour and font; and
 * the largest and smallest text and spacing a brand may choose, with the widest
 * and narrowest shipped fonts, and the largest once more with the fonts every
 * device has (whose widths differ from one device to the next). M2-T06 adds the
 * presets.
 */
export const sampleBrands: readonly SampleBrand[] = Object.freeze([
  {
    id: "standard",
    label: "Test brand",
    brand: brand({
      color: lightColors,
      type: { heading: "lora", body: "work-sans", scale: "default" },
      space: "normal",
      radius: "small",
    }),
  },
  {
    id: "contrast",
    label: "Dark, other fonts",
    brand: brand({
      color: darkColors,
      type: { heading: "fraunces", body: "dm-sans", scale: "default" },
      space: "normal",
      radius: "large",
    }),
  },
  {
    id: "largest",
    label: "Largest text and spacing",
    brand: brand({
      color: lightColors,
      type: { heading: "fraunces", body: "work-sans", scale: "large" },
      space: "airy",
      radius: "large",
    }),
  },
  {
    id: "smallest",
    label: "Smallest text and spacing",
    brand: brand({
      color: lightColors,
      type: { heading: "lora", body: "dm-sans", scale: "compact" },
      space: "tight",
      radius: "none",
    }),
  },
  {
    id: "largest-system",
    label: "Largest, fonts every device has",
    brand: brand({
      color: lightColors,
      type: { heading: "system-serif", body: "system-sans", scale: "large" },
      space: "airy",
      radius: "medium",
    }),
  },
] satisfies SampleBrand[]);

/** The brand with this id, or `undefined`. */
export const sampleBrand = (id: string): SampleBrand | undefined =>
  sampleBrands.find((entry) => entry.id === id);

/**
 * Pictures of four shapes for samples of the scan's own (a logo twenty times as
 * wide as it is high, one five times as high as it is wide, a square, a usual
 * logo), and two whose file fails to load (`ast_fails`, the shape of the
 * bakery's photo, and `ast_failswide`, fifty times as wide as it is high),
 * added to the sample site beside the bakery's own. Only the samples with every
 * picture's file failing ("longest-file-fails") use one of them.
 */
export const sampleAssets: Readonly<Record<string, Asset>> = Object.freeze(
  Object.fromEntries(
    (
      [
        ["ast_wide", "a", 4000, 200],
        ["ast_tall", "b", 200, 1000],
        ["ast_square", "c", 500, 500],
        ["ast_logo", "d", 360, 120],
        ["ast_fails", "e", 1600, 1067],
        ["ast_failswide", "f", 5000, 100],
      ] as const
    ).map(([id, digit, width, height]) => [
      id,
      {
        id,
        hash: digit.repeat(64),
        type: "image/png",
        width,
        height,
        bytes: 1000,
        name: `${id.slice(4)}.png`,
      } as Asset,
    ]),
  ),
);

/**
 * The address of a page in a sample: an anchor, so following a link in the
 * gallery leaves the sample where it is.
 */
export const samplePageAddress = (target: Page): string =>
  `#page-${target.slug === "" ? "home" : target.slug}`;

/** The sample pictures whose file fails to load. */
const failingAssets = new Set(["ast_fails", "ast_failswide"]);

/**
 * A picture's file in a sample: a plain picture of the asset's width and height,
 * written into the address itself. The fixture site's pictures have no files,
 * and a picture that loads shows the block as a visitor sees it. The pictures
 * whose file fails get an address the browser cannot draw: three bytes that are
 * not a PNG, failing at once, with no request a console would report.
 */
export const samplePictureAddress = (asset: Asset): string =>
  failingAssets.has(asset.id)
    ? "data:image/png;base64,AAAA"
    : "data:image/svg+xml," +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${asset.width}" height="${asset.height}" ` +
          `viewBox="0 0 ${asset.width} ${asset.height}"><rect width="100%" height="100%" fill="#c9b79c"/></svg>`,
      );

/**
 * The context a sample renders in: `site` (the site model's bakery fixture site,
 * whose pages and picture the fixtures name, in the brand shown), its home page,
 * in `mode`.
 */
export function sampleContext(site: Site, mode: RenderMode): RenderContext {
  const page = site.pages.find((candidate) => candidate.slug === "") ?? site.pages[0];
  if (!page) throw new Error("The sample site needs a page.");
  return {
    mode,
    site,
    page,
    pageAddress: samplePageAddress,
    pictureAddress: samplePictureAddress,
  };
}
