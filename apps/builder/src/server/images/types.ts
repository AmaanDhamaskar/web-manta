import type { AssetType } from "@builder/site-model";

/**
 * Why bytes were not taken as a picture:
 * - `not-a-picture`: no picture format v0 knows starts this way (text, a
 *   document, a page, an empty upload);
 * - `drawing`: an SVG drawing, refused in v0 (it can carry scripts and links to
 *   elsewhere, and exports ship pictures as they are);
 * - `other-format`: a picture in a format v0 does not accept (AVIF, HEIC, BMP,
 *   TIFF, an icon, JPEG XL);
 * - `jpeg-kind`: a JPEG of a kind the builder does not accept (lossless,
 *   arithmetic-coded, hierarchical, or with samples of more than 8 bits);
 * - `damaged`: it starts as an accepted format, but its header lies, is cut
 *   short, or the file stops before its last part.
 */
export type RefusedReason = "not-a-picture" | "drawing" | "other-format" | "jpeg-kind" | "damaged";

export type HeaderRead =
  | {
      kind: "picture";
      type: AssetType;
      /**
       * In pixels, as Chromium shows it (a JPEG's or a PNG's EXIF orientation
       * applied; a GIF grown to its first frame): whole numbers from 1.
       */
      width: number;
      height: number;
      /**
       * A GIF's frames: the most any one of them asks a decoder for, from its
       * position and size: the larger of its right and bottom edges, and the
       * area to those edges. Absent for the other formats, whose image is
       * the picture's size.
       */
      frames?: FrameBounds;
    }
  | {
      kind: "refused";
      reason: RefusedReason;
      /** What was wrong, for the server's log only. */
      detail: string;
    };

export interface FrameBounds {
  side: number;
  pixels: number;
}

export const damaged = (detail: string): HeaderRead => ({
  kind: "refused",
  reason: "damaged",
  detail,
});

export const otherFormat = (detail: string): HeaderRead => ({
  kind: "refused",
  reason: "other-format",
  detail,
});

/** Dimensions read from a header, refused unless both are whole numbers from 1. */
export function picture(
  type: AssetType,
  width: number,
  height: number,
  frames?: FrameBounds,
): HeaderRead {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    return damaged(`${type}: zero size`);
  }
  return frames === undefined
    ? { kind: "picture", type, width, height }
    : { kind: "picture", type, width, height, frames };
}
