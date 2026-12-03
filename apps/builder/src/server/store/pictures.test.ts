// @vitest-environment node
//
// Pictures in the store (M1-T12): checked from their bytes, stored once per
// hash, added to the site by an `addAsset` transaction like any other change,
// read back byte for byte, and never left half written.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  assetFileName,
  limits as siteLimits,
  newId,
  seededRandom,
  type Asset,
  type ProjectStore,
  type Site,
  type Transaction,
} from "@builder/site-model";
import { bakerySite, minimalSite } from "@builder/site-model/fixtures";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  asciiBytes,
  concat,
  exifSegmentOf,
  gifWithFrames,
  makeAnimatedGif,
  makeGif,
  makeJpeg,
  makePng,
  makeWebp,
  pngDeclaring,
  pngExif,
  pngExifOf,
  phoneTiff,
  webpAnimated1x1,
  webpDeclaring,
  webpLossy1x1,
} from "../images/samples";
import { storeLimits } from "./file-store";
import { nodeStoreFs, type StoreFs } from "./fs-seam";
import { messages, pictureTooBig, pictureTooManyPixels } from "./messages";
import {
  errorOf,
  listFiles,
  logLines,
  makeStore,
  makeTempDir,
  plainProblems,
  recordingFs,
  removeDir,
  snapshot,
  value,
  type FsCall,
} from "./test-support";

let dataDir: string;

beforeEach(async () => {
  dataDir = await makeTempDir();
});

afterEach(async () => {
  await removeDir(dataDir);
});

const projectPath = (id: string) => path.join(dataDir, "projects", id);
const assetsPath = (id: string) => path.join(projectPath(id), "assets");
const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

async function newProject(store: ProjectStore = makeStore(dataDir), site: Site = minimalSite) {
  return value(await store.createProject({ site })).id;
}

/** The names in a project's `assets/`, without temporary files. */
async function pictureFiles(id: string): Promise<string[]> {
  return (await readdir(assetsPath(id)).catch((): string[] => [])).sort();
}

const ioError = (code: string): Error => Object.assign(new Error(code), { code });

// ---------------------------------------------------------------------------

describe("adding a picture", () => {
  it.each([
    ["a PNG", makePng(3, 2), "image/png", 3, 2],
    ["a JPEG", makeJpeg(20, 11), "image/jpeg", 20, 11],
    [
      "a JPEG turned a quarter by its orientation",
      makeJpeg(20, 11, { orientation: 6 }),
      "image/jpeg",
      11,
      20,
    ],
    ["a GIF", makeGif(4, 3), "image/gif", 4, 3],
    ["an animated GIF", makeAnimatedGif(), "image/gif", 1, 1],
    ["a lossless WebP", makeWebp(5, 7), "image/webp", 5, 7],
    ["a lossy WebP", webpLossy1x1, "image/webp", 1, 1],
    ["an animated WebP", webpAnimated1x1, "image/webp", 1, 1],
    [
      "a PNG turned a quarter by its eXIf orientation",
      makePng(30, 20, { before: [pngExif(6)] }),
      "image/png",
      20,
      30,
    ],
    [
      "a phone's JPEG, Make and Model before its orientation, little-endian",
      makeJpeg(40, 30, { extra: exifSegmentOf(phoneTiff(6, "II")) }),
      "image/jpeg",
      30,
      40,
    ],
    [
      "a phone's JPEG, Make and Model before its orientation, big-endian",
      makeJpeg(40, 30, { extra: exifSegmentOf(phoneTiff(8, "MM")) }),
      "image/jpeg",
      30,
      40,
    ],
    [
      "a phone's JPEG, Make and Model and an orientation that doesn't turn it",
      makeJpeg(40, 30, { extra: exifSegmentOf(phoneTiff(3, "II")) }),
      "image/jpeg",
      40,
      30,
    ],
    [
      "a PNG whose eXIf has Make and Model before its orientation",
      makePng(30, 20, { before: [pngExifOf(phoneTiff(6, "MM"))] }),
      "image/png",
      20,
      30,
    ],
    [
      "a GIF whose first frame reaches past its screen, at the frame's size",
      gifWithFrames(10, 10, [{ width: 20, height: 15 }]),
      "image/gif",
      20,
      15,
    ],
    [
      "a GIF with a 1 × 1 screen over an 8,000 × 6,000 frame, at the frame's size",
      gifWithFrames(1, 1, [{ width: 8000, height: 6000 }]),
      "image/gif",
      8000,
      6000,
    ],
    [
      "a PNG with a script after its end, as it was uploaded",
      concat(makePng(2, 2), new TextEncoder().encode("<script>alert(1)</script>")),
      "image/png",
      2,
      2,
    ],
  ] as const)(
    "stores %s with its type, size and hash, through an addAsset transaction",
    async (_, data, type, width, height) => {
      const store = makeStore(dataDir);
      const id = await newProject(store);
      const added = value(await store.addPicture(id, { bytes: data, name: "shop-front.jpg" }));

      const hash = sha256(data);
      const expected = {
        hash,
        type,
        width,
        height,
        bytes: data.byteLength,
        name: "shop-front.jpg",
      };
      expect(added.asset).toMatchObject(expected);
      expect(added.site.assets).toEqual({ [added.asset.id]: added.asset });
      expect(added.transaction).toMatchObject({
        kind: "change",
        actor: "owner",
        label: "Added a picture",
        ops: [{ type: "addAsset", asset: added.asset }],
        inverse: [{ type: "removeAsset", assetId: added.asset.id }],
      });
      expect(added.cursor.undo).toMatchObject({ transactionId: added.transaction.id });

      // The file is named by the hash and the type decided from the bytes, and holds them as they were.
      const fileName = assetFileName({ hash, type });
      expect(await pictureFiles(id)).toEqual([fileName]);
      expect(new Uint8Array(await readFile(path.join(assetsPath(id), fileName)))).toEqual(data);
      expect(await logLines(projectPath(id))).toEqual([added.transaction]);

      // After a restart: the same site, and the picture reads back byte for byte.
      const restarted = makeStore(dataDir);
      expect(value(await restarted.readProject(id)).site.assets).toEqual(added.site.assets);
      const read = value(await restarted.readPicture(id, hash));
      expect({ ...read, data: undefined }).toEqual({
        hash,
        type,
        bytes: data.byteLength,
        data: undefined,
      });
      expect(new Uint8Array(read.data)).toEqual(data);
    },
  );

  it("stores the same bytes once, as two pictures; removing one leaves the other", async () => {
    const recorded = recordingFs();
    const store = makeStore(dataDir, { fs: recorded.fs });
    const id = await newProject(store);
    const data = makePng(3, 2);
    const first = value(await store.addPicture(id, { bytes: data, name: "one.png" }));
    recorded.calls.length = 0;
    const second = value(await store.addPicture(id, { bytes: data, name: "two.png" }));
    // The file already there is not written again.
    expect(
      recorded.calls.filter(
        (call) => call.step === "writeNew" && call.paths.some((at) => at.includes("assets")),
      ),
    ).toEqual([]);
    expect(second.asset.id).not.toBe(first.asset.id);
    expect(second.asset.hash).toBe(first.asset.hash);
    expect(Object.keys(second.site.assets).sort()).toEqual(
      [first.asset.id, second.asset.id].sort(),
    );
    expect(await pictureFiles(id)).toEqual([assetFileName(first.asset)]);

    const removed = value(
      await store.applyTransaction(id, {
        actor: "owner",
        label: "Removed a picture",
        ops: [{ type: "removeAsset", assetId: first.asset.id }],
      }),
    );
    expect(Object.keys(removed.site.assets)).toEqual([second.asset.id]);
    expect(new Uint8Array(value(await store.readPicture(id, first.asset.hash)).data)).toEqual(data);
    expect(await pictureFiles(id)).toEqual([assetFileName(first.asset)]);
  });

  it("writes the file again when one of the wrong size is in its place, without reading it", async () => {
    const recorded = recordingFs();
    const store = makeStore(dataDir, { fs: recorded.fs });
    const id = await newProject(store);
    const data = makeJpeg(16, 16);
    const first = value(await store.addPicture(id, { bytes: data, name: "a.jpg" }));
    const file = path.join(assetsPath(id), assetFileName(first.asset));
    await writeFile(file, data.subarray(0, 10));
    recorded.calls.length = 0;
    value(await store.addPicture(id, { bytes: data, name: "b.jpg" }));
    expect(new Uint8Array(await readFile(file))).toEqual(data);
    expect(
      recorded.calls.filter((call) => call.step === "readLimited" && call.paths.includes(file)),
    ).toEqual([]);
  });

  it("writes the file again when one of the right size but other bytes is in its place, so adding it again repairs it", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    const data = makeJpeg(16, 16);
    const first = value(await store.addPicture(id, { bytes: data, name: "a.jpg" }));
    const file = path.join(assetsPath(id), assetFileName(first.asset));
    const flipped = Uint8Array.from(data);
    flipped[40] = (flipped[40] as number) ^ 0xff;
    await writeFile(file, flipped);
    expect(errorOf(await store.readPicture(id, first.asset.hash))).toMatchObject({
      code: "damaged-picture",
      message: messages.pictureLost,
    });

    const again = value(await store.addPicture(id, { bytes: data, name: "a.jpg" }));
    expect(new Uint8Array(await readFile(file))).toEqual(data);
    expect(new Uint8Array(value(await store.readPicture(id, first.asset.hash)).data)).toEqual(data);
    expect(again.asset.hash).toBe(first.asset.hash);
    expect((await pictureFiles(id)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("writes the file again when the copy there can't be read, so adding it again repairs it", async () => {
    let failRead: string | undefined;
    const calls: string[][] = [];
    const fs: StoreFs = {
      ...nodeStoreFs,
      readLimited: async (at, limit) => {
        if (at === failRead) throw ioError("EIO");
        return nodeStoreFs.readLimited(at, limit);
      },
      rename: async (from, to) => {
        calls.push([from, to]);
        return nodeStoreFs.rename(from, to);
      },
    };
    const store = makeStore(dataDir, { fs });
    const id = await newProject(store);
    const data = makeJpeg(16, 16);
    const first = value(await store.addPicture(id, { bytes: data, name: "a.jpg" }));
    const file = path.join(assetsPath(id), assetFileName(first.asset));
    calls.length = 0;
    failRead = file;
    const again = value(await store.addPicture(id, { bytes: data, name: "a.jpg" }));
    expect(again.asset.hash).toBe(first.asset.hash);
    // Written through a temporary file renamed over it.
    expect(calls.filter(([, to]) => to === file)).toHaveLength(1);
    failRead = undefined;
    expect(new Uint8Array(value(await store.readPicture(id, first.asset.hash)).data)).toEqual(data);
    expect((await pictureFiles(id)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("moves a folder in a picture's place aside, keeping it, and writes the file", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    const data = makeJpeg(16, 16);
    const first = value(await store.addPicture(id, { bytes: data, name: "a.jpg" }));
    const name = assetFileName(first.asset);
    const file = path.join(assetsPath(id), name);
    await rm(file);
    await mkdir(file);
    await writeFile(path.join(file, "kept.txt"), "something");
    expect(errorOf(await store.readPicture(id, first.asset.hash)).code).toBe("damaged-picture");

    value(await store.addPicture(id, { bytes: data, name: "a.jpg" }));
    expect(new Uint8Array(await readFile(file))).toEqual(data);
    const aside = (await pictureFiles(id)).filter((entry) => entry.endsWith(".aside"));
    expect(aside).toHaveLength(1);
    expect(aside[0]?.startsWith(`.${name}.`)).toBe(true);
    expect(await readFile(path.join(assetsPath(id), aside[0] as string, "kept.txt"), "utf8")).toBe(
      "something",
    );
    // Opening the project again leaves it where it is.
    expect(value(await makeStore(dataDir).readProject(id)).site.assets).toEqual(
      expect.objectContaining({ [first.asset.id]: first.asset }),
    );
    expect((await pictureFiles(id)).filter((entry) => entry.endsWith(".aside"))).toEqual(aside);
  });

  it("keeps the person's name for it, tidied: the last part, no control characters, cut to fit", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    const data = makeGif();
    const nameOf = async (name: unknown) =>
      value(await store.addPicture(id, { bytes: data, name: name as string })).asset.name;
    expect(await nameOf("C:\\Users\\me\\Pictures\\café front.gif")).toBe("café front.gif");
    expect(await nameOf("../../etc/passwd")).toBe("passwd");
    expect(await nameOf("  bad\u0000name\u001f.gif\n")).toBe("badname.gif");
    // C1 controls, marks that turn the direction of text, line and paragraph separators.
    expect(await nameOf("photo\u0085\u009f.gif")).toBe("photo.gif");
    expect(await nameOf("\u202Egpj.exe\u202C\u2066\u2069\u200E\u200F\u061C.gif")).toBe(
      "gpj.exe.gif",
    );
    expect(await nameOf("two\u2028lines\u2029.gif")).toBe("twolines.gif");
    expect(await nameOf("café \u00A0front.gif")).toBe("café \u00A0front.gif");
    expect(await nameOf("")).toBe("Picture");
    expect(await nameOf(undefined)).toBe("Picture");
    const long = `${"a".repeat(199)}😀.gif`;
    const cut = await nameOf(long);
    expect(cut).toBe("a".repeat(199));
    expect(cut.length).toBeLessThanOrEqual(siteLimits.assetName);
  });

  it("runs two pictures added together one after the other", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    const [a, b] = await Promise.all([
      store.addPicture(id, { bytes: makePng(1, 1), name: "a.png" }),
      store.addPicture(id, { bytes: makeGif(), name: "b.gif" }),
    ]);
    const second = value(b);
    expect(Object.keys(second.site.assets)).toHaveLength(2);
    expect(Object.keys(value(a).site.assets)).toHaveLength(1);
    expect(await logLines(projectPath(id))).toHaveLength(2);
  });

  it("gives a new picture an id that no picture in the history has", async () => {
    const id = await newProject();
    // Two stores drawing the same random numbers: the second's first draw is the first picture's id.
    const store = makeStore(dataDir, { random: seededRandom(7) });
    const first = value(await store.addPicture(id, { bytes: makePng(1, 1), name: "a.png" }));
    value(await store.undo(id));
    expect(value(await store.readProject(id)).site.assets).toEqual({});
    const again = makeStore(dataDir, { random: seededRandom(7) });
    const second = value(await again.addPicture(id, { bytes: makeGif(), name: "b.gif" }));
    expect(second.asset.id).not.toBe(first.asset.id);
  });
});

// ---------------------------------------------------------------------------

describe("what is refused, writing nothing", () => {
  const html = new TextEncoder().encode("<!doctype html><html><script>alert(1)</script></html>");
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
  const avif = concat([0, 0, 0, 0x1c], asciiBytes("ftypavif"), [0, 0, 0, 0]);
  const cutPng = makePng(3, 2).subarray(0, 40);

  it.each([
    [
      "text",
      new TextEncoder().encode("Opening times"),
      "photo.png",
      "unsupported-picture",
      messages.notAPicture,
    ],
    [
      "a web page named as a picture",
      html,
      "photo.jpg",
      "unsupported-picture",
      messages.notAPicture,
    ],
    [
      "an empty upload",
      new Uint8Array(0),
      "empty.png",
      "unsupported-picture",
      messages.notAPicture,
    ],
    [
      "an SVG drawing named as a PNG",
      svg,
      "logo.png",
      "unsupported-picture",
      messages.pictureDrawing,
    ],
    ["an AVIF picture", avif, "photo.avif", "unsupported-picture", messages.pictureOtherFormat],
    ["a PNG cut short", cutPng, "photo.png", "damaged-picture", messages.pictureDamaged],
    [
      "a JPEG cut short",
      makeJpeg(16, 16).subarray(0, 150),
      "photo.jpg",
      "damaged-picture",
      messages.pictureDamaged,
    ],
    [
      "a PNG declaring a width of 2³¹",
      pngDeclaring(2 ** 31, 1),
      "big.png",
      "damaged-picture",
      messages.pictureDamaged,
    ],
    [
      "a PNG declaring 65,535 × 65,535",
      pngDeclaring(65_535, 65_535),
      "big.png",
      "too-large",
      pictureTooManyPixels(storeLimits.pictureSide, storeLimits.picturePixels),
    ],
    [
      "a WebP declaring 2²⁴ × 2²⁴",
      webpDeclaring(2 ** 24, 2 ** 24),
      "big.webp",
      "too-large",
      pictureTooManyPixels(storeLimits.pictureSide, storeLimits.picturePixels),
    ],
    [
      "a GIF of 10,000 × 10,000 (each side fits, the whole doesn't)",
      makeGif(10_000, 10_000),
      "big.gif",
      "too-large",
      pictureTooManyPixels(storeLimits.pictureSide, storeLimits.picturePixels),
    ],
    [
      "a GIF with a 1 × 1 screen over a 20,000 × 20,000 first frame",
      gifWithFrames(1, 1, [{ width: 20_000, height: 20_000 }]),
      "big.gif",
      "too-large",
      pictureTooManyPixels(storeLimits.pictureSide, storeLimits.picturePixels),
    ],
    [
      "a small GIF whose second frame reaches past 20,000 pixels",
      gifWithFrames(10, 10, [
        { width: 10, height: 10 },
        { left: 19_990, width: 20, height: 1 },
      ]),
      "big.gif",
      "too-large",
      messages.pictureFrameTooLarge,
    ],
    [
      "a small GIF whose second frame has too many pixels",
      gifWithFrames(10, 10, [
        { width: 10, height: 10 },
        { width: 8000, height: 8000 },
      ]),
      "big.gif",
      "too-large",
      messages.pictureFrameTooLarge,
    ],
    [
      "a GIF shown at 10 × 10 with a later 9,000 × 9,000 frame",
      gifWithFrames(10, 10, [
        { width: 10, height: 10 },
        { width: 9000, height: 9000 },
      ]),
      "moving.gif",
      "too-large",
      messages.pictureFrameTooLarge,
    ],
    [
      "an arithmetic-coded JPEG",
      makeJpeg(8, 8, { frame: 0xc9 }),
      "photo.jpg",
      "unsupported-picture",
      messages.pictureJpegKind,
    ],
    [
      "a JPEG with 12-bit samples",
      makeJpeg(8, 8, { frame: 0xc1, precision: 12 }),
      "photo.jpg",
      "unsupported-picture",
      messages.pictureJpegKind,
    ],
  ] as const)("refuses %s with a plain message", async (_, data, name, code, message) => {
    const id = await newProject();
    const before = await snapshot(dataDir);
    const error = errorOf(await makeStore(dataDir).addPicture(id, { bytes: data, name }));
    expect(error).toMatchObject({ code, message });
    expect(plainProblems(error.message)).toEqual([]);
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("refuses a picture over the size limit before reading anything from it", async () => {
    const id = await newProject();
    const before = await snapshot(dataDir);
    // A real PNG, padded past the limit after its end.
    const data = new Uint8Array(storeLimits.pictureBytes + 1);
    data.set(makePng(3, 2));
    const error = errorOf(
      await makeStore(dataDir).addPicture(id, { bytes: data, name: "big.png" }),
    );
    expect(error).toMatchObject({
      code: "too-large",
      message: pictureTooBig(storeLimits.pictureBytes),
    });
    expect(error.message).toContain("up to 10 MB");
    expect(await snapshot(dataDir)).toEqual(before);
    // At the limit, it is taken.
    const atLimit = data.subarray(0, storeLimits.pictureBytes);
    expect(
      value(await makeStore(dataDir).addPicture(id, { bytes: atLimit, name: "ok.png" })).asset
        .bytes,
    ).toBe(storeLimits.pictureBytes);
  });

  it("applies the limits it is given: bytes, a side, and pixels in all", async () => {
    const id = await newProject();
    const store = makeStore(dataDir, {
      limits: { pictureBytes: 100, pictureSide: 50, picturePixels: 1000 },
    });
    expect(errorOf(await store.addPicture(id, { bytes: makeJpeg(8, 8), name: "a" })).message).toBe(
      pictureTooBig(100),
    );
    expect(errorOf(await store.addPicture(id, { bytes: makeGif(51, 1), name: "a" })).message).toBe(
      pictureTooManyPixels(50, 1000),
    );
    expect(errorOf(await store.addPicture(id, { bytes: makeGif(1, 51), name: "a" })).code).toBe(
      "too-large",
    );
    expect(errorOf(await store.addPicture(id, { bytes: makeGif(32, 32), name: "a" })).code).toBe(
      "too-large",
    );
    expect(
      value(await store.addPicture(id, { bytes: makeGif(50, 20), name: "a" })).asset.width,
    ).toBe(50);
  });

  it("refuses a picture past the site's 500, before its file is written", async () => {
    const random = seededRandom(3);
    const assets: Record<string, Asset> = {};
    for (let index = 0; index < siteLimits.assets; index += 1) {
      const id = newId("asset", random);
      assets[id] = {
        id,
        hash: "0".repeat(64),
        type: "image/png",
        width: 1,
        height: 1,
        bytes: 1,
        name: "p",
      };
    }
    const id = await newProject(makeStore(dataDir), { ...minimalSite, assets });
    const before = await snapshot(dataDir);
    const error = errorOf(
      await makeStore(dataDir).addPicture(id, { bytes: makePng(1, 1), name: "p" }),
    );
    expect(error.code).toBe("refused");
    expect(error.transaction).toMatchObject({
      code: "op-refused",
      failed: { error: { code: "limit-reached" } },
    });
    expect(plainProblems(error.message)).toEqual([]);
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("refuses a picture whose change would fill the history, before its file is written", async () => {
    const id = await newProject();
    const before = await snapshot(dataDir);
    const store = makeStore(dataDir, { limits: { history: 200 } });
    const error = errorOf(await store.addPicture(id, { bytes: makePng(1, 1), name: "p" }));
    expect(error).toMatchObject({ code: "history-full", message: messages.historyFull });
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("refuses a change that adds a picture any other way, writing nothing", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    const before = await snapshot(dataDir);
    const asset: Asset = {
      id: "asset_0000000000" as Asset["id"],
      hash: sha256(makePng(1, 1)),
      type: "image/png",
      width: 1,
      height: 1,
      bytes: makePng(1, 1).byteLength,
      name: "made up.png",
    };
    const error = errorOf(
      await store.applyTransaction(id, {
        actor: "owner",
        label: "Added a picture",
        ops: [
          { type: "setSiteName", name: "A" },
          { type: "addAsset", asset },
        ],
      }),
    );
    expect(error).toMatchObject({ code: "fault", message: messages.fault });
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("refuses something that is not bytes, or a project it doesn't have", async () => {
    const id = await newProject();
    const store = makeStore(dataDir);
    expect(
      errorOf(await store.addPicture(id, { bytes: "abc" as unknown as Uint8Array, name: "a" }))
        .code,
    ).toBe("fault");
    expect(errorOf(await store.addPicture(id, undefined as never)).code).toBe("fault");
    expect(
      errorOf(await store.addPicture("proj_0000000000", { bytes: makeGif(), name: "a" })).code,
    ).toBe("unknown-project");
    expect(errorOf(await store.addPicture("../x", { bytes: makeGif(), name: "a" })).code).toBe(
      "unknown-project",
    );
  });
});

// ---------------------------------------------------------------------------

describe("undo and redo", () => {
  it("undo takes the picture out of the site and leaves its file; redo brings the same picture back", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    const data = makeJpeg(24, 16);
    const added = value(await store.addPicture(id, { bytes: data, name: "front.jpg" }));
    const file = assetFileName(added.asset);

    const undone = value(await store.undo(id));
    expect(undone.site.assets).toEqual({});
    expect(undone.transaction).toMatchObject({ kind: "undo", ops: [{ type: "removeAsset" }] });
    expect(await pictureFiles(id)).toEqual([file]);
    // Still readable: undo's partner can bring it back.
    expect(new Uint8Array(value(await store.readPicture(id, added.asset.hash)).data)).toEqual(data);

    const redone = value(await store.redo(id));
    expect(redone.site.assets).toEqual({ [added.asset.id]: added.asset });
    expect(await pictureFiles(id)).toEqual([file]);

    const restarted = makeStore(dataDir);
    const view = value(await restarted.readProject(id));
    expect(view.site.assets).toEqual(redone.site.assets);
    expect(view.cursor.undo).toMatchObject({ transactionId: redone.transaction.id });
    expect(new Uint8Array(value(await restarted.readPicture(id, added.asset.hash)).data)).toEqual(
      data,
    );
    expect((await logLines(projectPath(id))).map((line) => (line as Transaction).kind)).toEqual([
      "change",
      "undo",
      "redo",
    ]);
  });

  it("a version brought back brings back its picture, whose file is still there", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    const data = makeGif(2, 2);
    const added = value(await store.addPicture(id, { bytes: data, name: "a.gif" }));
    const version = value(await store.createVersion(id, { name: "With the picture" }));
    value(
      await store.applyTransaction(id, {
        actor: "owner",
        label: "Removed a picture",
        ops: [{ type: "removeAsset", assetId: added.asset.id }],
      }),
    );
    const restored = value(await store.restoreVersion(id, version.id));
    expect(restored.site.assets).toEqual({ [added.asset.id]: added.asset });
    expect(new Uint8Array(value(await store.readPicture(id, added.asset.hash)).data)).toEqual(data);
  });
});

// ---------------------------------------------------------------------------

describe("reading a picture back", () => {
  it("refuses a hash the project doesn't have without building a path from it", async () => {
    const other = await newProject();
    const otherPicture = value(
      await makeStore(dataDir).addPicture(other, { bytes: makePng(2, 2), name: "other.png" }),
    );
    const recorded = recordingFs();
    const store = makeStore(dataDir, { fs: recorded.fs });
    const id = await newProject(store);
    value(await store.addPicture(id, { bytes: makePng(1, 1), name: "mine.png" }));

    for (const asked of [
      otherPicture.asset.hash,
      "0".repeat(64),
      otherPicture.asset.hash.toUpperCase(),
      `${otherPicture.asset.hash}.png`,
      "../../../../etc/passwd",
      `../${other}/assets/${assetFileName(otherPicture.asset)}`,
      "",
      "a".repeat(10_000),
      undefined as unknown as string,
    ]) {
      recorded.calls.length = 0;
      const error = errorOf(await store.readPicture(id, asked));
      expect(error).toMatchObject({ code: "unknown-picture", message: messages.unknownPicture });
      const touched = recorded.calls.flatMap((call) => call.paths);
      if (typeof asked === "string" && asked !== "") {
        expect(touched.some((at) => at.includes(asked))).toBe(false);
      }
      expect(touched.some((at) => at.includes(`${path.sep}assets`))).toBe(false);
    }
  });

  it("opens a project whose picture's file is missing, and says the picture is lost when it is read", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    const data = makePng(3, 3);
    const added = value(await store.addPicture(id, { bytes: data, name: "a.png" }));
    const file = path.join(assetsPath(id), assetFileName(added.asset));

    await rm(file);
    const restarted = makeStore(dataDir);
    expect(value(await restarted.readProject(id)).site.assets).toEqual(added.site.assets);
    const lost = errorOf(await restarted.readPicture(id, added.asset.hash));
    expect(lost).toMatchObject({ code: "damaged-picture", message: messages.pictureLost });
    expect(plainProblems(lost.message)).toEqual([]);

    // The same size with other bytes, or another size: lost too.
    const swapped = Uint8Array.from(data);
    swapped[swapped.length - 20] = (swapped[swapped.length - 20] as number) ^ 0xff;
    await writeFile(file, swapped);
    expect(errorOf(await restarted.readPicture(id, added.asset.hash)).code).toBe("damaged-picture");
    await writeFile(file, concat(data, [0]));
    expect(errorOf(await restarted.readPicture(id, added.asset.hash)).code).toBe("damaged-picture");

    // Adding the same picture again puts the file back.
    await rm(file);
    value(await restarted.addPicture(id, { bytes: data, name: "a.png" }));
    expect(new Uint8Array(value(await restarted.readPicture(id, added.asset.hash)).data)).toEqual(
      data,
    );
  });

  it("a site's picture whose file was never brought (a site given to createProject) reads as lost", async () => {
    const id = await newProject(makeStore(dataDir), bakerySite);
    const [asset] = Object.values(bakerySite.assets);
    expect(asset).toBeDefined();
    expect(errorOf(await makeStore(dataDir).readPicture(id, asset?.hash ?? "")).code).toBe(
      "damaged-picture",
    );
  });
});

// ---------------------------------------------------------------------------

describe("a picture written half-way", () => {
  /** Adds a picture with the file system stopping at the `stopAt`-th call of the add (counted from 0). */
  async function addStoppingAt(
    id: string,
    data: Uint8Array,
    stopAt: number,
    partial?: (call: FsCall, args: unknown[]) => Promise<void>,
  ): Promise<{ stopped: boolean; count: number }> {
    let counting = false;
    let count = 0;
    const recorded = recordingFs(() => {
      if (!counting) return false;
      return count++ === stopAt;
    }, partial);
    const store = makeStore(dataDir, { fs: recorded.fs });
    value(await store.readProject(id));
    counting = true;
    const result = await store.addPicture(id, { bytes: data, name: "half.png" });
    return { stopped: !result.ok, count };
  }

  /** What every opening after a stop must find: every picture in the site has its whole file, and no temporary file is left. */
  async function expectWhole(id: string): Promise<Site> {
    const store = makeStore(dataDir);
    const view = value(await store.readProject(id));
    for (const asset of Object.values(view.site.assets)) {
      const file = path.join(assetsPath(id), assetFileName(asset));
      expect(sha256(await readFile(file))).toBe(asset.hash);
      expect(value(await store.readPicture(id, asset.hash)).bytes).toBe(asset.bytes);
    }
    expect((await pictureFiles(id)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    return view.site;
  }

  it("leaves no picture pointing at a missing or partial file, wherever the add stops", async () => {
    const data = makePng(40, 30);
    // How many calls a whole add makes, with the project already open.
    const probeId = await newProject();
    const whole = await addStoppingAt(probeId, data, Number.POSITIVE_INFINITY);
    expect(whole.stopped).toBe(false);
    const total = whole.count;
    expect(total).toBeGreaterThan(5);

    let stops = 0;
    for (let stopAt = 0; stopAt < total; stopAt += 1) {
      const id = await newProject();
      const { stopped } = await addStoppingAt(id, data, stopAt);
      if (!stopped) continue;
      stops += 1;
      const site = await expectWhole(id);
      expect(Object.keys(site.assets).length).toBeLessThanOrEqual(1);
    }
    expect(stops).toBeGreaterThan(5);
  });

  it("clears half a picture's temporary file on the next opening, and the site has no picture", async () => {
    const data = makeJpeg(64, 64);
    // Stop at the temporary file's write, with half of it written.
    const halfId = await newProject();
    let counting = false;
    const recorded = recordingFs(
      (call) =>
        counting && call.step === "writeNew" && call.paths.some((at) => at.endsWith(".tmp")),
      async (call, args) => {
        await nodeStoreFs.writeNew(
          call.paths[0] as string,
          (args[1] as Uint8Array).subarray(0, 50),
        );
      },
    );
    const store = makeStore(dataDir, { fs: recorded.fs });
    value(await store.readProject(halfId));
    counting = true;
    expect((await store.addPicture(halfId, { bytes: data, name: "half.jpg" })).ok).toBe(false);
    expect((await pictureFiles(halfId)).some((name) => name.endsWith(".tmp"))).toBe(true);

    const site = await expectWhole(halfId);
    expect(site.assets).toEqual({});
    expect(await pictureFiles(halfId)).toEqual([]);
    // And it can be added again.
    expect(
      value(await makeStore(dataDir).addPicture(halfId, { bytes: data, name: "a" })).asset.hash,
    ).toBe(sha256(data));
  });

  it("puts the file and its folder on the disk before the line that refers to it", async () => {
    const recorded = recordingFs();
    const store = makeStore(dataDir, { fs: recorded.fs });
    const id = await newProject(store);
    recorded.calls.length = 0;
    value(await store.addPicture(id, { bytes: makeGif(), name: "a.gif" }));
    const steps = recorded.calls.map(
      (call) => `${call.step} ${path.relative(projectPath(id), call.paths[0] ?? "") || "."}`,
    );
    const at = (step: string) => steps.findIndex((entry) => entry.startsWith(step));
    expect(at("makeDir assets")).toBeGreaterThan(-1);
    expect(steps[at("makeDir assets") + 1]).toBe("syncDir .");
    expect(at("rename assets")).toBeLessThan(at("syncDir assets"));
    expect(at("syncDir assets")).toBeLessThan(at("append history.jsonl"));
  });

  it.each([
    ["the pictures' folder", "assets"],
    ["the project's folder, after making the pictures' folder", "project"],
  ])("refuses the add when %s can't be flushed, with nothing in the site", async (_, which) => {
    const id = await newProject();
    const fs: StoreFs = {
      ...nodeStoreFs,
      syncDir: (at) =>
        (which === "assets" ? path.basename(at) === "assets" : at === projectPath(id))
          ? Promise.reject(ioError("EIO"))
          : nodeStoreFs.syncDir(at),
    };
    const error = errorOf(
      await makeStore(dataDir, { fs }).addPicture(id, { bytes: makeGif(), name: "a" }),
    );
    expect(error).toMatchObject({ code: "storage-failed", message: messages.writeFailed });
    expect(await logLines(projectPath(id))).toEqual([]);
    expect(value(await makeStore(dataDir).readProject(id)).site.assets).toEqual({});
  });

  it("removes its temporary file when writing it fails, before anything else", async () => {
    const id = await newProject();
    const fs: StoreFs = {
      ...nodeStoreFs,
      async writeNew(at, data) {
        if (!at.endsWith(".tmp") || !at.includes(`${path.sep}assets${path.sep}`)) {
          return nodeStoreFs.writeNew(at, data);
        }
        await nodeStoreFs.writeNew(at, data.subarray(0, 10));
        throw ioError("ENOSPC");
      },
    };
    const error = errorOf(
      await makeStore(dataDir, { fs }).addPicture(id, { bytes: makeGif(), name: "a" }),
    );
    expect(error).toMatchObject({ code: "storage-failed", message: messages.writeFailed });
    expect(await pictureFiles(id)).toEqual([]);
    expect(await logLines(projectPath(id))).toEqual([]);
  });

  it("cuts the log back when the site can't be written after the line, and the file stays unused", async () => {
    const id = await newProject();
    // Not a stop: one failure, the rest works.
    const fs: StoreFs = {
      ...nodeStoreFs,
      writeNew: (at, data) =>
        at.includes(".site.json.")
          ? Promise.reject(ioError("EIO"))
          : nodeStoreFs.writeNew(at, data),
    };
    const error = errorOf(
      await makeStore(dataDir, { fs }).addPicture(id, { bytes: makeGif(), name: "a" }),
    );
    expect(error.code).toBe("storage-failed");
    expect(await logLines(projectPath(id))).toEqual([]);
    expect(await pictureFiles(id)).toHaveLength(1);
    expect(value(await makeStore(dataDir).readProject(id)).site.assets).toEqual({});
  });
});

// ---------------------------------------------------------------------------

describe("a new site from a saved version", () => {
  it("brings the version's pictures across, byte for byte, and only those", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    const kept = makePng(4, 4);
    const later = makeJpeg(8, 8);
    const first = value(await store.addPicture(id, { bytes: kept, name: "kept.png" }));
    const twice = value(await store.addPicture(id, { bytes: kept, name: "kept again.png" }));
    const version = value(await store.createVersion(id, { name: "Two pictures" }));
    value(await store.addPicture(id, { bytes: later, name: "later.jpg" }));

    const made = value(await store.createProjectFromVersion(id, version.id));
    expect(made.id).not.toBe(id);
    expect(made.site.assets).toEqual(twice.site.assets);
    expect(made.cursor).toEqual({});
    expect(await pictureFiles(made.id)).toEqual([assetFileName(first.asset)]);
    const restarted = makeStore(dataDir);
    expect(
      new Uint8Array(value(await restarted.readPicture(made.id, first.asset.hash)).data),
    ).toEqual(kept);
    expect(errorOf(await restarted.readPicture(made.id, sha256(later))).code).toBe(
      "unknown-picture",
    );
    expect(
      value(await restarted.listProjects())
        .map((summary) => summary.id)
        .sort(),
    ).toEqual([id, made.id].sort());
    // The new site can be changed, and undo works from its first change.
    value(await restarted.addPicture(made.id, { bytes: later, name: "later.jpg" }));
    expect(Object.keys(value(await restarted.undo(made.id)).site.assets)).toHaveLength(2);
  });

  it("makes one from a version with no pictures, and from a project whose site is damaged", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    const version = value(await store.createVersion(id, { name: "Empty" }));
    await writeFile(path.join(projectPath(id), "site.json"), "{ damaged");
    const made = value(await makeStore(dataDir).createProjectFromVersion(id, version.id));
    expect(made.site).toEqual(minimalSite);
    expect(await listFiles(projectPath(made.id))).not.toContain("assets/");
  });

  it("refuses plainly, making nothing, when a picture's file in the version is missing or damaged", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    const added = value(await store.addPicture(id, { bytes: makeGif(3, 3), name: "a.gif" }));
    const version = value(await store.createVersion(id, { name: "With it" }));
    const file = path.join(assetsPath(id), assetFileName(added.asset));

    for (const damage of [() => rm(file), () => writeFile(file, "not the picture")]) {
      await damage();
      const error = errorOf(await makeStore(dataDir).createProjectFromVersion(id, version.id));
      expect(error).toMatchObject({
        code: "damaged-picture",
        message: messages.versionPictureLost,
      });
      expect(plainProblems(error.message)).toEqual([]);
      expect(value(await makeStore(dataDir).listProjects()).map((summary) => summary.id)).toEqual([
        id,
      ]);
    }
  });

  it("makes nothing when the copied pictures can't be flushed before the new site appears", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    value(await store.addPicture(id, { bytes: makeGif(), name: "a.gif" }));
    const version = value(await store.createVersion(id, { name: "With it" }));
    const fs: StoreFs = {
      ...nodeStoreFs,
      syncDir: (at) =>
        at.includes(`${path.sep}tmp${path.sep}`) && path.basename(at) === "assets"
          ? Promise.reject(ioError("EIO"))
          : nodeStoreFs.syncDir(at),
    };
    const error = errorOf(
      await makeStore(dataDir, { fs }).createProjectFromVersion(id, version.id),
    );
    expect(error).toMatchObject({ code: "storage-failed", message: messages.createFailed });
    expect(value(await makeStore(dataDir).listProjects()).map((summary) => summary.id)).toEqual([
      id,
    ]);
  });

  it("removes the working folder, with the pictures copied so far, when making the new site fails", async () => {
    const store = makeStore(dataDir);
    const id = await newProject(store);
    value(await store.addPicture(id, { bytes: makeGif(), name: "a.gif" }));
    value(await store.addPicture(id, { bytes: makePng(2, 2), name: "b.png" }));
    const version = value(await store.createVersion(id, { name: "With them" }));
    let copies = 0;
    const fs: StoreFs = {
      ...nodeStoreFs,
      async writeNew(at, data) {
        if (
          at.includes(`${path.sep}tmp${path.sep}`) &&
          at.includes(`${path.sep}assets${path.sep}`)
        ) {
          copies += 1;
          if (copies === 2) throw ioError("ENOSPC");
        }
        return nodeStoreFs.writeNew(at, data);
      },
    };
    const error = errorOf(
      await makeStore(dataDir, { fs }).createProjectFromVersion(id, version.id),
    );
    expect(error).toMatchObject({ code: "storage-failed", message: messages.createFailed });
    expect(copies).toBe(2);
    expect(await readdir(path.join(dataDir, "tmp"))).toEqual([]);
    expect(value(await makeStore(dataDir).listProjects()).map((summary) => summary.id)).toEqual([
      id,
    ]);
  });

  it("refuses a version or a project it doesn't have", async () => {
    const id = await newProject();
    const store = makeStore(dataDir);
    expect(errorOf(await store.createProjectFromVersion(id, "ver_missing")).code).toBe(
      "unknown-version",
    );
    expect(errorOf(await store.createProjectFromVersion(id, "../../x")).code).toBe(
      "unknown-version",
    );
    expect(errorOf(await store.createProjectFromVersion("proj_0000000000", "ver_a")).code).toBe(
      "unknown-project",
    );
  });
});

// ---------------------------------------------------------------------------

describe("limits and words", () => {
  it("has picture limits within the site model's", () => {
    expect(storeLimits.pictureBytes).toBe(10 * 1024 * 1024);
    expect(storeLimits.pictureBytes).toBeLessThanOrEqual(siteLimits.assetBytes);
    expect(storeLimits.pictureSide).toBeLessThanOrEqual(siteLimits.assetDimension);
    expect(storeLimits.picturePixels).toBeLessThanOrEqual(storeLimits.pictureSide ** 2);
  });

  it("writes every picture message for the person", () => {
    for (const message of [
      messages.notAPicture,
      messages.pictureDrawing,
      messages.pictureOtherFormat,
      messages.pictureJpegKind,
      messages.pictureDamaged,
      messages.unknownPicture,
      messages.pictureLost,
      messages.pictureFrameTooLarge,
      messages.versionPictureLost,
      pictureTooBig(storeLimits.pictureBytes),
      pictureTooBig(1536 * 1024),
      pictureTooManyPixels(storeLimits.pictureSide, storeLimits.picturePixels),
    ]) {
      expect(plainProblems(message), message).toEqual([]);
      expect(message).not.toMatch(/\bimages?\b/iu);
    }
    expect(pictureTooBig(1536 * 1024)).toContain("up to 1.5 MB");
    expect(pictureTooManyPixels(20_000, 50_000_000)).toContain(
      "20,000 pixels wide or tall, and 50 million",
    );
  });
});
