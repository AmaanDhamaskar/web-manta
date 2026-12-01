// One stylesheet for a site: the base styles, the primitives', and each block's
// own, in that order. The preview puts it in a `<style>` element; the static
// export writes it as one file; the React export writes each part as its own file.

import type { Brand } from "@builder/site-model";

import { brandToCss } from "../brand/brand-to-css";
import { primitiveStyles } from "../primitives/styles";
import { baseStyles } from "./base-styles";

/** What the stylesheet needs to know of a block: its type and its CSS. */
export interface StyledBlock {
  readonly definition: { readonly type: string };
  readonly styles: string;
}

/**
 * The CSS for a site built from `blocks`: the base and primitive styles, then each
 * block's stylesheet once, in the order given. Pass only the blocks a site uses
 * (see `blockTypesIn`) to leave the others out of an export.
 */
export function siteStylesheet(blocks: Iterable<StyledBlock>): string {
  const parts = [baseStyles, primitiveStyles];
  const seen = new Set<string>();
  for (const block of blocks) {
    if (seen.has(block.definition.type)) continue;
    seen.add(block.definition.type);
    parts.push(`/* ${block.definition.type} */\n${block.styles.trim()}\n`);
  }
  return parts.map((part) => part.trim()).join("\n\n") + "\n";
}

/** The block types a site uses, in the order its sections appear: the header, the pages', the footer. */
export function blockTypesIn(site: {
  shared: { header: { block: string }; footer: { block: string } };
  pages: readonly { sections: readonly { block: string }[] }[];
}): string[] {
  const types = [
    site.shared.header.block,
    ...site.pages.flatMap((page) => page.sections.map((section) => section.block)),
    site.shared.footer.block,
  ];
  return [...new Set(types)];
}

/**
 * What a whole page needs around the site's root, for the preview's own root
 * layout and every page an export writes: no margin on the body, the brand's
 * variables and background on the document itself (so the colour beyond the site,
 * when a phone scrolls past an edge, is the site's), and a root at least as tall
 * as the screen. Only validated brand values are written (`brandToCss`). Put it in
 * the head before `siteStylesheet`, beside `<html lang>` and the viewport tag.
 */
export function documentStylesheet(brand: Brand): string {
  const variables = brandToCss(brand)
    .split("\n")
    .map((line) => `  ${line}`)
    .join("\n");
  return (
    `:root {\n${variables}\n  background-color: var(--site-color-background);\n}\n\n` +
    `body {\n  margin: 0;\n}\n\n` +
    `.sb-site {\n  min-height: 100vh;\n  min-height: 100dvh;\n}\n`
  );
}
