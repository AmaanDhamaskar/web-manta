// Where links and pictures lead, worked out from the render context. React-free,
// so the checks and the exports can ask the same questions the renderer does.

import {
  isSafeLinkAddress,
  type Image,
  type LinkTarget,
  type Page,
  type Section,
} from "@builder/site-model";

import type { RenderContext } from "../contract/types";

/** A URL scheme at the start of an address: "https:", "javascript:". */
const scheme = /^[a-z][a-z0-9+.-]*:/iu;

/**
 * Whitespace of any kind or a control character. Chromium skips U+0000 to U+0020
 * at the start of an address and deletes tabs and line breaks inside it, so
 * " javascript:…" and "java\tscript:…" lead to a script. A page's slug holds
 * neither: lowercase letters, digits and hyphens (docs/decisions.md, M2-T08).
 */
const spaceOrControl = /[\s\p{Cc}]/u;

/**
 * Two slashes at the start, forward or back: Chromium reads "//", "/\", "\\" and
 * "\/" there as the start of another site's address.
 */
const otherSite = /^[/\\]{2}/u;

/**
 * An address the caller's page function gave, checked: one with whitespace or a
 * control character anywhere, or two slashes at the start, gets no link; an
 * address with a scheme must pass `isSafeLinkAddress` like any other (a function
 * that returns "javascript:…" gets no link); one without (a path, "#top") is the
 * site's own.
 */
function ownAddress(address: unknown): string | undefined {
  if (typeof address !== "string" || address === "") return undefined;
  if (spaceOrControl.test(address) || otherSite.test(address)) return undefined;
  if (scheme.test(address) && !isSafeLinkAddress(address)) return undefined;
  return address;
}

/** The page of the site that holds a section, with the section, or `undefined`. */
function findSection(
  context: RenderContext,
  sectionId: string,
): { page: Page; section: Section } | undefined {
  for (const page of context.site.pages) {
    const section = page.sections.find((candidate) => candidate.id === sectionId);
    if (section) return { page, section };
  }
  return undefined;
}

/**
 * The address a link target leads to on the page being rendered, or `undefined`
 * when it leads nowhere a person can go: a page or a section the site does not
 * have (a section in the shared header or footer is not on a page), a hidden
 * section, or an address `isSafeLinkAddress` refuses. Every address that comes from
 * content (a web address, a phone number, an email address) is checked as it will
 * be written into the `href`, whatever the field's own schema already said.
 */
export function linkHref(target: LinkTarget, context: RenderContext): string | undefined {
  try {
    switch (target.kind) {
      case "page": {
        const page = context.site.pages.find((candidate) => candidate.id === target.pageId);
        return page ? ownAddress(context.pageAddress(page, context.page)) : undefined;
      }
      case "section": {
        const found = findSection(context, target.sectionId);
        if (!found || found.section.hidden === true) return undefined;
        const anchor = `#${sectionAnchor(found.section.id)}`;
        if (found.page.id === context.page.id) return anchor;
        const page = ownAddress(context.pageAddress(found.page, context.page));
        return page === undefined ? undefined : `${page}${anchor}`;
      }
      case "url":
        return safe(target.href);
      case "phone":
        // A phone number as people write it, without its spaces: "tel:(0113)496-0000".
        return safe(`tel:${target.number.replace(/\s+/gu, "")}`);
      case "email":
        return safe(`mailto:${target.address}`);
      default:
        return undefined;
    }
  } catch {
    // A target or a context that is not what its type says (a site read with
    // problems, a caller's function that throws) leads nowhere.
    return undefined;
  }
}

const safe = (address: string): string | undefined =>
  isSafeLinkAddress(address) ? address : undefined;

/** Whether a link leads to the page being rendered (it gets `aria-current="page"`). */
export function isCurrentPage(target: LinkTarget, context: RenderContext): boolean {
  return target.kind === "page" && target.pageId === context.page.id;
}

/**
 * The `id` a section's element carries, which a link to the section names after
 * `#`. Section ids are lowercase letters, digits and one underscore, so the id is
 * the section's id as it is.
 */
export const sectionAnchor = (sectionId: string): string => sectionId;

/** A picture that can be shown: the address of its file and its stored size. */
export interface PictureSource {
  readonly src: string;
  readonly width: number;
  readonly height: number;
}

/**
 * Where a picture's file is and how large it is, or `undefined` when it cannot be
 * shown: it has no file yet, its file is not among the site's pictures, or the
 * caller's `pictureAddress` says the file cannot be served.
 */
export function pictureSource(picture: Image, context: RenderContext): PictureSource | undefined {
  try {
    const assetId = picture.assetId;
    if (assetId === undefined || !Object.hasOwn(context.site.assets, assetId)) return undefined;
    const asset = context.site.assets[assetId];
    if (!asset) return undefined;
    const src = context.pictureAddress(asset);
    if (typeof src !== "string" || src === "") return undefined;
    if (scheme.test(src) && !/^(?:https?|data|blob):/iu.test(src)) return undefined;
    return { src, width: asset.width, height: asset.height };
  } catch {
    return undefined;
  }
}
