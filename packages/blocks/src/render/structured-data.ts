// The hook for structured data (JSON-LD): a block that has something to tell
// search engines (an FAQ, a menu, a location) defines `structuredData` on its
// definition; this collects it for one page, and writes one object as the text of
// a `<script type="application/ld+json">` element for the page's head. No block
// defines it yet (M2-T02 to M2-T04 do).

import {
  validateSection,
  type BlockRegistry,
  type Page,
  type Placement,
  type Section,
  type Site,
} from "@builder/site-model";

import type { StructuredData, TypedBlockDefinition } from "../contract/types";

type WithStructuredData = Pick<TypedBlockDefinition, "structuredData">;
type HookContent = Parameters<NonNullable<WithStructuredData["structuredData"]>>[0];

/** A reader for each of a page's sections; none when the page's sections cannot be read. */
function pageSections(page: Page): (() => Section)[] {
  try {
    return Array.isArray(page.sections) ? page.sections.map((section) => () => section) : [];
  } catch {
    return [];
  }
}

/** Whether a value is a promise, or any other object with a `then` to call. */
function isThenable(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

/**
 * The structured data of every section on a page, the shared header and footer
 * included, in the order they appear: only sections that fit their block and
 * their place (checked with `validateSection` and the placement, as the renderer
 * checks them, so a section that is not shown says nothing) and are not hidden.
 * A block's function that throws, returns a promise, or returns something whose
 * JSON is not one object, adds nothing. Never throws.
 */
export function structuredDataFor(
  site: Site,
  page: Page,
  registry: BlockRegistry,
): StructuredData[] {
  const found: StructuredData[] = [];
  // Each section is read inside a guard: a site read with problems may lack any
  // of them, or hold something that throws when read.
  const sections: [() => Section, Placement][] = [
    [() => site.shared.header, "header"],
    ...pageSections(page).map((read): [() => Section, Placement] => [read, "page"]),
    [() => site.shared.footer, "footer"],
  ];
  for (const [read, placement] of sections) {
    try {
      const section = read();
      if (section.hidden === true) continue;
      const definition = registry.get(section.block) as (WithStructuredData & object) | undefined;
      const hook = definition?.structuredData;
      if (!hook) continue;
      const checked = validateSection(section, registry, { placement });
      if (!checked.ok) continue;
      const data: unknown = hook(
        // Content `validateSection` accepted for this block and layout.
        { layout: checked.value.layout, props: checked.value.props } as HookContent,
        { site, page },
      );
      // A promise (an async hook) would be written as {}: the hook must answer at once.
      if (isThenable(data)) continue;
      const json = data === undefined ? undefined : JSON.stringify(data);
      // What is written is the JSON, so the JSON is what must be one object (a
      // `toJSON` may turn an object into an array or a string).
      const written: unknown = json === undefined ? undefined : JSON.parse(json);
      if (written !== null && typeof written === "object" && !Array.isArray(written)) {
        found.push(written as StructuredData);
      }
    } catch {
      // A fault in one block's hook leaves that block's data out, nothing more.
    }
  }
  return found;
}

/**
 * One structured-data object as the text of a `<script type="application/ld+json">`
 * element: JSON with `<`, `>`, `&` and the two line separators JavaScript reads as
 * line ends written as escapes, so no text in it can close the element.
 */
export function structuredDataScript(data: StructuredData): string {
  return JSON.stringify(data).replace(/[<>&\u2028\u2029]/gu, (character) => {
    return `\\u${(character.codePointAt(0) ?? 0).toString(16).padStart(4, "0")}`;
  });
}
