// The few file-system steps the file store is made of, behind one small
// interface, so that a test can stop a write half-way at any step (a line
// appended but the site not written; a temporary file written but not renamed;
// half a line appended) and then open the project as a restarted server would.
//
// The store is given an implementation when it is made; the app passes
// `nodeStoreFs`. There is no switch in it that a request could reach.
//
// Every file the store reads or appends to is opened without waiting and then
// checked to be a regular file: a pipe (FIFO), a socket, a device or a folder
// in a file's place is refused at once, never waited on.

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
  | { kind: "ok"; data: Buffer }
  | { kind: "missing" }
  | { kind: "too-large"; size: number }
  /** Something is there, but not a regular file (a folder, a pipe, a socket, a device). */
  | { kind: "not-a-file" };

export interface StoreFs {
  /** What is at `path`, or undefined when nothing is. */
  stat(path: string): Promise<FileStat | undefined>;
  /**
   * The bytes of a file, read only when its size (taken from the open file,
   * before anything is read) is at most `limit`; at most that many bytes are
   * read even if the file grows meanwhile. Opening never waits: anything that
   * is not a regular file is `not-a-file`.
   */
  readLimited(path: string, limit: number): Promise<LimitedRead>;
  /** The names in a folder; an empty list when there is no such folder. */
  readDir(path: string): Promise<string[]>;
  /** Makes a folder (and its parents when `recursive`). Without `recursive` it fails if the folder exists. */
  makeDir(path: string, recursive: boolean): Promise<void>;
  /**
   * Appends bytes to a file (creating it), then flushes it to the disk before
   * resolving. Opening never waits, and anything there that is not a regular
   * file is refused.
   */
  append(path: string, data: Uint8Array): Promise<void>;
  /** Writes a new file that must not exist yet, then flushes it to the disk before resolving. */
  writeNew(path: string, data: Uint8Array): Promise<void>;
  /** Renames a file or folder, replacing a file at `to`. */
  rename(from: string, to: string): Promise<void>;
  /** Cuts a regular file to `size` bytes and flushes it. */
  truncate(path: string, size: number): Promise<void>;
  /**
   * Flushes a folder's entries (a rename or a new file in it) to the disk.
   * It may resolve where flushing a folder is unsupported (`nodeStoreFs` does,
   * on Windows). After a rename that has happened, the store treats a
   * rejection as a less certain survival of a power cut, never as a failed
   * change, creation or delete. Where the flush comes before the step that
   * depends on it, a rejection fails that step: a new project's working folder
   * before it is renamed into place (the creation fails), the project's folder
   * between moving a damaged history aside and writing a site that follows
   * nothing (the opening fails), and a picture's folder (and the project's,
   * after making it) before the line that refers to the picture is logged (the
   * picture isn't added). See docs/architecture.md, "State and persistence".
   */
  syncDir(path: string): Promise<void>;
  /** Removes a file, if it is there. */
  removeFile(path: string): Promise<void>;
  /** Removes a folder and everything in it, if it is there. Used only on the store's own working folders. */
  removeTree(path: string): Promise<void>;
}

const isMissing = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error.code === "ENOENT" || error.code === "ENOTDIR");

const codeOf = (error: unknown): unknown =>
  typeof error === "object" && error !== null && "code" in error ? error.code : undefined;

/**
 * Opening a pipe for reading waits for a writer, and opening one for writing
 * fails at once without a reader (ENXIO) under this flag; a regular file is
 * unaffected. Systems without it (Windows) have no pipes in the file system.
 */
const noWait: number = constants.O_NONBLOCK ?? 0;

/** Only a folder opens with this flag; zero where the system has none (the open is best effort there). */
const onlyFolder: number = constants.O_DIRECTORY ?? 0;

const notRegular = (): Error =>
  Object.assign(new Error("not a regular file"), { code: "ENOTREGULAR" });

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

/** Like `withFile`, opened without waiting, and refused unless it is a regular file. */
async function withRegularFile<T>(
  path: string,
  flags: number,
  action: (file: FileHandle) => Promise<T>,
): Promise<T> {
  return withFile(path, flags | noWait, async (file) => {
    if (!(await file.stat()).isFile()) throw notRegular();
    return action(file);
  });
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
      file = await open(path, constants.O_RDONLY | noWait);
    } catch (error) {
      if (isMissing(error)) return { kind: "missing" };
      // A socket can't be opened at all.
      if (codeOf(error) === "ENXIO") return { kind: "not-a-file" };
      throw error;
    }
    try {
      const found = await file.stat();
      if (!found.isFile()) return { kind: "not-a-file" };
      const { size } = found;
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
    const flags = constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT;
    await withRegularFile(path, flags, async (file) => {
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
    await withRegularFile(path, constants.O_RDWR, async (file) => {
      await file.truncate(size);
      await file.sync();
    });
  },

  async syncDir(path) {
    try {
      await withFile(path, constants.O_RDONLY | onlyFolder | noWait, (folder) => folder.sync());
    } catch {
      // Some systems cannot open or flush a folder (Windows); the rename itself
      // has happened, and only its survival of a power cut is less certain there.
    }
  },

  async removeFile(path) {
    await rm(path, { force: true });
  },

  async removeTree(path) {
    await rm(path, { recursive: true, force: true });
  },
};
