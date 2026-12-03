// What a picture is, decided from its bytes alone: never from its name, its
// extension or a type the upload declares (docs/architecture.md, "State and
// persistence": pictures).
//
// v0 takes PNG, JPEG, WebP and GIF, the four the site model's `Asset` names and
// every browser shows. Each reader walks its format's structure over the bytes
// it was given: every read is bounds-checked, every loop moves forward and ends
// within the data (or at a fixed count), and no declared length is trusted or
// used to allocate anything. Nothing here throws on any input.

import { ascii, startsWith, u16le, type Bytes } from "./bytes";
import { isGif, readGif } from "./gif";
import { isJpeg, readJpeg } from "./jpeg";
import { isPng, readPng } from "./png";
import { otherFormat, type HeaderRead } from "./types";
import { isWebp, readWebp } from "./webp";

/** ISO base media brands of AVIF and HEIC/HEIF pictures. */
const heifBrands = new Set([
  "avif",
  "avis",
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "mif1",
  "msf1",
]);

/** How much of the start of a text file is looked at for an SVG drawing. */
const textWindow = 4096;

/** Whether the bytes look like an SVG drawing: text that opens with markup and holds an `<svg` element, and is not a web page. */
export function isSvg(data: Bytes): boolean {
  const start = startsWith(data, [0xef, 0xbb, 0xbf]) ? 3 : 0;
  const text = (ascii(data, start, Math.min(textWindow, data.length - start)) ?? "")
    .trimStart()
    .toLowerCase();
  return text.startsWith("<") && text.includes("<svg") && !text.includes("<html");
}

/** A picture format v0 does not take, named for the server's log; undefined when the bytes are none it knows. */
function otherPicture(data: Bytes): string | undefined {
  if (ascii(data, 4, 4) === "ftyp" && heifBrands.has(ascii(data, 8, 4) ?? "")) {
    return "avif or heic";
  }
  if (ascii(data, 0, 2) === "BM" && data.length >= 26 && u16le(data, 6) === 0) return "bmp";
  if (startsWith(data, [0x49, 0x49, 0x2a, 0x00]) || startsWith(data, [0x4d, 0x4d, 0x00, 0x2a])) {
    return "tiff";
  }
  if (startsWith(data, [0x00, 0x00, 0x01, 0x00]) || startsWith(data, [0x00, 0x00, 0x02, 0x00])) {
    return "icon";
  }
  if (
    startsWith(data, [0xff, 0x0a]) ||
    startsWith(data, [0x00, 0x00, 0x00, 0x0c, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a])
  ) {
    return "jpeg xl";
  }
  return undefined;
}

/** The picture's type and the size it is shown at, or why it is refused. */
export function readPictureHeader(data: Bytes): HeaderRead {
  if (isPng(data)) return readPng(data);
  if (isJpeg(data)) return readJpeg(data);
  if (isGif(data)) return readGif(data);
  if (isWebp(data)) return readWebp(data);
  const other = otherPicture(data);
  if (other !== undefined) return otherFormat(other);
  if (isSvg(data)) return { kind: "refused", reason: "drawing", detail: "svg" };
  return {
    kind: "refused",
    reason: "not-a-picture",
    detail: data.length === 0 ? "empty" : "no known signature",
  };
}
