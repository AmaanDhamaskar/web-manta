// The orientation in EXIF data: a TIFF header, then the first directory's
// entries, looking for tag 0x0112. A JPEG carries it in an APP1 segment after
// six bytes starting "Exif\0"; a PNG in an `eXIf` chunk, with no such prefix. Every offset is
// checked to stay inside the given bytes, and at most `maxExifEntries` entries
// are read.

import { ascii, u16be, u16le, u32be, u32le, type Bytes } from "./bytes";

/** Entries read from the first EXIF directory, at most. */
const maxExifEntries = 1024;

/**
 * The orientation (1 to 8) in the TIFF data from `start` to `end`, or
 * undefined when there is none or it can't be read.
 */
export function tiffOrientation(data: Bytes, start: number, end: number): number | undefined {
  const tiff = data.subarray(0, Math.min(end, data.length));
  const order = ascii(tiff, start, 2);
  if (order !== "II" && order !== "MM") return undefined;
  const u16 = order === "II" ? u16le : u16be;
  const u32 = order === "II" ? u32le : u32be;
  if (u16(tiff, start + 2) !== 42) return undefined;
  const offset = u32(tiff, start + 4);
  if (offset === undefined || offset < 8) return undefined;
  const directory = start + offset;
  const count = u16(tiff, directory);
  if (count === undefined) return undefined;
  const entries = Math.min(count, maxExifEntries);
  for (let index = 0; index < entries; index += 1) {
    const entry = directory + 2 + 12 * index;
    const tag = u16(tiff, entry);
    if (tag === undefined) return undefined;
    if (tag !== 0x0112) continue;
    // SHORT, one value, held in the first two bytes of the value field.
    if (u16(tiff, entry + 2) !== 3 || u32(tiff, entry + 4) !== 1) return undefined;
    const value = u16(tiff, entry + 8);
    return value !== undefined && value >= 1 && value <= 8 ? value : undefined;
  }
  return undefined;
}

/**
 * Whether a JPEG APP1 segment's data (`start` to `end`) is EXIF, as Chromium
 * decides it: it starts with "Exif\0" (whatever the sixth byte is) and holds
 * something after those six bytes. A segment of "Exif\0\0" alone is not EXIF,
 * so a later one can still be.
 */
export const isExifSegment = (data: Bytes, start: number, end: number): boolean =>
  end - start > 6 && ascii(data, start, 5) === "Exif\0";

/** An orientation that turns the picture a quarter turn, so that its width and height swap as it is shown. */
export const turnsQuarter = (orientation: number | undefined): boolean =>
  orientation !== undefined && orientation >= 5;
