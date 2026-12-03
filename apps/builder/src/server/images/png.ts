// PNG (and APNG, which is a PNG to every reader that doesn't animate it).
//
// The signature, then the `IHDR` chunk, which must come first, hold exactly 13
// bytes and carry a CRC that matches; then every chunk is walked by its
// declared length, each checked to fit in what is there, up to `IEND`. A file
// that stops before `IEND` was cut short. Bytes after `IEND` are left alone, as
// browsers leave them.
//
// The first `eXIf` chunk before the image data holds EXIF data (a TIFF header,
// with no "Exif\0\0" before it); an orientation of 5 to 8 there swaps width and
// height, as Chromium shows it. An `eXIf` after the image data, one that
// starts with "Exif\0\0", or one whose CRC doesn't match, is ignored, as
// Chromium ignores it.

import { ascii, startsWith, u32be, u8, type Bytes } from "./bytes";
import { crc32 } from "./crc32";
import { tiffOrientation, turnsQuarter } from "./exif";
import { damaged, picture, type HeaderRead } from "./types";

export const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

export const isPng = (data: Bytes): boolean => startsWith(data, pngSignature);

/** PNG's own largest length and dimension: 2³¹ − 1. */
const pngMax = 0x7fffffff;

/** The bit depths each colour type allows. */
const depths: Readonly<Record<number, readonly number[]>> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};

const chunkType = /^[A-Za-z]{4}$/u;

/** Whether the chunk at `at`, holding `size` bytes of data, has a CRC (over its type and data) that matches. */
function crcMatches(data: Bytes, at: number, size: number): boolean {
  return crc32(data.subarray(at + 4, at + 8 + size)) === u32be(data, at + 8 + size);
}

export function readPng(data: Bytes): HeaderRead {
  // The IHDR chunk: length (4), type (4), 13 bytes of data, CRC (4).
  const length = u32be(data, 8);
  const type = ascii(data, 12, 4);
  if (length === undefined || type === undefined) return damaged("png: cut short before IHDR");
  if (type !== "IHDR") return damaged("png: first chunk is not IHDR");
  if (length !== 13) return damaged("png: IHDR length is not 13");
  const width = u32be(data, 16);
  const height = u32be(data, 20);
  const depth = u8(data, 24);
  const colour = u8(data, 25);
  const compression = u8(data, 26);
  const filter = u8(data, 27);
  const interlace = u8(data, 28);
  const crc = u32be(data, 29);
  if (
    width === undefined ||
    height === undefined ||
    depth === undefined ||
    colour === undefined ||
    compression === undefined ||
    filter === undefined ||
    interlace === undefined ||
    crc === undefined
  ) {
    return damaged("png: cut short in IHDR");
  }
  if (crc32(data.subarray(12, 29)) !== crc) return damaged("png: IHDR CRC does not match");
  if (width > pngMax || height > pngMax) return damaged("png: dimension over 2^31 - 1");
  if (!(depths[colour] ?? []).includes(depth)) return damaged("png: colour type and depth");
  if (compression !== 0 || filter !== 0 || interlace > 1) return damaged("png: unknown method");

  // Every chunk after it, by its declared length, up to IEND. Each step moves
  // on at least 12 bytes, so the walk ends within the data.
  let at = 33;
  let images = 0;
  let exifSeen = false;
  let orientation: number | undefined;
  while (at < data.length) {
    const size = u32be(data, at);
    const name = ascii(data, at + 4, 4);
    if (size === undefined || name === undefined) return damaged("png: cut short in a chunk");
    if (size > pngMax || at + 12 + size > data.length) {
      return damaged("png: a chunk runs past the end");
    }
    if (!chunkType.test(name)) return damaged("png: chunk type is not four letters");
    if (name === "IDAT") images += 1;
    // An eXIf whose CRC doesn't match is ignored, as if it weren't there, as
    // Chromium ignores it; only one whose CRC matches counts as the first.
    if (name === "eXIf" && images === 0 && !exifSeen && crcMatches(data, at, size)) {
      exifSeen = true;
      orientation = tiffOrientation(data, at + 8, at + 8 + size);
    }
    if (name === "IEND") {
      if (images === 0) return damaged("png: no IDAT");
      return turnsQuarter(orientation)
        ? picture("image/png", height, width)
        : picture("image/png", width, height);
    }
    at += 12 + size;
  }
  return damaged("png: stops before IEND");
}
