import type { ReactNode } from "react";

export interface GallerySectionProps {
  /** A plain heading: "Buttons". Also the section's id, in lower case with hyphens. */
  title: string;
  /** One line on when to use the part. */
  description: string;
  children: ReactNode;
}

/** One part of the /dev/ui gallery: a card with a heading, a line of guidance and its examples. */
export function GallerySection({ title, description, children }: GallerySectionProps) {
  const id = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return (
    <section
      aria-labelledby={`${id}-title`}
      data-gallery-section={id}
      className="flex flex-col gap-5 rounded-window bg-surface p-4 shadow-card sm:p-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="text-large font-semibold text-fg-strong">
          {title}
        </h2>
        <p className="text-body text-fg">{description}</p>
      </div>
      <div className="flex flex-wrap items-start gap-x-8 gap-y-6">{children}</div>
    </section>
  );
}
