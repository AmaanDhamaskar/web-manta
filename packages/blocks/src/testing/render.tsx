// Rendering one block's section for a test, inside a site root like the real
// renderer's, in the bakery fixture site, the site fixtures link to.

import {
  assetFileName,
  sectionIdSchema,
  type BlockRegistry,
  type Page,
  type Section,
  type Site,
} from "@builder/site-model";
import { makeBakerySite } from "@builder/site-model/fixtures";
import { render, type RenderResult } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";

import type { BlockCatalogue, HeadingLevel, RenderableBlock } from "../contract/renderable";
import type { RenderContext, RenderMode } from "../contract/types";
import { blockRegistry } from "../definitions";
import { SectionRenderer } from "../render/SectionRenderer";

/** The id every sample section has. */
export const sampleSectionId = "sec_sample";

/** The address of a page in the tests: "/" for the home page, "/menu" for the others. */
export const testPageAddress = (target: Page): string =>
  target.slug === "" ? "/" : `/${target.slug}`;

/** The context the tests render in: the bakery site, its home page unless another is given. */
export function testContext(
  options: { mode?: RenderMode; site?: Site; page?: Page | undefined } = {},
): RenderContext {
  const site = options.site ?? makeBakerySite();
  const page = options.page ?? site.pages[0];
  if (!page) throw new Error("A test site needs a page.");
  return {
    mode: options.mode ?? "builder",
    site,
    page,
    pageAddress: testPageAddress,
    pictureAddress: (asset) => `/pictures/${assetFileName(asset)}`,
  };
}

/** A catalogue that draws one block, over a registry that has it (the real one by default). */
export function catalogueOf(
  block: RenderableBlock,
  registry: BlockRegistry = blockRegistry,
): BlockCatalogue {
  return {
    registry,
    block: (type) => (type === block.definition.type ? block : undefined),
    blocks: [block],
  };
}

export interface SampleOptions {
  block: RenderableBlock;
  layout: string;
  props: unknown;
  mode?: RenderMode;
  registry?: BlockRegistry;
  context?: RenderContext;
  /** The level the renderer gives the section's heading; 2 when left out, as the renderer does. */
  headingLevel?: HeadingLevel;
}

/** The sample section inside a site root, where the block's placement puts it. */
function sampleElement({
  block,
  layout,
  props,
  mode,
  registry,
  context,
  headingLevel,
}: SampleOptions) {
  const renderContext = context ?? testContext(mode === undefined ? {} : { mode });
  const placement = block.definition.placement;
  const sample: Section = {
    id: sectionIdSchema.parse(sampleSectionId),
    block: block.definition.type,
    layout,
    props,
  };
  const section = (
    <SectionRenderer
      section={sample}
      placement={placement}
      context={renderContext}
      catalogue={catalogueOf(block, registry)}
      {...(headingLevel === undefined ? {} : { headingLevel })}
    />
  );
  return (
    <div className="sb-site" lang="en">
      {placement === "page" ? <main className="sb-main">{section}</main> : section}
    </div>
  );
}

/** Renders a block's section into the test document, as the preview would. */
export const renderSample = (options: SampleOptions): RenderResult =>
  render(sampleElement(options));

/** A block's section as HTML, as an export writes it with `react-dom/server`. */
export const sampleMarkup = (options: SampleOptions): string =>
  renderToStaticMarkup(sampleElement(options));
