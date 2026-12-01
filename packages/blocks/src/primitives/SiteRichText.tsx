import type { Path, RichText } from "@builder/site-model";
import { Fragment, type ReactNode } from "react";

import type { RenderContext } from "../contract/types";
import { editable } from "../render/editing";
import { parseRichText, type Inline } from "./rich-text";

export interface SiteRichTextProps {
  text: RichText;
  context: RenderContext;
  /** The field's path inside the section's properties, for `data-field`. */
  field: Path;
  className?: string;
}

function renderInline(nodes: readonly Inline[]): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return <Fragment key={index}>{node.value}</Fragment>;
      case "break":
        return <br key={index} />;
      case "strong":
        return <strong key={index}>{renderInline(node.children)}</strong>;
      case "em":
        return <em key={index}>{renderInline(node.children)}</em>;
      case "link":
        return node.href === undefined ? (
          <span key={index} className="sb-link--inert">
            {renderInline(node.children)}
          </span>
        ) : (
          <a key={index} className="sb-link" href={node.href}>
            {renderInline(node.children)}
          </a>
        );
    }
  });
}

/**
 * Formatted text (bold, italic, links, lists; see ./rich-text.ts) as paragraphs
 * and lists. Words are text, never markup; a link whose address
 * `isSafeLinkAddress` refuses once decoded is shown as its words. Empty text
 * renders nothing.
 */
export function SiteRichText({ text, context, field, className }: SiteRichTextProps) {
  const blocks = parseRichText(text);
  if (blocks.length === 0) return null;
  return (
    <div
      className={["sb-rich-text", className].filter(Boolean).join(" ")}
      {...editable(context, field)}
    >
      {blocks.map((block, index) => {
        if (block.type === "paragraph") return <p key={index}>{renderInline(block.children)}</p>;
        const items = block.items.map((item, itemIndex) => (
          <li key={itemIndex}>{renderInline(item)}</li>
        ));
        return block.ordered ? (
          <ol key={index} {...(block.start === undefined ? {} : { start: block.start })}>
            {items}
          </ol>
        ) : (
          <ul key={index}>{items}</ul>
        );
      })}
    </div>
  );
}
