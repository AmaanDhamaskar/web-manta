import type { Metadata } from "next";

import { BlockGallery } from "./block-gallery";

export const metadata: Metadata = {
  title: "Site blocks",
  robots: { index: false },
};

// A developer page (M2-T07): every block of a site, in every layout and sample,
// at a phone's and a desktop's width, in a brand and markup of your choice. Each
// sample is drawn in a frame of its own, which the builder's styles cannot reach
// (see ./sample-frame.tsx). Not part of the product.
export default function BlockGalleryPage() {
  return (
    <main className="mx-auto flex max-w-[1400px] flex-col gap-6 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-large font-semibold text-fg-strong">Site blocks</h1>
        <p className="text-body text-fg">
          Every block, layout and sample, as the preview and the exports draw them. A page for
          developers; not part of the product.
        </p>
      </header>
      <BlockGallery />
    </main>
  );
}
