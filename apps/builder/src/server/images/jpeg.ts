// JPEG.
//
// The segments after the start marker are walked by their declared lengths,
// each checked to fit, up to the first scan. The size is the frame's. Only
// `SOF0`, `SOF1` and `SOF2` (baseline, extended and progressive) with 8-bit
// samples are taken: any other kind of JPEG is one the builder does not accept
// (refused as `jpeg-kind`). The orientation is read from the first APP1 segment
// that holds EXIF data, and only from that one, as Chromium does; one of 5 to 8
// turns the picture a quarter turn as it is shown, so its width and height are
// swapped: the size stored is the size shown. After the scan starts, the end
// marker must follow somewhere, or the file was cut short; bytes after it are
// left alone (phones put more there).

import { u16be, u8, type Bytes } from "./bytes";
import { isExifSegment, tiffOrientation, turnsQuarter } from "./exif";
import { damaged, picture, type HeaderRead } from "./types";

export const isJpeg = (data: Bytes): boolean =>
  data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;

/** More segments than any real picture has before its first scan. */
export const maxJpegSegments = 65_536;

const takenFrames = new Set([0xc0, 0xc1, 0xc2]);
/** Every start-of-frame marker: C0 to CF, except C4 (tables), C8 (reserved) and CC (arithmetic conditioning). */
const isFrame = (marker: number): boolean =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

const jpegKind = (detail: string): HeaderRead => ({ kind: "refused", reason: "jpeg-kind", detail });

/** Whether the end marker (FF D9) comes anywhere from `from` on. */
function hasEnd(data: Bytes, from: number): boolean {
  let at = data.indexOf(0xff, from);
  while (at !== -1 && at + 1 < data.length) {
    if (data[at + 1] === 0xd9) return true;
    at = data.indexOf(0xff, at + 1);
  }
  return false;
}

export function readJpeg(data: Bytes): HeaderRead {
  let at = 2;
  let frame: { width: number; height: number } | undefined;
  let orientation: number | undefined;
  let exifSeen = false;
  for (let segments = 0; segments < maxJpegSegments; segments += 1) {
    if (u8(data, at) !== 0xff) {
      return at >= data.length
        ? damaged("jpeg: stops before a scan")
        : damaged("jpeg: not a marker");
    }
    // Fill bytes: any number of FF before the marker itself (each step moves on).
    while (data[at] === 0xff) at += 1;
    const marker = u8(data, at);
    if (marker === undefined) return damaged("jpeg: stops before a scan");
    at += 1;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0x00 || marker === 0xd8 || marker === 0xd9) {
      return damaged("jpeg: misplaced marker before a scan");
    }
    const length = u16be(data, at);
    if (length === undefined || length < 2 || at + length > data.length) {
      return damaged("jpeg: a segment runs past the end");
    }
    const start = at + 2;
    const end = at + length;
    if (marker === 0xe1 && !exifSeen && isExifSegment(data, start, end)) {
      // The first EXIF segment decides, even when it has no orientation.
      exifSeen = true;
      orientation = tiffOrientation(data, start + 6, end);
    } else if (isFrame(marker)) {
      if (frame !== undefined) return damaged("jpeg: a second frame");
      if (!takenFrames.has(marker)) return jpegKind("jpeg: a kind of frame not taken");
      const precision = u8(data, start);
      const height = u16be(data, start + 1);
      const width = u16be(data, start + 3);
      const components = u8(data, start + 5);
      if (
        precision === undefined ||
        height === undefined ||
        width === undefined ||
        components === undefined ||
        length < 8 + 3 * components
      ) {
        return damaged("jpeg: frame header cut short");
      }
      if (precision !== 8) return jpegKind("jpeg: precision other than 8 bits");
      if (components < 1 || components > 4) return damaged("jpeg: component count");
      frame = { width, height };
    } else if (marker === 0xda) {
      if (frame === undefined) return damaged("jpeg: a scan before any frame");
      if (!hasEnd(data, end)) return damaged("jpeg: stops before its end");
      return turnsQuarter(orientation)
        ? picture("image/jpeg", frame.height, frame.width)
        : picture("image/jpeg", frame.width, frame.height);
    }
    at = end;
  }
  return damaged("jpeg: too many segments");
}
