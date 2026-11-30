// @vitest-environment node
//
// The file-system seam on Node's own file system: anything that is not a
// regular file where the store expects one is refused at once, never waited on.
import { closeSync, constants, openSync, readSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { nodeStoreFs } from "./fs-seam";
import {
  listFiles,
  makeFifo,
  makeSocket,
  makeTempDir,
  removeDir,
  unblockFifos,
  withinTime,
} from "./test-support";

let dir: string;

beforeEach(async () => {
  dir = await makeTempDir();
});

afterEach(async () => {
  await unblockFifos();
  await removeDir(dir);
});

describe("reading", () => {
  it("reads a regular file, and says when there is none or it is over its limit", async () => {
    const file = path.join(dir, "a.json");
    expect(await nodeStoreFs.readLimited(file, 10)).toEqual({ kind: "missing" });
    await writeFile(file, "hello");
    const read = await nodeStoreFs.readLimited(file, 10);
    expect(read.kind === "ok" && read.data.toString("utf8")).toBe("hello");
    expect(await nodeStoreFs.readLimited(file, 4)).toEqual({ kind: "too-large", size: 5 });
  });

  it("refuses a pipe at once, without waiting for something to write to it", async () => {
    const fifo = await makeFifo(path.join(dir, "pipe.json"));
    expect(await withinTime(nodeStoreFs.readLimited(fifo, 1000))).toEqual({ kind: "not-a-file" });
  });

  it("refuses a socket and a folder", async () => {
    const socket = await makeSocket(path.join(dir, "socket.json"));
    try {
      expect(await withinTime(nodeStoreFs.readLimited(socket.path, 1000))).toEqual({
        kind: "not-a-file",
      });
    } finally {
      await socket.close();
    }
    await mkdir(path.join(dir, "folder.json"));
    expect(
      await withinTime(nodeStoreFs.readLimited(path.join(dir, "folder.json"), 1 << 20)),
    ).toEqual({ kind: "not-a-file" });
  });
});

describe("writing", () => {
  it("appends to a regular file, creating it", async () => {
    const file = path.join(dir, "log.jsonl");
    await nodeStoreFs.append(file, Buffer.from("a\n"));
    await nodeStoreFs.append(file, Buffer.from("b\n"));
    expect(await readFile(file, "utf8")).toBe("a\nb\n");
  });

  it("refuses to append to a pipe or a folder, at once", async () => {
    const fifo = await makeFifo(path.join(dir, "side.jsonl"));
    await expect(withinTime(nodeStoreFs.append(fifo, Buffer.from("x\n")))).rejects.toThrow();
    await mkdir(path.join(dir, "folder.jsonl"));
    await expect(
      withinTime(nodeStoreFs.append(path.join(dir, "folder.jsonl"), Buffer.from("x\n"))),
    ).rejects.toThrow();
  });

  it("writes nothing into a pipe that something is reading", async () => {
    const fifo = await makeFifo(path.join(dir, "side.jsonl"));
    const reader = openSync(fifo, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      await expect(withinTime(nodeStoreFs.append(fifo, Buffer.from("x\n")))).rejects.toThrow();
      const buffer = Buffer.alloc(16);
      let got = 0;
      try {
        got = readSync(reader, buffer, 0, buffer.length, null);
      } catch {
        // Nothing to read (EAGAIN): nothing was written.
      }
      expect(got).toBe(0);
    } finally {
      closeSync(reader);
    }
  });

  it("refuses to cut a pipe, at once", async () => {
    const fifo = await makeFifo(path.join(dir, "history.jsonl"));
    await expect(withinTime(nodeStoreFs.truncate(fifo, 0))).rejects.toThrow();
  });

  it("flushes a folder, and never waits on a pipe given in its place", async () => {
    await expect(nodeStoreFs.syncDir(dir)).resolves.toBeUndefined();
    const fifo = await makeFifo(path.join(dir, "notafolder"));
    await expect(withinTime(nodeStoreFs.syncDir(fifo))).resolves.toBeUndefined();
  });

  it("removes a folder and everything in it", async () => {
    const tree = path.join(dir, "work");
    await mkdir(path.join(tree, "versions"), { recursive: true });
    await writeFile(path.join(tree, "site.json"), "{}");
    await nodeStoreFs.removeTree(tree);
    await nodeStoreFs.removeTree(tree);
    expect(await listFiles(dir)).toEqual([]);
  });
});
