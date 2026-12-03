import { validateSection, type Placement, type Section } from "@builder/site-model";
import type { ReactNode } from "react";

import type { BlockCatalogue, HeadingLevel } from "../contract/renderable";
import { hasVisibleCharacter } from "../contract/text-to-fill";
import type { RenderContext } from "../contract/types";
import { sectionAnchor } from "./addresses";
import { nodeAttributes } from "./editing";

export interface SectionRendererProps {
  section: Section;
  /** Where the section is: the shared header, the shared footer, or a page. */
  placement: Placement;
  context: RenderContext;
  catalogue: BlockCatalogue;
  /** The level of the section's own heading: 1 for the page's lead section, else 2 (the default). */
  headingLevel?: HeadingLevel;
}

/** Reads a section's own field without throwing (a site read with problems may hold anything). */
export function readField(section: unknown, key: "id" | "hidden"): unknown {
  try {
    return section !== null && typeof section === "object"
      ? (section as Record<string, unknown>)[key]
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads text a site read with problems may not hold, without throwing: trimmed,
 * or "" when it has no character a person can see.
 */
function readText(from: unknown, key: string): string {
  try {
    const value =
      from !== null && typeof from === "object" ? (from as Record<string, unknown>)[key] : "";
    return typeof value === "string" && hasVisibleCharacter(value) ? value.trim() : "";
  } catch {
    return "";
  }
}

/**
 * The page's title as its one `<h1>`, visually hidden, for a page with no lead
 * section to give it one (no section is shown, or the lead section's component
 * failed); the site's name for a page whose title has no character a person can
 * see. Blocks given level 1 with no heading of their own write the same. The site
 * model accepts a title and a name of only spaces, so when neither can be seen
 * the heading still has a name: the words of the page's address ("cake-orders"
 * as "cake orders"), or "Home" for the home page, whose address is empty.
 */
export function PageTitleHeading({ context }: { context: RenderContext }) {
  const address = readText(context.page, "slug").replaceAll("-", " ").trim();
  const title =
    readText(context.page, "title") ||
    readText(context.site, "name") ||
    (hasVisibleCharacter(address) ? address : "Home");
  return <h1 className="sb-visually-hidden">{title}</h1>;
}

const faultMessage =
  "Something went wrong showing this section. It isn't your doing: undo your last change, or remove the section and add it again.";

/**
 * A plain note in place of a section that cannot be shown, for the owner in the
 * builder; nothing at all in an export.
 */
function SectionPlaceholder({
  id,
  detail,
  context,
}: {
  id: string | undefined;
  detail: string;
  context: RenderContext;
}) {
  if (context.mode === "export") return null;
  return (
    <div
      className="sb-section sb-placeholder"
      role="note"
      {...(id ? nodeAttributes(context, id) : {})}
    >
      <p className="sb-placeholder__title">This section can&apos;t be shown.</p>
      <p className="sb-placeholder__detail">{detail}</p>
    </div>
  );
}

/**
 * One section, through its block's component, inside an element that carries
 * `data-node-id` in the builder and the section's anchor on a page.
 *
 * A hidden section renders nothing. A section the registry cannot show (its block
 * or layout is not there, its content does not pass the layout's schema, its block
 * is not made for this place) and a component that throws render a plain
 * placeholder in the builder and nothing in an export (a lead section that
 * fails leaves the page's title as its `h1`). It never throws: a site read with
 * problems is still shown.
 */
export function SectionRenderer({
  section,
  placement,
  context,
  catalogue,
  headingLevel = 2,
}: SectionRendererProps) {
  if (readField(section, "hidden") === true) return null;
  const rawId = readField(section, "id");
  const id = typeof rawId === "string" ? rawId : undefined;

  const checked = validateSection(section, catalogue.registry, { placement });
  if (!checked.ok) {
    return <SectionPlaceholder id={id} detail={checked.error.message} context={context} />;
  }
  const { block: type, layout, props, id: sectionId } = checked.value;
  const block = catalogue.block(type);
  if (!block) {
    return (
      <SectionPlaceholder
        id={sectionId}
        detail="This kind of section isn't available. Choose another kind of section."
        context={context}
      />
    );
  }
  let content: ReactNode;
  try {
    content = block.render({ layout, props, sectionId, context, headingLevel });
  } catch {
    // The page keeps its one h1 when its lead section fails.
    return (
      <>
        {headingLevel === 1 ? <PageTitleHeading context={context} /> : null}
        <SectionPlaceholder id={sectionId} detail={faultMessage} context={context} />
      </>
    );
  }
  return (
    <div
      className={`sb-section sb-section--${type}`}
      {...(placement === "page" ? { id: sectionAnchor(sectionId) } : {})}
      {...nodeAttributes(context, sectionId)}
    >
      {content}
    </div>
  );
}
