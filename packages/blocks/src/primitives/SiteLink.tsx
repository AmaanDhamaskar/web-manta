import type { Link, Path } from "@builder/site-model";
import type { ReactNode } from "react";

import type { RenderContext } from "../contract/types";
import { isCurrentPage, linkHref } from "../render/addresses";
import { editable } from "../render/editing";

export interface SiteLinkProps {
  link: Link;
  context: RenderContext;
  /** The link field's path inside the section's properties, for `data-field`. */
  field: Path;
  className?: string;
  /** Shown instead of the link's own words, such as a logo with the business name beside it. */
  children?: ReactNode;
}

/**
 * A link: its words, leading where its target says, through the context (a page's
 * address comes from the caller). A target that leads nowhere (a page or section
 * the site does not have, an address `isSafeLinkAddress` refuses) is shown as its
 * words, not clickable. A link to the page being rendered is marked as the current
 * page. Links to phone numbers and email addresses open the visitor's own app.
 */
export function SiteLink({ link, context, field, className, children }: SiteLinkProps) {
  const href = linkHref(link.to, context);
  const content = children ?? link.label;
  const classes = ["sb-link", className].filter(Boolean).join(" ");
  if (href === undefined) {
    return (
      <span className={`${classes} sb-link--inert`} {...editable(context, field)}>
        {content}
      </span>
    );
  }
  return (
    <a
      className={classes}
      href={href}
      {...(isCurrentPage(link.to, context) ? { "aria-current": "page" as const } : {})}
      {...editable(context, field)}
    >
      {content}
    </a>
  );
}
