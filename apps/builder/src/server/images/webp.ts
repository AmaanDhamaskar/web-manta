// WebP: lossy (`VP8 `), lossless (`VP8L`) and extended (`VP8X`: alpha,
// animation, metadata).
//
// The RIFF size must fit in what is there (a larger one lies, or the file was
// cut short); bytes after it are left alone. Every chunk inside is walked by its
// declared size, each checked to fit in the RIFF. The size is read from the
// first chunk. An extended file's canvas must match its image when it is still,
// and an animated one must hold its animation's chunks: Chromium refuses to
// show either otherwise.

import { ascii, u16le, u24le, u32le, u8, type Bytes } from "./bytes";
import { damaged, picture, type HeaderRead } from "./types";

export const isWebp = (data: Bytes): boolean =>
  ascii(data, 0, 4) === "RIFF" && ascii(data, 8, 4) === "WEBP";

/** The size in a lossy (`VP8 `) or lossless (`VP8L`) image chunk. */
function size(data: Bytes, name: string, at: number, chunk: number): HeaderRead {
  if (name === "VP8 ") {
    // A frame tag (3 bytes, a key frame when its lowest bit is clear), the start code, then 14-bit sizes.
    const tag = u8(data, at);
    if (tag === undefined || chunk < 10) return damaged("webp: VP8 chunk cut short");
    if ((tag & 0x01) !== 0) return damaged("webp: VP8 first frame is not a key frame");
    if (data[at + 3] !== 0x9d || data[at + 4] !== 0x01 || data[at + 5] !== 0x2a) {
      return damaged("webp: VP8 start code");
    }
    const width = u16le(data, at + 6);
    const height = u16le(data, at + 8);
    if (width === undefined || height === undefined) return damaged("webp: VP8 chunk cut short");
    return picture("image/webp", width & 0x3fff, height & 0x3fff);
  }
  if (name === "VP8L") {
    // The signature byte, then 14 bits of width − 1, 14 of height − 1, one for alpha and 3 of version (0).
    const bits = u32le(data, at + 1);
    if (bits === undefined || chunk < 5) return damaged("webp: VP8L chunk cut short");
    if (data[at] !== 0x2f) return damaged("webp: VP8L signature");
    if (bits >>> 29 !== 0) return damaged("webp: VP8L version");
    return picture("image/webp", (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  return damaged("webp: unknown image chunk");
}

/** VP8X's flag for an animation, which must then have ANIM and ANMF chunks. */
const animationFlag = 0x02;

interface Chunk {
  name: string;
  /** Where its data starts. */
  at: number;
  size: number;
}

/**
 * An extended file's size: its canvas. A still one must hold an image chunk
 * of exactly the canvas's size; an animated one (its flag set) must hold the
 * animation's chunks. Chromium shows neither kind otherwise.
 */
function extendedSize(
  data: Bytes,
  header: Chunk,
  image: Chunk | undefined,
  animated: boolean,
): HeaderRead {
  // Flags (1), reserved (3), canvas width − 1 (24 bits), canvas height − 1 (24 bits).
  const flags = u8(data, header.at);
  const width = u24le(data, header.at + 4);
  const height = u24le(data, header.at + 7);
  if (flags === undefined || width === undefined || height === undefined || header.size < 10) {
    return damaged("webp: VP8X chunk cut short");
  }
  const canvas = picture("image/webp", width + 1, height + 1);
  if ((flags & animationFlag) !== 0) {
    return animated ? canvas : damaged("webp: VP8X says animated, with no ANIM and ANMF");
  }
  if (image === undefined) return damaged("webp: VP8X without an image");
  const frame = size(data, image.name, image.at, image.size);
  if (frame.kind !== "picture") return frame;
  if (frame.width !== width + 1 || frame.height !== height + 1) {
    return damaged("webp: VP8X canvas differs from its image");
  }
  return canvas;
}

export function readWebp(data: Bytes): HeaderRead {
  const riff = u32le(data, 4);
  if (riff === undefined) return damaged("webp: cut short");
  const end = 8 + riff;
  if (end > data.length) return damaged("webp: RIFF size runs past the end");
  if (riff < 4 + 8) return damaged("webp: RIFF too small for a chunk");

  // Every chunk, by its declared size (padded to even). Each step moves on at least 8 bytes.
  const riffData = data.subarray(0, end);
  let at = 12;
  let first: Chunk | undefined;
  let image: Chunk | undefined;
  let anim = false;
  let anmf = false;
  while (at < end) {
    const name = ascii(riffData, at, 4);
    const chunk = u32le(riffData, at + 4);
    if (name === undefined || chunk === undefined) return damaged("webp: cut short in a chunk");
    if (at + 8 + chunk > end) return damaged("webp: a chunk runs past the RIFF size");
    first ??= { name, at: at + 8, size: chunk };
    if (image === undefined && (name === "VP8 " || name === "VP8L")) {
      image = { name, at: at + 8, size: chunk };
    }
    if (name === "ANIM") anim = true;
    if (name === "ANMF") anmf = true;
    at += 8 + chunk + (chunk & 1);
  }
  if (first === undefined) return damaged("webp: no chunk");
  if (first.name === "VP8X") return extendedSize(riffData, first, image, anim && anmf);
  return size(riffData, first.name, first.at, first.size);
}
