import { validateSection, type Page, type Section } from "@builder/site-model";

import type { BlockCatalogue } from "../contract/renderable";
import type { RenderContext } from "../contract/types";
import { PageTitleHeading, readField, SectionRenderer } from "./SectionRenderer";

export interface PageRendererProps {
  page: Page;
  context: RenderContext;
  catalogue: BlockCatalogue;
}

/**
 * A key for each section: its id, so React keeps a section's elements when it
 * moves; its position for one with no id it can be read by, or whose id an
 * earlier section already has (a site read with problems).
 */
function sectionKeys(sections: readonly unknown[]): string[] {
  const seen = new Set<string>();
  return sections.map((section, index) => {
    let id: unknown;
    try {
      id = (section as { id?: unknown } | null)?.id;
    } catch {
      id = undefined;
    }
    const key = typeof id === "string" && !seen.has(id) ? id : `#${index}`;
    seen.add(key);
    return key;
  });
}

/**
 * The position of the page's lead section, whose heading is the page's one `<h1>`:
 * the first section that is shown (not hidden, its block in the catalogue, its
 * content accepted by `validateSection`), or -1 for none. It does not depend on
 * the mode, so the preview and an export choose the same section.
 */
export function leadSectionIndex(sections: readonly Section[], catalogue: BlockCatalogue): number {
  return sections.findIndex((section) => {
    if (readField(section, "hidden") === true) return false;
    const checked = validateSection(section, catalogue.registry, { placement: "page" });
    return checked.ok && catalogue.block(checked.value.block) !== undefined;
  });
}

/**
 * A page's sections, in order, inside the page's `<main>`; the lead section's
 * heading at level 1, every other's at 2. A page with no section shown (empty,
 * or every section hidden or unshowable) gets the page's title as a visually
 * hidden `h1`, so every page has exactly one. Never throws, whatever a section holds.
 */
export function PageRenderer({ page, context, catalogue }: PageRendererProps) {
  let sections: readonly Section[] = [];
  try {
    sections = Array.isArray(page.sections) ? page.sections : [];
  } catch {
    sections = [];
  }
  const keys = sectionKeys(sections);
  const lead = leadSectionIndex(sections, catalogue);
  return (
    <main className="sb-main" id="main">
      {lead === -1 ? <PageTitleHeading context={context} /> : null}
      {sections.map((section, index) => (
        <SectionRenderer
          key={keys[index]}
          section={section}
          placement="page"
          context={context}
          catalogue={catalogue}
          headingLevel={index === lead ? 1 : 2}
        />
      ))}
    </main>
  );
}
