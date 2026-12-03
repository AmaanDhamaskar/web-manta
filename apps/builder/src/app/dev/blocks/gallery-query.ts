// The gallery's address (/dev/blocks?block=…): which block it shows. One block at
// a time, so the page stays quick with every block of the catalogue in it; the
// address keeps the choice when the page is loaded again.

import { siteCatalogue } from "@builder/blocks/components";

/** The blocks the gallery can show, in the catalogue's order: each one's type and label. */
export const galleryBlocks = (): { type: string; label: string }[] =>
  siteCatalogue.blocks.map(({ definition }) => ({
    type: definition.type,
    label: definition.label,
  }));

export type GalleryBlockResult =
  { readonly ok: true; readonly block: string } | { readonly ok: false; readonly reason: string };

/**
 * The block a gallery address shows: the one it names, or the catalogue's first
 * when it names none; otherwise why it shows none, in words for the developer.
 */
export function resolveGalleryBlock(
  raw: Record<string, string | string[] | undefined>,
): GalleryBlockResult {
  const types = galleryBlocks().map((block) => block.type);
  const named = raw.block;
  if (named === undefined) {
    const first = types[0];
    return first === undefined
      ? { ok: false, reason: "The catalogue has no block." }
      : { ok: true, block: first };
  }
  if (typeof named !== "string") {
    return { ok: false, reason: "The address names more than one block; name one." };
  }
  return types.includes(named)
    ? { ok: true, block: named }
    : { ok: false, reason: `There is no block "${named}".` };
}

/**
 * The block a gallery address shows: the one it names, or the catalogue's first
 * when it names none; `undefined` when it names a block that is not there, or
 * names one more than once.
 */
export function galleryBlock(
  raw: Record<string, string | string[] | undefined>,
): string | undefined {
  const result = resolveGalleryBlock(raw);
  return result.ok ? result.block : undefined;
}

/** The gallery's address for one block. */
export const galleryHref = (type: string): string =>
  `/dev/blocks?${new URLSearchParams({ block: type }).toString()}`;
