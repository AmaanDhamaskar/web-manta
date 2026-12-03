import type { Asset, Page, Site } from "@builder/site-model";

import { brandVariables } from "../brand/brand-to-css";
import type { BlockCatalogue } from "../contract/renderable";
import type { RenderContext, RenderMode } from "../contract/types";
import { PageRenderer } from "./PageRenderer";
import { SectionRenderer } from "./SectionRenderer";

export interface SiteRendererProps {
  site: Site;
  /** The page to render: one of `site.pages`. */
  page: Page;
  /** `"builder"` for the preview (editing attributes and placeholders), `"export"` for a download. */
  mode: RenderMode;
  /** How a link on page `from` writes the address of page `target`. */
  pageAddress: RenderContext["pageAddress"];
  /** The address of a picture's file, or `undefined` when it cannot be served. */
  pictureAddress: (asset: Asset) => string | undefined;
  /** The registry and components to draw with: `siteCatalogue` from the components entry. */
  catalogue: BlockCatalogue;
}

/**
 * One page of a site: the shared header, the page's sections in order and the
 * shared footer, inside the site's root element, which carries the brand as
 * `--site-*` variables and the site's language.
 *
 * The caller adds the CSS: `siteStylesheet(…)` and, for shipped fonts,
 * `fontFaceCss(…)` (in a `<style>` element for the preview, as files for an export).
 */
export function SiteRenderer({
  site,
  page,
  mode,
  pageAddress,
  pictureAddress,
  catalogue,
}: SiteRendererProps) {
  const context: RenderContext = { mode, site, page, pageAddress, pictureAddress };
  return (
    <div
      className="sb-site"
      lang={typeof site.language === "string" ? site.language : undefined}
      style={brandVariables(site.brand)}
    >
      <SectionRenderer
        section={site.shared.header}
        placement="header"
        context={context}
        catalogue={catalogue}
      />
      <PageRenderer page={page} context={context} catalogue={catalogue} />
      <SectionRenderer
        section={site.shared.footer}
        placement="footer"
        context={context}
        catalogue={catalogue}
      />
    </div>
  );
}
