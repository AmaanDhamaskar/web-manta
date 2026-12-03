import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BlockGallery } from "./block-gallery";
import { galleryBlock } from "./gallery-query";

export const metadata: Metadata = {
  title: "Site blocks",
  robots: { index: false },
};

// A developer page (M2-T07): one block of a site at a time, in every layout and
// sample, at a phone's and a desktop's width, in a brand and markup of your
// choice. The address names the block (/dev/blocks?block=hero; the first block
// when it names none, 404 when it names one that is not there). Each sample is
// drawn in a frame of its own, which the builder's styles cannot reach (see
// ./sample-frame.tsx). Not part of the product.
export default async function BlockGalleryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const block = galleryBlock(await searchParams);
  if (block === undefined) notFound();
  return (
    <main className="mx-auto flex max-w-[1400px] flex-col gap-6 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-large font-semibold text-fg-strong">Site blocks</h1>
        <p className="text-body text-fg">
          One block at a time, in every layout and sample, as the preview and the exports draw them.
          A page for developers; not part of the product.
        </p>
      </header>
      <BlockGallery initialBlock={block} />
    </main>
  );
}
