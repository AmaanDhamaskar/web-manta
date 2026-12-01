import type { Page, Section } from "@builder/site-model";

import type { BlockCatalogue } from "../contract/renderable";
import type { RenderContext } from "../contract/types";
import { SectionRenderer } from "./SectionRenderer";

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

/** A page's sections, in order, inside the page's `<main>`. Never throws, whatever a section holds. */
export function PageRenderer({ page, context, catalogue }: PageRendererProps) {
  let sections: readonly Section[] = [];
  try {
    sections = Array.isArray(page.sections) ? page.sections : [];
  } catch {
    sections = [];
  }
  const keys = sectionKeys(sections);
  return (
    <main className="sb-main" id="main">
      {sections.map((section, index) => (
        <SectionRenderer
          key={keys[index]}
          section={section}
          placement="page"
          context={context}
          catalogue={catalogue}
        />
      ))}
    </main>
  );
}
