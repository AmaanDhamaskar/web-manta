import type { Metadata } from "next";

import { UiGallery } from "./ui-gallery";

export const metadata: Metadata = {
  title: "Interface parts",
  robots: { index: false },
};

// A developer page (M0-T05, completed by M0-T07): every interface part in
// src/ui, in each of its states. Not part of the product.
export default function UiGalleryPage() {
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-large font-semibold text-fg-strong">Interface parts</h1>
        <p className="text-body text-fg">
          Every control the builder’s screens are made of, in each of its states. A page for
          developers; not part of the product.
        </p>
      </header>
      <UiGallery />
    </main>
  );
}
