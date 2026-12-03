"use client";

import { useSearchParams } from "next/navigation";

import { galleryBlocks, galleryHref, resolveGalleryBlock } from "./gallery-query";
import { queryRecord } from "./sample-query";

// What /dev/blocks shows when its address names a block that is not there (the
// page calls `notFound()`, and the response is a 404): what is wrong, and a
// link to each block in the gallery. A not-found page is given no props, so it
// reads the address's query itself and asks the same question the page did.
// Kept inside dev/blocks/, since each not-found file is sent with every route
// under its folder; /dev/blocks/sample has its own (./sample/not-found.tsx).
export default function BlockNotFound() {
  const result = resolveGalleryBlock(queryRecord(useSearchParams()));
  const blocks = galleryBlocks();
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-large font-semibold text-fg-strong">Block not found</h1>
        <p className="text-body text-fg">
          {result.ok ? "The address does not name a block." : result.reason}
        </p>
      </div>
      <nav aria-labelledby="gallery-blocks" className="flex flex-col gap-2">
        <h2 id="gallery-blocks" className="text-body font-semibold text-fg-strong">
          Blocks in the gallery
        </h2>
        <ul className="flex flex-col gap-1.5">
          {blocks.map((block) => (
            <li key={block.type} className="text-body text-fg">
              <a className="font-medium text-fg-strong underline" href={galleryHref(block.type)}>
                {block.type}
              </a>
              : {block.label}
            </li>
          ))}
        </ul>
      </nav>
    </main>
  );
}
