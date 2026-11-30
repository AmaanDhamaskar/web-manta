// The few file-system steps the file store is made of, behind one small
// interface, so that a test can stop a write half-way at any step (a line
// appended but the site not written; a temporary file written but not renamed;
// half a line appended) and then open the project as a restarted server would.
//
// The store is given an implementation when it is made; the app passes
// `nodeStoreFs`. There is no switch in it that a request could reach.

import { constants } from "node:fs";
import { open, mkdir, readdir, rename, rm, stat, type FileHandle } from "node:fs/promises";

/** What `stat` tells the store about a file or folder. */
export interface FileStat {
  size: number;
  mtimeMs: number;
  ino: number;
  isFile: boolean;
  isDirectory: boolean;
}

/** A file read with a limit: its bytes, or why there are none. */
export type LimitedRead =
  { kind: "ok"; data: Buffer } | { kind: "missing" } | { kind: "too-large"; size: number };

export interface StoreFs {
  /** What is at `path`, or undefined when nothing is. */
  stat(path: string): Promise<FileStat | undefined>;
  /**
   * The bytes of a file, read only when its size (taken from the open file,
   * before anything is read) is at most `limit`; at most that many bytes are
   * read even if the file grows meanwhile.
   */
  readLimited(path: string, limit: number): Promise<LimitedRead>;
  /** The names in a folder; an empty list when there is no such folder. */
  readDir(path: string): Promise<string[]>;
  /** Makes a folder (and its parents when `recursive`). Without `recursive` it fails if the folder exists. */
  makeDir(path: string, recursive: boolean): Promise<void>;
  /** Appends bytes to a file (creating it), then flushes it to the disk before resolving. */
  append(path: string, data: Uint8Array): Promise<void>;
  /** Writes a new file that must not exist yet, then flushes it to the disk before resolving. */
  writeNew(path: string, data: Uint8Array): Promise<void>;
  /** Renames a file or folder, replacing a file at `to`. */
  rename(from: string, to: string): Promise<void>;
  /** Cuts a file to `size` bytes and flushes it. */
  truncate(path: string, size: number): Promise<void>;
  /** Flushes a folder's entries (a rename or a new file in it) to the disk. Best effort where unsupported. */
  syncDir(path: string): Promise<void>;
  /** Removes a file, if it is there. */
  removeFile(path: string): Promise<void>;
}

const isMissing = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error.code === "ENOENT" || error.code === "ENOTDIR");

async function withFile<T>(
  path: string,
  flags: number | string,
  action: (file: FileHandle) => Promise<T>,
): Promise<T> {
  const file = await open(path, flags, 0o644);
  try {
    return await action(file);
  } finally {
    await file.close();
  }
}

async function writeAll(file: FileHandle, data: Uint8Array): Promise<void> {
  let written = 0;
  while (written < data.byteLength) {
    const { bytesWritten } = await file.write(data, written, data.byteLength - written);
    written += bytesWritten;
  }
}

/** The store's steps on Node's own file system. */
export const nodeStoreFs: StoreFs = {
  async stat(path) {
    try {
      const found = await stat(path);
      return {
        size: found.size,
        mtimeMs: found.mtimeMs,
        ino: found.ino,
        isFile: found.isFile(),
        isDirectory: found.isDirectory(),
      };
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  },

  async readLimited(path, limit) {
    let file: FileHandle;
    try {
      file = await open(path, constants.O_RDONLY);
    } catch (error) {
      if (isMissing(error)) return { kind: "missing" };
      throw error;
    }
    try {
      const { size } = await file.stat();
      if (size > limit) return { kind: "too-large", size };
      const data = Buffer.alloc(size);
      let read = 0;
      while (read < size) {
        const { bytesRead } = await file.read(data, read, size - read, read);
        if (bytesRead === 0) break;
        read += bytesRead;
      }
      return { kind: "ok", data: read === size ? data : data.subarray(0, read) };
    } finally {
      await file.close();
    }
  },

  async readDir(path) {
    try {
      return await readdir(path);
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
  },

  async makeDir(path, recursive) {
    await mkdir(path, { recursive });
  },

  async append(path, data) {
    await withFile(path, "a", async (file) => {
      await writeAll(file, data);
      await file.sync();
    });
  },

  async writeNew(path, data) {
    await withFile(path, "wx", async (file) => {
      await writeAll(file, data);
      await file.sync();
    });
  },

  async rename(from, to) {
    await rename(from, to);
  },

  async truncate(path, size) {
    await withFile(path, "r+", async (file) => {
      await file.truncate(size);
      await file.sync();
    });
  },

  async syncDir(path) {
    try {
      await withFile(path, constants.O_RDONLY, (folder) => folder.sync());
    } catch {
      // Some systems cannot open or flush a folder (Windows); the rename itself
      // has happened, and only its survival of a power cut is less certain there.
    }
  },

  async removeFile(path) {
    await rm(path, { force: true });
  },
};
