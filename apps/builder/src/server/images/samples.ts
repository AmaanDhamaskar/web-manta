// Small pictures made from bytes, for the tests. Nothing outside the tests
// imports this file, and nothing here is read from disk or downloaded.
//
// - PNG: made here, its pixels compressed with Node's zlib; decodable at any size.
// - JPEG: made here: an 8-bit grey baseline JPEG whose tables each hold one
//   code, so that every 8×8 block is "no change, end of block" (two bits);
//   decodable at any size, a flat grey.
// - GIF: the classic 35-byte 1×1 GIF; larger sizes keep its one image's data
//   (the structure is whole, the pixels are not all there).
// - WebP: the 1×1 lossless, lossy, alpha and animated samples that browsers'
//   feature tests have used for years (public, widely copied). A lossless
//   picture whose codes each have one symbol spends no bits on a pixel, so the
//   lossless sample is decodable at any size once its header says so.
// Each was checked to decode with Pillow when it was written (M1-T12).

import { deflateSync } from "node:zlib";

import { crc32 } from "./crc32";

function bytes(...parts: (Uint8Array | readonly number[])[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** `pattern` repeated `count` times. */
export function repeated(pattern: readonly number[], count: number): Uint8Array {
  const all = new Uint8Array(pattern.length * count);
  for (let index = 0; index < count; index += 1) all.set(pattern, index * pattern.length);
  return all;
}

const be32 = (value: number): number[] => [
  (value >>> 24) & 0xff,
  (value >>> 16) & 0xff,
  (value >>> 8) & 0xff,
  value & 0xff,
];
const be16 = (value: number): number[] => [(value >>> 8) & 0xff, value & 0xff];
const le16 = (value: number): number[] => [value & 0xff, (value >>> 8) & 0xff];
const le24 = (value: number): number[] => [
  value & 0xff,
  (value >>> 8) & 0xff,
  (value >>> 16) & 0xff,
];
const le32 = (value: number): number[] => [...le16(value & 0xffff), ...le16(value >>> 16)];
const text = (value: string): number[] => [...value].map((char) => char.charCodeAt(0));

export const fromHex = (hex: string): Uint8Array => Uint8Array.from(Buffer.from(hex, "hex"));

// ---------------------------------------------------------------------------
// PNG
// ---------------------------------------------------------------------------

export function pngChunk(type: string, data: Uint8Array | readonly number[]): Uint8Array {
  const body = bytes(text(type), data);
  return bytes(be32(body.length - 4), body, be32(crc32(body)));
}

export function pngIhdr(width: number, height: number, depth = 8, colour = 6): Uint8Array {
  return pngChunk("IHDR", [...be32(width), ...be32(height), depth, colour, 0, 0, 0]);
}

/**
 * A decodable RGBA PNG of `width` × `height`, every pixel the same colour,
 * with any chunks given put before and after its image data.
 */
export function makePng(
  width: number,
  height: number,
  around: { before?: Uint8Array[]; after?: Uint8Array[] } = {},
): Uint8Array {
  const row = [0, ...Array.from({ length: width }, () => [0x1f, 0x6f, 0x5c, 0xff]).flat()];
  const raw = Uint8Array.from(Array.from({ length: height }, () => row).flat());
  return bytes(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    pngIhdr(width, height),
    ...(around.before ?? []),
    pngChunk("IDAT", deflateSync(raw)),
    ...(around.after ?? []),
    pngChunk("IEND", []),
  );
}

/** A PNG `eXIf` chunk holding only an orientation (none when undefined), optionally after "Exif\0\0". */
export function pngExif(
  orientation: number | undefined,
  options: { order?: "II" | "MM"; prefix?: boolean } = {},
): Uint8Array {
  const tiff = tiffWithOrientation(orientation, options.order);
  return pngChunk("eXIf", options.prefix === true ? [...text("Exif"), 0, 0, ...tiff] : tiff);
}

/** A PNG whose header declares `width` × `height` with one tiny pixel run: whole in structure, for sizes too big to make. */
export function pngDeclaring(width: number, height: number): Uint8Array {
  return bytes(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    pngIhdr(width, height),
    pngChunk("IDAT", deflateSync(Uint8Array.from([0, 0, 0, 0, 0]))),
    pngChunk("IEND", []),
  );
}

// ---------------------------------------------------------------------------
// JPEG
// ---------------------------------------------------------------------------

const segment = (marker: number, data: readonly number[]): number[] => [
  0xff,
  marker,
  ...be16(data.length + 2),
  ...data,
];

/** TIFF data whose first directory holds only an orientation, or nothing when it is undefined. */
export function tiffWithOrientation(
  orientation: number | undefined,
  order: "II" | "MM" = "MM",
): number[] {
  const u16 = order === "II" ? le16 : be16;
  const u32 = order === "II" ? le32 : be32;
  const entries =
    orientation === undefined
      ? [...u16(0)]
      : [...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0];
  return [...text(order), ...u16(42), ...u32(8), ...entries, ...u32(0)];
}

/** One entry of a TIFF directory: its tag, type, count, and value field (four bytes, as written). */
export interface TiffEntry {
  tag: number;
  type: number;
  count: number;
  /** The value field's four bytes, in the file's byte order already (`value16` and `offsetTo` help). */
  value: readonly number[];
}

/**
 * TIFF data shaped like a phone camera's: the first directory holds Make and
 * Model (text, held after the directory, so their value fields are offsets),
 * then the orientation as a SHORT with one value, then the date; tags in
 * ascending order, as the TIFF rules ask. The orientation is left out when it
 * is undefined.
 */
export function phoneTiff(orientation: number | undefined, order: "II" | "MM"): number[] {
  const u16 = order === "II" ? le16 : be16;
  const u32 = order === "II" ? le32 : be32;
  const make = [...text("Pixelbrand"), 0];
  const model = [...text("Phone 9 Pro"), 0];
  const date = [...text("2026:11:30 09:15:00"), 0];
  const count = orientation === undefined ? 3 : 4;
  // The header (8), the count (2), the entries (12 each), the next directory's offset (4).
  const dataStart = 8 + 2 + 12 * count + 4;
  const entries: number[][] = [
    [...u16(0x010f), ...u16(2), ...u32(make.length), ...u32(dataStart)],
    [...u16(0x0110), ...u16(2), ...u32(model.length), ...u32(dataStart + make.length)],
    ...(orientation === undefined
      ? []
      : [[...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0]]),
    [
      ...u16(0x0132),
      ...u16(2),
      ...u32(date.length),
      ...u32(dataStart + make.length + model.length),
    ],
  ];
  return [
    ...text(order),
    ...u16(42),
    ...u32(8),
    ...u16(count),
    ...entries.flat(),
    ...u32(0),
    ...make,
    ...model,
    ...date,
  ];
}

/**
 * TIFF data whose first directory holds the entries given (each a tag, a type,
 * a count and the value field's four bytes), at the directory offset given (8,
 * right after the header, unless told), with `between` bytes after the header.
 */
export function tiffWithEntries(
  order: "II" | "MM",
  entries: readonly TiffEntry[],
  options: { offset?: number; between?: readonly number[] } = {},
): number[] {
  const u16 = order === "II" ? le16 : be16;
  const u32 = order === "II" ? le32 : be32;
  return [
    ...text(order),
    ...u16(42),
    ...u32(options.offset ?? 8),
    ...(options.between ?? []),
    ...u16(entries.length),
    ...entries.flatMap((entry) => [
      ...u16(entry.tag),
      ...u16(entry.type),
      ...u32(entry.count),
      ...entry.value,
    ]),
    ...u32(0),
  ];
}

/** A value field holding one 16-bit value, in the byte order given (then two bytes of padding). */
export const value16 = (value: number, order: "II" | "MM"): number[] => [
  ...(order === "II" ? le16(value) : be16(value)),
  0,
  0,
];

/** A value field holding one 32-bit value, in the byte order given. */
export const value32 = (value: number, order: "II" | "MM"): number[] =>
  order === "II" ? le32(value) : be32(value);

/** An APP1 segment holding the given TIFF data after the six bytes given ("Exif\0\0" unless told). */
export function exifSegmentOf(tiff: readonly number[], prefix = [...text("Exif"), 0, 0]): number[] {
  return segment(0xe1, [...prefix, ...tiff]);
}

/** A JPEG comment segment (COM) holding the bytes given. */
export const commentSegment = (data: readonly number[]): number[] => segment(0xfe, data);

/** A PNG `eXIf` chunk holding the given TIFF data, with its CRC broken when asked. */
export function pngExifOf(tiff: readonly number[], options: { badCrc?: boolean } = {}): Uint8Array {
  const chunk = pngChunk("eXIf", tiff);
  if (options.badCrc === true) {
    const last = chunk.length - 1;
    chunk[last] = (chunk[last] as number) ^ 0xff;
  }
  return chunk;
}

/** An APP1 segment holding EXIF data with only an orientation (none when undefined), in either byte order. */
export function exifSegment(orientation: number | undefined, order: "II" | "MM" = "MM"): number[] {
  return segment(0xe1, [...text("Exif"), 0, 0, ...tiffWithOrientation(orientation, order)]);
}

/** A decodable grey baseline JPEG of `width` × `height`, with an EXIF orientation if given. */
export function makeJpeg(
  width: number,
  height: number,
  options: {
    orientation?: number;
    frame?: number;
    precision?: number;
    extra?: Uint8Array | readonly number[];
  } = {},
): Uint8Array {
  const blocks = Math.ceil(width / 8) * Math.ceil(height / 8);
  // Two zero bits a block (the DC code, then the end-of-block code), padded with ones.
  const bits = "00".repeat(blocks);
  const padded = bits.padEnd(Math.ceil(bits.length / 8) * 8, "1");
  const scan = Array.from({ length: padded.length / 8 }, (_, index) =>
    Number.parseInt(padded.slice(index * 8, index * 8 + 8), 2),
  );
  const oneCode = [1, ...Array.from({ length: 15 }, () => 0), 0];
  return bytes(
    [0xff, 0xd8],
    segment(0xe0, [...text("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    options.orientation === undefined ? [] : exifSegment(options.orientation),
    options.extra ?? [],
    segment(0xdb, [0, ...Array.from({ length: 64 }, () => 1)]),
    segment(options.frame ?? 0xc0, [
      options.precision ?? 8,
      ...be16(height),
      ...be16(width),
      1,
      1,
      0x11,
      0,
    ]),
    segment(0xc4, [0x00, ...oneCode]),
    segment(0xc4, [0x10, ...oneCode]),
    segment(0xda, [1, 1, 0x00, 0, 63, 0]),
    scan,
    [0xff, 0xd9],
  );
}

// ---------------------------------------------------------------------------
// GIF
// ---------------------------------------------------------------------------

/** The classic 1×1 GIF, its logical screen (and image) declaring `width` × `height`. */
export function makeGif(width = 1, height = 1): Uint8Array {
  return bytes(
    text("GIF89a"),
    le16(width),
    le16(height),
    [0x80, 0, 0, 0xff, 0xff, 0xff, 0, 0, 0],
    [0x2c, 0, 0, 0, 0, ...le16(width), ...le16(height), 0],
    [0x02, 0x02, 0x44, 0x01, 0x00],
    [0x3b],
  );
}

/**
 * A GIF with a logical screen of `width` × `height` and a frame (the classic
 * GIF's one pixel of data) at each place and size given.
 */
export function gifWithFrames(
  width: number,
  height: number,
  frames: readonly { left?: number; top?: number; width: number; height: number }[],
): Uint8Array {
  return bytes(
    text("GIF89a"),
    le16(width),
    le16(height),
    [0x80, 0, 0, 0xff, 0xff, 0xff, 0, 0, 0],
    ...frames.map((frame) => [
      0x2c,
      ...le16(frame.left ?? 0),
      ...le16(frame.top ?? 0),
      ...le16(frame.width),
      ...le16(frame.height),
      0,
      0x02,
      0x02,
      0x44,
      0x01,
      0x00,
    ]),
    [0x3b],
  );
}

/** A two-frame animated GIF, 1×1, with the looping extension and a delay before each frame. */
export function makeAnimatedGif(): Uint8Array {
  const frame = [
    [0x21, 0xf9, 0x04, 0x00, 0x32, 0x00, 0x00, 0x00],
    [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0],
    [0x02, 0x02, 0x44, 0x01, 0x00],
  ].flat();
  return bytes(
    text("GIF89a"),
    [1, 0, 1, 0, 0x80, 0, 0, 0xff, 0xff, 0xff, 0, 0, 0],
    [0x21, 0xff, 0x0b, ...text("NETSCAPE2.0"), 0x03, 0x01, 0x00, 0x00, 0x00],
    frame,
    frame,
    [0x3b],
  );
}

// ---------------------------------------------------------------------------
// WebP
// ---------------------------------------------------------------------------

export const webpLossless1x1 = fromHex(
  "524946461a000000574542505650384c0d0000002f00000010071011118888fe0700",
);
export const webpLossy1x1 = fromHex(
  "52494646220000005745425056503820160000003001009d012a010001000ec0fe25a400037000000000",
);
export const webpAlpha1x1 = fromHex(
  "524946464a00000057454250565038580a00000010000000000000000000414c50480c00000011071011fd0f4444ff03000056503820180000001401009d012a010001000000fe00000dc000fee6b5000000",
);
export const webpAnimated1x1 = fromHex(
  "524946465200000057454250565038580a00000012000000000000000000414e494d06000000ffffffff0000414e4d4626000000000000000000000000000000640000005650384c0d0000002f00000010071011118888fe0700",
);

/** The pixel codes of the lossless sample, after its 5-byte header: one symbol each, no bits a pixel. */
const losslessBody = [0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe, 0x07];

const riff = (chunks: number[]): Uint8Array =>
  bytes(text("RIFF"), le32(chunks.length + 4), text("WEBP"), chunks);

const webpChunk = (name: string, data: readonly number[]): number[] => [
  ...text(name),
  ...le32(data.length),
  ...data,
  ...(data.length % 2 === 1 ? [0] : []),
];

function vp8lChunk(width: number, height: number): number[] {
  // 14 bits of width − 1, 14 of height − 1, alpha in use, version 0.
  const bits = ((width - 1) | ((height - 1) << 14) | (1 << 28)) >>> 0;
  return webpChunk("VP8L", [0x2f, ...le32(bits), ...losslessBody]);
}

/** A decodable lossless WebP of `width` × `height` (at most 16384 each), one colour. */
export function makeWebp(width: number, height: number): Uint8Array {
  return riff(vp8lChunk(width, height));
}

/** An extended WebP: a VP8X canvas of `width` × `height` holding a lossless image of the same size. */
export function makeWebpExtended(width: number, height: number): Uint8Array {
  return riff([
    ...webpChunk("VP8X", [0x10, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]),
    ...vp8lChunk(width, height),
  ]);
}

/**
 * An extended WebP with a canvas of `width` × `height` (up to 2²⁴ each) over a
 * lossless image of `imageWidth` × `imageHeight`, and VP8X flags as given
 * (alpha only, a still picture, unless told).
 */
export function webpCanvas(
  width: number,
  height: number,
  imageWidth: number,
  imageHeight: number,
  flags = 0x10,
): Uint8Array {
  return riff([
    ...webpChunk("VP8X", [flags, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]),
    ...vp8lChunk(imageWidth, imageHeight),
  ]);
}

/** An animated WebP declaring a canvas of `width` × `height` (up to 2²⁴ each), with one 1×1 frame. */
export function webpDeclaring(width: number, height: number): Uint8Array {
  // ANMF: x and y (24 bits each, halved), width − 1 and height − 1 (24 bits each), duration (24), flags (1), then the frame.
  const frame = [
    ...le24(0),
    ...le24(0),
    ...le24(0),
    ...le24(0),
    ...le24(100),
    0,
    ...vp8lChunk(1, 1),
  ];
  return riff([
    ...webpChunk("VP8X", [0x12, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]),
    ...webpChunk("ANIM", [0xff, 0xff, 0xff, 0xff, 0, 0]),
    ...webpChunk("ANMF", frame),
  ]);
}

export { le32, be32, be16, le16, text as asciiBytes, bytes as concat };
