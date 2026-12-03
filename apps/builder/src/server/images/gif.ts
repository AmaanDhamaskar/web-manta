// GIF (still or animated).
//
// The size is the logical screen's (the six bytes after the signature), grown
// to the first frame's right and bottom edges where that frame reaches past it,
// as Chromium shows it. So a screen of 0 × 0 takes the first frame's edges; it
// is refused only when those are zero too. Every frame's edges are also
// reported (`frames`), so that the store's limits apply to whatever any frame
// asks a decoder for, not only to the size shown. The blocks after it (extensions and images, each a run of length-prefixed
// sub-blocks) are walked to the trailer, each checked to fit. A file that ends
// before its trailer was cut short (a frame or more may be missing), even when
// it ends between two blocks.

import { ascii, u16le, u8, type Bytes } from "./bytes";
import { damaged, picture, type FrameBounds, type HeaderRead } from "./types";

export const isGif = (data: Bytes): boolean => {
  const signature = ascii(data, 0, 6);
  return signature === "GIF87a" || signature === "GIF89a";
};

/** The size of a colour table given a packed field whose top bit says one follows. */
const colourTable = (packed: number): number =>
  packed & 0x80 ? 3 * 2 ** ((packed & 0x07) + 1) : 0;

/** Skips a run of sub-blocks starting at `at`; the position after its zero-length end, or undefined if it runs past the end. */
function skipSubBlocks(data: Bytes, at: number): number | undefined {
  let position = at;
  // Each step moves on at least one byte.
  while (position < data.length) {
    const size = data[position] as number;
    position += 1;
    if (size === 0) return position;
    position += size;
  }
  return undefined;
}

export function readGif(data: Bytes): HeaderRead {
  const width = u16le(data, 6);
  const height = u16le(data, 8);
  const packed = u8(data, 10);
  if (width === undefined || height === undefined || packed === undefined || data.length < 13) {
    return damaged("gif: cut short in the logical screen");
  }

  let at = 13 + colourTable(packed);
  if (at > data.length) return damaged("gif: cut short in the colour table");
  let images = 0;
  let shown = { width, height };
  const frames: FrameBounds = { side: 0, pixels: 0 };
  while (at < data.length) {
    const introducer = data[at] as number;
    if (introducer === 0x3b) {
      return images > 0
        ? picture("image/gif", shown.width, shown.height, frames)
        : damaged("gif: no image");
    }
    let next: number | undefined;
    if (introducer === 0x21) {
      // Extension: its label, then sub-blocks.
      next = at + 2 <= data.length ? skipSubBlocks(data, at + 2) : undefined;
    } else if (introducer === 0x2c) {
      // Image: a 10-byte descriptor, a local colour table, the code size, then sub-blocks.
      const left = u16le(data, at + 1);
      const top = u16le(data, at + 3);
      const frameWidth = u16le(data, at + 5);
      const frameHeight = u16le(data, at + 7);
      const local = u8(data, at + 9);
      if (
        left === undefined ||
        top === undefined ||
        frameWidth === undefined ||
        frameHeight === undefined ||
        local === undefined
      ) {
        return damaged("gif: cut short in an image descriptor");
      }
      // Each edge is at most 2 × 65,535, so nothing here can overflow.
      const right = left + frameWidth;
      const bottom = top + frameHeight;
      frames.side = Math.max(frames.side, right, bottom);
      frames.pixels = Math.max(frames.pixels, right * bottom);
      if (images === 0) {
        shown = { width: Math.max(width, right), height: Math.max(height, bottom) };
      }
      const codeSize = at + 10 + colourTable(local);
      next = codeSize + 1 <= data.length ? skipSubBlocks(data, codeSize + 1) : undefined;
      if (next !== undefined) images += 1;
    } else {
      return damaged("gif: unknown block");
    }
    if (next === undefined) return damaged("gif: a block runs past the end");
    at = next;
  }
  return damaged("gif: stops before the trailer");
}
