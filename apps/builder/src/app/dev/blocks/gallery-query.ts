// The gallery's address (/dev/blocks?block=…): which block it shows. One block at
// a time, so the page stays quick with every block of the catalogue in it; the
// address keeps the choice when the page is loaded again.

import { siteCatalogue } from "@builder/blocks/components";

/**
 * The block a gallery address shows: the one it names, or the catalogue's first
 * when it names none; `undefined` when it names a block that is not there, or
 * names one more than once.
 */
export function galleryBlock(
  raw: Record<string, string | string[] | undefined>,
): string | undefined {
  const types = siteCatalogue.blocks.map((block) => block.definition.type);
  const named = raw.block;
  if (named === undefined) return types[0];
  return typeof named === "string" && types.includes(named) ? named : undefined;
}

/** The gallery's address for one block. */
export const galleryHref = (type: string): string =>
  `/dev/blocks?${new URLSearchParams({ block: type }).toString()}`;
