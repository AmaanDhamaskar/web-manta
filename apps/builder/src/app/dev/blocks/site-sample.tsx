import { SectionRenderer, siteCatalogue } from "@builder/blocks/components";
import { brandVariables } from "@builder/blocks/definitions";
import { sampleAssets, sampleContext } from "@builder/blocks/samples";
import { sectionIdSchema, type Brand, type Section, type Site } from "@builder/site-model";
import { makeBakerySite } from "@builder/site-model/fixtures";

/** The id of the one section a sample renders. */
export const sampleSectionId = sectionIdSchema.parse("sec_sample");

/**
 * The site samples render in: the site model's bakery fixture site, whose pages,
 * section and picture the blocks' fixtures name, with the scan's pictures of
 * other shapes (`sampleAssets`), in `brand`. A developer page may use the
 * fixtures; product code does not.
 */
export function sampleSite(brand: Brand): Site {
  const site = makeBakerySite();
  return { ...site, assets: { ...site.assets, ...sampleAssets }, brand };
}

export interface SiteSampleProps {
  /** The block's type: "header". */
  type: string;
  layout: string;
  /** The section's content; the renderer checks it against the layout's schema. */
  props: unknown;
  brand: Brand;
  mode: "builder" | "export";
}

/**
 * One section of a block inside the site's root element, as the preview and the
 * exports draw a page: the brand's variables on the root, the section where its
 * block's placement puts it (a page's section inside `<main>`), in the bakery
 * fixture site the samples link to. A plain function of its props, so it renders
 * the same wherever it is called; the gallery calls it in a client component,
 * which builder markup needs (a picture's `onError` is a function).
 */
export function SiteSample({ type, layout, props, brand, mode }: SiteSampleProps) {
  const site = sampleSite(brand);
  const context = sampleContext(site, mode);
  const placement = siteCatalogue.block(type)?.definition.placement ?? "page";
  const section: Section = { id: sampleSectionId, block: type, layout, props };
  const rendered = (
    <SectionRenderer
      section={section}
      placement={placement}
      context={context}
      catalogue={siteCatalogue}
      // A page block's sample is alone on its page, so it leads it (its heading the page's h1).
      headingLevel={placement === "page" ? 1 : 2}
    />
  );
  return (
    <div
      className="sb-site"
      lang={typeof site.language === "string" ? site.language : undefined}
      style={brandVariables(brand)}
    >
      {placement === "page" ? (
        <main className="sb-main" id="main">
          {rendered}
        </main>
      ) : (
        rendered
      )}
    </div>
  );
}
