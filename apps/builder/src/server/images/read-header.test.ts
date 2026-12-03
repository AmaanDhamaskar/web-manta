// @vitest-environment node
import { describe, expect, it } from "vitest";

import { maxJpegSegments } from "./jpeg";
import { isSvg, readPictureHeader } from "./read-header";
import {
  asciiBytes,
  be32,
  commentSegment,
  concat,
  be16,
  exifSegment,
  exifSegmentOf,
  fromHex,
  gifWithFrames,
  le16,
  le32,
  makeAnimatedGif,
  makeGif,
  makeJpeg,
  makePng,
  makeWebp,
  makeWebpExtended,
  pngChunk,
  pngDeclaring,
  pngExif,
  pngExifOf,
  pngIhdr,
  phoneTiff,
  repeated,
  tiffWithEntries,
  tiffWithOrientation,
  value16,
  value32,
  webpAlpha1x1,
  webpAnimated1x1,
  webpCanvas,
  webpDeclaring,
  webpLossless1x1,
  webpLossy1x1,
} from "./samples";
import type { HeaderRead } from "./types";

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const shown = (type: string, width: number, height: number): HeaderRead => ({
  kind: "picture",
  type: type as "image/png",
  width,
  height,
});

/** A GIF as read: its size shown, and its frames' largest edge and area. */
const gifShown = (width: number, height: number, side: number, pixels: number): HeaderRead => ({
  kind: "picture",
  type: "image/gif",
  width,
  height,
  frames: { side, pixels },
});

function reasonOf(read: HeaderRead): string {
  return read.kind === "refused" ? read.reason : `picture ${read.width}x${read.height}`;
}

/** Every way of cutting `data` short, from nothing to one byte less: each must be refused, none may throw. */
function everyCut(data: Uint8Array): string[] {
  const reasons = new Set<string>();
  for (let length = 0; length < data.length; length += 1) {
    reasons.add(reasonOf(readPictureHeader(data.subarray(0, length))));
  }
  return [...reasons].sort();
}

describe("the four formats v0 takes, decided from the bytes", () => {
  it("reads a PNG's size from its IHDR", () => {
    expect(readPictureHeader(makePng(3, 2))).toEqual(shown("image/png", 3, 2));
    expect(readPictureHeader(makePng(1, 1))).toEqual(shown("image/png", 1, 1));
  });

  it("reads a JPEG's size from its frame, for each kind of frame browsers show", () => {
    expect(readPictureHeader(makeJpeg(8, 8))).toEqual(shown("image/jpeg", 8, 8));
    expect(readPictureHeader(makeJpeg(20, 11))).toEqual(shown("image/jpeg", 20, 11));
    for (const frame of [0xc1, 0xc2]) {
      expect(readPictureHeader(makeJpeg(5, 7, { frame }))).toEqual(shown("image/jpeg", 5, 7));
    }
  });

  it("reads a GIF's size from its logical screen, still or animated", () => {
    expect(readPictureHeader(makeGif())).toEqual(gifShown(1, 1, 1, 1));
    expect(readPictureHeader(makeGif(640, 480))).toEqual(gifShown(640, 480, 640, 640 * 480));
    expect(readPictureHeader(makeAnimatedGif())).toEqual(gifShown(1, 1, 1, 1));
  });

  it("reads a WebP's size: lossy, lossless, extended with alpha, animated", () => {
    expect(readPictureHeader(webpLossy1x1)).toEqual(shown("image/webp", 1, 1));
    expect(readPictureHeader(webpLossless1x1)).toEqual(shown("image/webp", 1, 1));
    expect(readPictureHeader(webpAlpha1x1)).toEqual(shown("image/webp", 1, 1));
    expect(readPictureHeader(webpAnimated1x1)).toEqual(shown("image/webp", 1, 1));
    expect(readPictureHeader(makeWebp(3, 2))).toEqual(shown("image/webp", 3, 2));
    expect(readPictureHeader(makeWebp(16384, 16384))).toEqual(shown("image/webp", 16384, 16384));
    expect(readPictureHeader(makeWebpExtended(5, 4))).toEqual(shown("image/webp", 5, 4));
  });

  it("gives large declared sizes as they are, for the store's limits to judge", () => {
    expect(readPictureHeader(pngDeclaring(65_535, 65_535))).toEqual(
      shown("image/png", 65_535, 65_535),
    );
    expect(readPictureHeader(pngDeclaring(0x7fffffff, 1))).toEqual(
      shown("image/png", 0x7fffffff, 1),
    );
    expect(readPictureHeader(makeGif(65_535, 65_535))).toEqual(
      gifShown(65_535, 65_535, 65_535, 65_535 ** 2),
    );
    expect(readPictureHeader(makeJpeg(65_535, 65_535).subarray(0))).toMatchObject({
      kind: "picture",
      width: 65_535,
    });
    expect(readPictureHeader(webpDeclaring(2 ** 24, 2 ** 24))).toEqual(
      shown("image/webp", 2 ** 24, 2 ** 24),
    );
  });
});

describe("a JPEG's orientation", () => {
  it("swaps width and height for a quarter turn (5 to 8), in either byte order", () => {
    for (const orientation of [5, 6, 7, 8]) {
      expect(readPictureHeader(makeJpeg(40, 30, { orientation }))).toEqual(
        shown("image/jpeg", 30, 40),
      );
    }
    for (const orientation of [1, 2, 3, 4]) {
      expect(readPictureHeader(makeJpeg(40, 30, { orientation }))).toEqual(
        shown("image/jpeg", 40, 30),
      );
    }
    const littleEndian = makeJpeg(40, 30, { extra: exifSegment(6, "II") });
    expect(readPictureHeader(littleEndian)).toEqual(shown("image/jpeg", 30, 40));
  });

  it("ignores an orientation that is out of range or whose directory points outside its segment", () => {
    expect(readPictureHeader(makeJpeg(40, 30, { orientation: 9 }))).toEqual(
      shown("image/jpeg", 40, 30),
    );
    const segment = exifSegment(6);
    // The directory offset (after "Exif\0\0", the byte order and 42) made huge.
    const pointingAway = [...segment];
    pointingAway.splice(4 + 6 + 4, 4, 0x7f, 0xff, 0xff, 0xff);
    expect(readPictureHeader(makeJpeg(40, 30, { extra: pointingAway }))).toEqual(
      shown("image/jpeg", 40, 30),
    );
    // An entry count far beyond the segment.
    const manyEntries = [...segment];
    manyEntries.splice(4 + 6 + 8, 2, 0xff, 0xff);
    manyEntries.splice(4 + 6 + 10, 2, 0x00, 0x01);
    expect(readPictureHeader(makeJpeg(40, 30, { extra: manyEntries }))).toEqual(
      shown("image/jpeg", 40, 30),
    );
  });
});

describe("sizes as Chromium shows them (M1-T12 review)", () => {
  it("turns a PNG by the orientation in its first eXIf chunk before the image data, in either byte order", () => {
    for (const order of ["II", "MM"] as const) {
      for (const orientation of [5, 6, 7, 8]) {
        expect(
          readPictureHeader(makePng(30, 20, { before: [pngExif(orientation, { order })] })),
        ).toEqual(shown("image/png", 20, 30));
      }
    }
    expect(readPictureHeader(makePng(30, 20, { before: [pngExif(3)] }))).toEqual(
      shown("image/png", 30, 20),
    );
  });

  it("ignores a PNG eXIf after the image data, after a first one, or with an Exif prefix", () => {
    for (const around of [
      { after: [pngExif(6)] },
      { before: [pngExif(6, { prefix: true })] },
      { before: [pngExif(1), pngExif(6)] },
      { before: [pngExif(undefined), pngExif(6)] },
    ]) {
      expect(readPictureHeader(makePng(30, 20, around))).toEqual(shown("image/png", 30, 20));
    }
  });

  it("reads a JPEG's orientation from its first EXIF segment only", () => {
    const xmpData = [...asciiBytes("http://ns.adobe.com/xap/1.0/"), 0, 0x3c, 0x3f];
    const xmp = [0xff, 0xe1, ...be16(xmpData.length + 2), ...xmpData];
    const cases: [readonly number[], number, number][] = [
      [[...exifSegment(undefined), ...exifSegment(6)], 40, 30],
      [[...exifSegment(1), ...exifSegment(6)], 40, 30],
      [[...xmp, ...exifSegment(6)], 30, 40],
      [[...exifSegment(6), ...exifSegment(1)], 30, 40],
    ];
    for (const [extra, width, height] of cases) {
      expect(readPictureHeader(makeJpeg(40, 30, { extra }))).toEqual(
        shown("image/jpeg", width, height),
      );
    }
  });

  it("grows a GIF to its first frame's edges, and only its first frame's", () => {
    expect(readPictureHeader(gifWithFrames(10, 10, [{ width: 20, height: 15 }]))).toEqual(
      gifShown(20, 15, 20, 300),
    );
    expect(
      readPictureHeader(gifWithFrames(10, 10, [{ left: 8, top: 8, width: 6, height: 4 }])),
    ).toEqual(gifShown(14, 12, 14, 168));
    expect(
      readPictureHeader(gifWithFrames(10, 10, [{ left: 2, top: 3, width: 4, height: 4 }])),
    ).toEqual(gifShown(10, 10, 7, 42));
    // A screen of 0 × 0 takes the first frame's edges; with a frame of none, it is refused.
    expect(readPictureHeader(gifWithFrames(0, 0, [{ width: 6, height: 4 }]))).toEqual(
      gifShown(6, 4, 6, 24),
    );
    expect(readPictureHeader(gifWithFrames(0, 0, [{ width: 0, height: 0 }]))).toMatchObject({
      reason: "damaged",
    });
    // A later frame past the screen leaves the size shown, and is reported in the frames' edges.
    expect(
      readPictureHeader(
        gifWithFrames(10, 10, [
          { width: 10, height: 10 },
          { left: 19_990, top: 5, width: 20, height: 7 },
        ]),
      ),
    ).toEqual(gifShown(10, 10, 20_010, 20_010 * 12));
    // A 1 × 1 screen over a huge first frame is as big as the frame.
    expect(readPictureHeader(gifWithFrames(1, 1, [{ width: 20_000, height: 20_000 }]))).toEqual(
      gifShown(20_000, 20_000, 20_000, 400_000_000),
    );
    expect(
      readPictureHeader(
        gifWithFrames(1, 1, [{ left: 65_535, top: 65_535, width: 65_535, height: 65_535 }]),
      ),
    ).toEqual(gifShown(131_070, 131_070, 131_070, 131_070 ** 2));
  });

  it("refuses a GIF with no image", () => {
    expect(readPictureHeader(gifWithFrames(10, 10, []))).toMatchObject({
      kind: "refused",
      reason: "damaged",
    });
  });

  it("refuses an extended WebP whose canvas isn't its still image's size, or that says it is animated and isn't", () => {
    expect(readPictureHeader(webpCanvas(37, 23, 37, 23))).toEqual(shown("image/webp", 37, 23));
    for (const data of [
      webpCanvas(50, 40, 37, 23),
      webpCanvas(10, 10, 37, 23),
      webpCanvas(37, 22, 37, 23),
      webpCanvas(37, 23, 37, 23, 0x12),
    ]) {
      expect(readPictureHeader(data)).toMatchObject({ kind: "refused", reason: "damaged" });
    }
    // Animated with ANIM but no frame.
    const noFrame = Uint8Array.from(webpDeclaring(5, 5));
    noFrame.set(asciiBytes("XXXX"), 12 + 18 + 14);
    expect(readPictureHeader(noFrame)).toMatchObject({ reason: "damaged" });
    expect(readPictureHeader(webpDeclaring(5, 5))).toEqual(shown("image/webp", 5, 5));
  });
});

describe("EXIF as phones and odd files write it (M1-T12's second review)", () => {
  const orders = ["II", "MM"] as const;

  it("finds the orientation after Make and Model, in either byte order, in a JPEG and a PNG", () => {
    for (const order of orders) {
      for (const orientation of [5, 6, 7, 8]) {
        expect(
          readPictureHeader(
            makeJpeg(40, 30, { extra: exifSegmentOf(phoneTiff(orientation, order)) }),
          ),
        ).toEqual(shown("image/jpeg", 30, 40));
        expect(
          readPictureHeader(
            makePng(30, 20, { before: [pngExifOf(phoneTiff(orientation, order))] }),
          ),
        ).toEqual(shown("image/png", 20, 30));
      }
      for (const orientation of [1, 3, undefined]) {
        expect(
          readPictureHeader(
            makeJpeg(40, 30, { extra: exifSegmentOf(phoneTiff(orientation, order)) }),
          ),
        ).toEqual(shown("image/jpeg", 40, 30));
      }
    }
  });

  it("takes an orientation only as a SHORT with one value, as Chromium does", () => {
    for (const order of orders) {
      const entry = (type: number, count: number, value: number[]) =>
        exifSegmentOf(tiffWithEntries(order, [{ tag: 0x0112, type, count, value }]));
      // The control: a SHORT with one value turns it.
      expect(
        readPictureHeader(makeJpeg(40, 30, { extra: entry(3, 1, value16(6, order)) })),
      ).toEqual(shown("image/jpeg", 30, 40));
      // A LONG holding 6 (in little-endian order its first two bytes read 6 too).
      expect(
        readPictureHeader(makeJpeg(40, 30, { extra: entry(4, 1, value32(6, order)) })),
      ).toEqual(shown("image/jpeg", 40, 30));
      // A SHORT with two values, both 6.
      const twoSixes = order === "II" ? [6, 0, 6, 0] : [0, 6, 0, 6];
      expect(readPictureHeader(makeJpeg(40, 30, { extra: entry(3, 2, twoSixes) }))).toEqual(
        shown("image/jpeg", 40, 30),
      );
    }
  });

  it("never reads a directory past the end of its EXIF segment, even where the file goes on", () => {
    // TIFF data that is a header only, whose directory offset (12) points past
    // the segment's end into the comment segment after it, which holds a whole
    // directory with an orientation of 6.
    const header = [...asciiBytes("MM"), ...be16(42), ...be32(12)];
    const directory = tiffWithEntries("MM", [
      { tag: 0x0112, type: 3, count: 1, value: value16(6, "MM") },
    ]).slice(8);
    const extra = [...exifSegmentOf(header), ...commentSegment(directory)];
    expect(readPictureHeader(makeJpeg(40, 30, { extra }))).toEqual(shown("image/jpeg", 40, 30));
    // The control: the same directory inside the segment turns it.
    const inside = [...exifSegmentOf([...header.slice(0, 4), ...be32(8), ...directory])];
    expect(readPictureHeader(makeJpeg(40, 30, { extra: inside }))).toEqual(
      shown("image/jpeg", 30, 40),
    );
  });

  it("refuses a directory offset inside the TIFF header (under 8)", () => {
    // Offset 4: the directory would start on the offset's own bytes, reading a
    // count of 4, and its second entry would be the orientation at byte 18.
    const orientation = { tag: 0x0112, type: 3, count: 1, value: value16(6, "II") };
    const filler = [0x58, 0x58, 0x58, 0x58, 0x58, 0x58, 0x58, 0x58];
    const at = (offset: number) =>
      exifSegmentOf(tiffWithEntries("II", [orientation], { offset, between: filler }));
    expect(readPictureHeader(makeJpeg(40, 30, { extra: at(4) }))).toEqual(
      shown("image/jpeg", 40, 30),
    );
    // The control: the same bytes with the offset of the directory they hold (16) turn it.
    expect(readPictureHeader(makeJpeg(40, 30, { extra: at(16) }))).toEqual(
      shown("image/jpeg", 30, 40),
    );
  });

  it("counts an APP1 starting “Exif\\0” with any sixth byte as EXIF, and skips one with nothing after its six bytes", () => {
    const tiffOne = tiffWithOrientation(1);
    // "Exif\0" and a sixth byte of 1, holding an orientation of 1: it is the first EXIF, so a later 6 is ignored.
    const oddSixth = exifSegmentOf(tiffOne, [...asciiBytes("Exif"), 0, 1]);
    expect(
      readPictureHeader(makeJpeg(40, 30, { extra: [...oddSixth, ...exifSegment(6)] })),
    ).toEqual(shown("image/jpeg", 40, 30));
    // "Exif\0\0" with nothing after it is not EXIF, so the later 6 is the first.
    const prefixOnly = exifSegmentOf([]);
    expect(
      readPictureHeader(makeJpeg(40, 30, { extra: [...prefixOnly, ...exifSegment(6)] })),
    ).toEqual(shown("image/jpeg", 30, 40));
    // Seven bytes are enough to count, even when they are not TIFF data.
    const shortTiff = exifSegmentOf([...asciiBytes("MM"), 0, 42, 0, 0, 0]);
    expect(
      readPictureHeader(makeJpeg(40, 30, { extra: [...shortTiff, ...exifSegment(6)] })),
    ).toEqual(shown("image/jpeg", 40, 30));
    // A fifth byte that isn't zero is not EXIF.
    const notExif = exifSegmentOf(tiffOne, [...asciiBytes("Exif"), 1, 0]);
    expect(readPictureHeader(makeJpeg(40, 30, { extra: [...notExif, ...exifSegment(6)] }))).toEqual(
      shown("image/jpeg", 30, 40),
    );
  });

  it("ignores a PNG eXIf whose CRC doesn't match", () => {
    const tiffSix = tiffWithOrientation(6);
    expect(
      readPictureHeader(makePng(30, 20, { before: [pngExifOf(tiffSix, { badCrc: true })] })),
    ).toEqual(shown("image/png", 30, 20));
    expect(readPictureHeader(makePng(30, 20, { before: [pngExifOf(tiffSix)] }))).toEqual(
      shown("image/png", 20, 30),
    );
    // Ignored as if it weren't there: a matching one after it is the first.
    expect(
      readPictureHeader(
        makePng(30, 20, {
          before: [pngExifOf(tiffWithOrientation(1), { badCrc: true }), pngExifOf(tiffSix)],
        }),
      ),
    ).toEqual(shown("image/png", 20, 30));
  });
});

describe("what is refused, and why", () => {
  it("refuses SVG drawings, also behind a byte-order mark, an XML declaration or a comment", () => {
    for (const svg of [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<?xml version="1.0"?>\n<!-- made by hand -->\n<svg viewBox="0 0 1 1"/>',
      "﻿  \n<!DOCTYPE svg><svg/>",
    ]) {
      const data = new TextEncoder().encode(svg);
      expect(isSvg(data)).toBe(true);
      expect(readPictureHeader(data)).toMatchObject({ kind: "refused", reason: "drawing" });
    }
  });

  it("refuses a web page, even one with a drawing in it, as not a picture", () => {
    const page = new TextEncoder().encode(
      "<!doctype html><html><body><svg></svg><script>alert(1)</script></body></html>",
    );
    expect(readPictureHeader(page)).toMatchObject({ kind: "refused", reason: "not-a-picture" });
  });

  it("refuses text, an empty upload, and a document as not a picture", () => {
    for (const data of [
      new Uint8Array(0),
      new TextEncoder().encode("Opening times: 9 to 5"),
      new TextEncoder().encode("%PDF-1.7\n"),
      Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]),
    ]) {
      expect(readPictureHeader(data)).toMatchObject({ kind: "refused", reason: "not-a-picture" });
    }
  });

  it("refuses AVIF, HEIC, BMP, TIFF, icons and JPEG XL as formats v0 doesn't take", () => {
    const ftyp = (brand: string) =>
      concat([0, 0, 0, 0x1c], asciiBytes("ftyp"), asciiBytes(brand), [0, 0, 0, 0]);
    for (const data of [
      ftyp("avif"),
      ftyp("heic"),
      ftyp("mif1"),
      concat(asciiBytes("BM"), le32(70), [0, 0, 0, 0], le32(54), le32(40), le32(1), le32(1)),
      Uint8Array.from([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0]),
      Uint8Array.from([0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8]),
      Uint8Array.from([0, 0, 1, 0, 1, 0, 16, 16]),
      Uint8Array.from([0xff, 0x0a, 0xfa, 0x7f]),
    ]) {
      expect(readPictureHeader(data)).toMatchObject({ kind: "refused", reason: "other-format" });
    }
    // An MP4 is an ISO file too, but not a picture.
    expect(readPictureHeader(ftyp("isom"))).toMatchObject({ reason: "not-a-picture" });
  });

  it("refuses a kind of JPEG the builder doesn't accept, and one with 12-bit samples, as such", () => {
    for (const frame of [0xc3, 0xc5, 0xc9, 0xca, 0xcb, 0xcd, 0xcf]) {
      expect(readPictureHeader(makeJpeg(8, 8, { frame }))).toMatchObject({
        reason: "jpeg-kind",
      });
    }
    expect(readPictureHeader(makeJpeg(8, 8, { frame: 0xc1, precision: 12 }))).toMatchObject({
      reason: "jpeg-kind",
    });
  });

  it("refuses a file that claims a format and is cut short, at every length", () => {
    const samples = [
      makePng(3, 2),
      makeJpeg(20, 11, { orientation: 6 }),
      makeGif(4, 4),
      makeAnimatedGif(),
      webpLossy1x1,
      webpAlpha1x1,
      webpAnimated1x1,
      makeWebpExtended(5, 4),
      makePng(30, 20, { before: [pngExif(6, { order: "II" })] }),
      makeJpeg(40, 30, { extra: [...exifSegment(undefined), ...exifSegment(6)] }),
      gifWithFrames(10, 10, [
        { left: 8, top: 8, width: 6, height: 4 },
        { width: 3, height: 3 },
      ]),
      gifWithFrames(0, 0, [{ width: 6, height: 4 }]),
      webpCanvas(37, 23, 37, 23),
      webpDeclaring(30, 20),
    ];
    for (const sample of samples) {
      const reasons = everyCut(sample);
      expect(reasons.every((reason) => reason === "damaged" || reason === "not-a-picture")).toBe(
        true,
      );
    }
  });

  it("refuses a PNG whose IHDR length, CRC, depth or chunk lengths lie", () => {
    const good = makePng(3, 2);
    const lyingLength = Uint8Array.from(good);
    lyingLength[11] = 14;
    const badCrc = Uint8Array.from(good);
    badCrc[32] = (badCrc[32] as number) ^ 0xff;
    const badDepth = concat(pngSignature, pngIhdr(3, 2, 3, 6), good.subarray(33));
    // A chunk after IHDR declaring 2³¹ − 1 bytes, and one declaring more than PNG allows.
    const hugeChunk = concat(good.subarray(0, 33), [0x7f, 0xff, 0xff, 0xff], asciiBytes("IDAT"));
    const overMax = concat(good.subarray(0, 33), [0xff, 0xff, 0xff, 0xff], asciiBytes("IDAT"));
    const noEnd = concat(good.subarray(0, good.length - 12));
    const noImage = concat(pngSignature, pngIhdr(3, 2), pngChunk("IEND", []));
    const notFirst = concat(pngSignature, pngChunk("tEXt", asciiBytes("a\0b")), pngIhdr(3, 2));
    for (const data of [
      lyingLength,
      badCrc,
      badDepth,
      hugeChunk,
      overMax,
      noEnd,
      noImage,
      notFirst,
    ]) {
      expect(readPictureHeader(data)).toMatchObject({ kind: "refused", reason: "damaged" });
    }
  });

  it("refuses PNG and GIF sizes of zero, and a PNG dimension of 2³¹", () => {
    expect(readPictureHeader(pngDeclaring(0, 5))).toMatchObject({ reason: "damaged" });
    expect(readPictureHeader(pngDeclaring(2 ** 31, 1))).toMatchObject({ reason: "damaged" });
    expect(readPictureHeader(makeGif(0, 5))).toMatchObject({ reason: "damaged" });
    expect(readPictureHeader(makeGif(5, 0))).toMatchObject({ reason: "damaged" });
    expect(readPictureHeader(makeJpeg(0, 8))).toMatchObject({ reason: "damaged" });
  });

  it("refuses a JPEG with no frame, a segment running past the end, or too many segments", () => {
    const good = makeJpeg(8, 8);
    // Take the frame out: SOI, then everything from the first DHT on.
    const sofAt = good.findIndex((byte, index) => byte === 0xff && good[index + 1] === 0xc0);
    const noFrame = concat(good.subarray(0, sofAt), good.subarray(sofAt + 13));
    expect(readPictureHeader(noFrame)).toMatchObject({ reason: "damaged" });

    const pastEnd = concat([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xf0], [0, 0, 0]);
    expect(readPictureHeader(pastEnd)).toMatchObject({ reason: "damaged" });

    const noEnd = good.subarray(0, good.length - 2);
    expect(readPictureHeader(noEnd)).toMatchObject({ reason: "damaged" });

    // Thousands of empty comments before the frame are walked, and the picture read.
    const comments = repeated([0xff, 0xfe, 0x00, 0x02], 5000);
    expect(readPictureHeader(makeJpeg(8, 8, { extra: comments }))).toEqual(
      shown("image/jpeg", 8, 8),
    );
    // More than any picture has: refused, quickly.
    const tooMany = repeated([0xff, 0xfe, 0x00, 0x02], maxJpegSegments + 1);
    const started = performance.now();
    expect(readPictureHeader(makeJpeg(8, 8, { extra: tooMany }))).toMatchObject({
      reason: "damaged",
    });
    // Fill bytes, by the hundred thousand, then nothing.
    const fill = concat([0xff, 0xd8], new Uint8Array(200_000).fill(0xff));
    expect(readPictureHeader(fill)).toMatchObject({ reason: "damaged" });
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("refuses a WebP whose RIFF size or chunk sizes lie", () => {
    const riffTooBig = Uint8Array.from(webpLossy1x1);
    riffTooBig.set(le32(0xfffffff0), 4);
    const riffTooSmall = Uint8Array.from(webpLossy1x1);
    riffTooSmall.set(le32(4), 4);
    const chunkTooBig = Uint8Array.from(webpLossy1x1);
    chunkTooBig.set(le32(0x7fffffff), 16);
    const notKeyFrame = Uint8Array.from(webpLossy1x1);
    notKeyFrame[20] = (notKeyFrame[20] as number) | 1;
    const lossless = Uint8Array.from(webpLossless1x1);
    lossless[20] = 0x2e;
    // VP8X with only metadata, no image.
    const noImage = concat(
      asciiBytes("RIFF"),
      le32(4 + 18),
      asciiBytes("WEBP"),
      asciiBytes("VP8X"),
      le32(10),
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    );
    for (const data of [riffTooBig, riffTooSmall, chunkTooBig, notKeyFrame, lossless, noImage]) {
      expect(readPictureHeader(data)).toMatchObject({ kind: "refused", reason: "damaged" });
    }
  });

  it("takes a picture with something after its end as the picture its header says, nothing more", () => {
    const script = new TextEncoder().encode("<script>alert(1)</script>");
    expect(readPictureHeader(concat(makePng(3, 2), script))).toEqual(shown("image/png", 3, 2));
    expect(readPictureHeader(concat(makeJpeg(8, 8), script))).toEqual(shown("image/jpeg", 8, 8));
    expect(readPictureHeader(concat(makeGif(), script))).toEqual(gifShown(1, 1, 1, 1));
    expect(readPictureHeader(concat(webpLossy1x1, script))).toEqual(shown("image/webp", 1, 1));
    // A script that starts with a picture's first bytes, and goes on as a script.
    const fake = concat(pngSignature, script);
    expect(readPictureHeader(fake)).toMatchObject({ reason: "damaged" });
  });

  it("never throws, whatever the bytes", () => {
    let state = 12345;
    const next = () => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state;
    };
    const starts = [
      makePng(3, 2),
      makeJpeg(16, 8, { orientation: 6 }),
      makeGif(2, 2),
      webpAlpha1x1,
      webpAnimated1x1,
      makePng(30, 20, { before: [pngExif(6, { order: "II" })] }),
      makeJpeg(40, 30, { extra: [...exifSegment(undefined), ...exifSegment(6)] }),
      gifWithFrames(10, 10, [
        { left: 8, top: 8, width: 6, height: 4 },
        { width: 3, height: 3 },
      ]),
      gifWithFrames(0, 0, [{ width: 6, height: 4 }]),
      webpCanvas(37, 23, 37, 23),
      webpDeclaring(30, 20),
    ];
    for (let round = 0; round < 6000; round += 1) {
      const base = starts[round % starts.length] as Uint8Array;
      const data = Uint8Array.from(base);
      const changes = 1 + (next() % 4);
      for (let change = 0; change < changes; change += 1) {
        data[next() % data.length] = next() & 0xff;
      }
      const cut = data.subarray(0, next() % (data.length + 1));
      expect(() => readPictureHeader(cut)).not.toThrow();
    }
    expect(() => readPictureHeader(fromHex("ffd8ff"))).not.toThrow();
    expect(() => readPictureHeader(Uint8Array.from(le16(0)))).not.toThrow();
  });
});
