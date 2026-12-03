import type { ReactNode } from "react";

import { cx } from "@/ui/classes";

export interface GalleryExampleProps {
  /** The state shown: "Default", "Loading", "Off, says why". */
  caption: string;
  children: ReactNode;
  /** Let the example take a field's width instead of hugging its controls. */
  wide?: boolean;
  /** Let the example take the card's whole width (the workspace layout). */
  full?: boolean;
}

/** One state of a part in the /dev/ui gallery, with a caption above it. */
export function GalleryExample({
  caption,
  children,
  wide = false,
  full = false,
}: GalleryExampleProps) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-2", full ? "w-full" : wide && "w-full sm:w-72")}>
      <p className="text-small text-fg-faint">{caption}</p>
      <div className={wide || full ? "flex flex-col" : "flex flex-wrap items-center gap-3"}>
        {children}
      </div>
    </div>
  );
}
