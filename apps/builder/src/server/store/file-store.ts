// The project store on files (docs/architecture.md, "State and persistence";
// docs/site-model.md, "What M1-T04 stores, and in what order").
//
//   <dataDir>/projects/<projectId>/
//     project.json              what describes the project (name, created, settings)
//     site.json                 the site, with the id of the last transaction it includes
//     history.jsonl             every transaction, one per line, only ever appended to
//     versions/<versionId>.json each saved version, as `createVersion` returned it
//     history.set-aside.jsonl   lines that were never confirmed, moved out of the log on opening
//     history.damaged-<time>-<random>.jsonl  a whole log set aside because it was damaged
//     history.set-aside.untold  there while the person hasn't been told a change was set aside
//     history.reset.untold      there while the person hasn't been told the history was reset
//     assets/<hash>.<ext>       each picture's file, once per hash, as uploaded; never deleted
//     assets/.<hash>.<ext>.<random>.aside   something not a file found in a picture's place, moved aside and kept
//   <dataDir>/trash/<projectId>.<time>.<random>/   deleted projects, kept
//   <dataDir>/tmp/<projectId>.<random>/   a project being made, before it appears;
//                                         one left by a create that stopped is cleared by the next
//
// A change: the history makes the transaction; its line is appended to the log
// (flushed), then the site is written atomically (a temporary file, flushed,
// renamed); only then is the caller answered. On opening, a site behind the log
// is brought forward with `replayTransaction`; a last line that is torn or that
// cannot be replayed was never confirmed, and is moved to the side file.
//
// A picture: its type and size are read from its bytes, its file is written
// atomically under `assets/` and that folder flushed (required: the log line
// that refers to the file comes next), then its `addAsset` transaction is
// committed as above. A stop in between leaves at most a file nothing uses.
//
// One lock per project, in memory, shared by every store on the same data
// folder in this process (a module Next.js loads twice included); the projects
// read are kept in memory too, and dropped when the log or the site on disk
// changes behind the store's back, when a write fails, when the project is
// deleted, or when more than `maxCachedProjects` are open. Every store on one
// folder in one process must be made with the same registry, migrations and
// limits (the app makes one); a test that wants others passes its own `memory`.
//
// What happened on opening (a change set aside, a history reset) is told from
// the files: a small marker is written before the recovery step that makes it,
// and removed once the notice has gone out in an answer. A load that fails
// after the recovery, or a restart between a listing that recovered a project
// and its opening, leaves the marker, so the person is told on the next
// opening. A removal that fails only tells them again, at each opening from
// disk until one succeeds.

import { createHash } from "node:crypto";
import path from "node:path";

import {
  applyTransaction,
  assetFileName,
  createVersion,
  historyCursor,
  isProjectId,
  newId,
  parseSite,
  parseTransaction,
  parseVersion,
  parseWith,
  projectRecordSchema,
  redo,
  replayTransaction,
  restoreVersion,
  siteRecordSchema,
  storeFormat,
  undo,
  versionIdSchema,
  limits as siteLimits,
  type Asset,
  type BlockRegistry,
  type ChangeInput,
  type ChangeResult,
  type HistoryCursor,
  type NewPicture,
  type NewProject,
  type NewVersion,
  type PictureAdded,
  type PictureFile,
  type ProjectId,
  type ProjectRecord,
  type ProjectStore,
  type ProjectSummary,
  type ProjectView,
  type RandomSource,
  type RestoreInput,
  type Result,
  type Site,
  type SiteMigrations,
  type StoreError,
  type StoreNotice,
  type Transaction,
  type TransactionError,
  type TransactionId,
  type Version,
  type VersionId,
  type VersionList,
  type VersionSummary,
} from "@builder/site-model";

import { readPictureHeader } from "../images/read-header";
import type { HeaderRead } from "../images/types";
import { nodeStoreFs, type StoreFs } from "./fs-seam";
import {
  detailOf,
  messages,
  notices,
  pictureTooBig,
  pictureTooManyPixels,
  refused,
  storeError,
  versionsUnreadable,
} from "./messages";
import { migrateSite, siteMigrations } from "./migrations";

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

const KiB = 1024;
const MiB = 1024 * KiB;

/** The largest file of each kind the store reads, in bytes; checked before anything is read. */
export interface StoreLimits {
  /** `project.json`: a name of 80 characters, a time and empty settings need a few hundred bytes. */
  projectRecord: number;
  /**
   * `site.json`, and the largest site a change may leave. A site at the model's
   * own limits (30 pages of 40 sections, 500 pictures, 500 details to check)
   * stays under it with sections averaging over 6 KiB each; the bakery fixture
   * is about 8 KiB in all.
   */
  site: number;
  /** One version: a whole site, with its name and time. */
  version: number;
  /**
   * One line of the log. The largest transaction is bringing back a version of
   * the largest site: operations that build the version's sections and an
   * inverse that builds today's, so about two sites.
   */
  historyLine: number;
  /**
   * The whole log, read in full when a project is opened. A change that would
   * take it past this is refused (`history-full`); nothing is ever cut from it.
   */
  history: number;
  /** From this size on, the person is told the history is nearly full. */
  historyNotice: number;
  /**
   * One picture, in bytes, checked before anything is read from it. Below the
   * site model's own limit for a picture (20 MiB): a page of pictures this size
   * is already slow to load, and v0 doesn't make smaller copies. A route that
   * takes a picture's bytes as its body uses this as its body limit.
   */
  pictureBytes: number;
  /** One picture's width or height, in pixels, as read from its header: the site model's own limit. */
  pictureSide: number;
  /**
   * One picture's width times its height. A browser holds four bytes a pixel
   * to show a picture, so 50 million pixels take about 200 MB; a 48-megapixel
   * phone photo fits.
   */
  picturePixels: number;
}

export const storeLimits: StoreLimits = {
  projectRecord: 64 * KiB,
  site: 8 * MiB,
  version: 8 * MiB + 64 * KiB,
  historyLine: 17 * MiB,
  history: 64 * MiB,
  historyNotice: 48 * MiB,
  pictureBytes: 10 * MiB,
  pictureSide: siteLimits.assetDimension,
  picturePixels: 50_000_000,
};

/** How many projects stay in memory at once; the least recently used is dropped first. */
export const maxCachedProjects = 8;

// ---------------------------------------------------------------------------
// Memory: locks and the projects read, per data folder
// ---------------------------------------------------------------------------

/**
 * What is known of `project.json` on disk:
 * - `ok`: read and good, or written by this store since;
 * - `wrong`: read and found missing, not JSON, the wrong shape or naming
 *   another project; the rebuilt record may be written over it;
 * - `unread`: it couldn't be read just now, is over its limit, or is not a
 *   file; it may be good, or from a newer builder, so nothing is written over
 *   it, and it is read again the next time the project is used.
 */
type RecordOnDisk = "ok" | "wrong" | "unread";

interface LoadedProject {
  readonly id: ProjectId;
  readonly dir: string;
  record: ProjectRecord;
  recordOnDisk: RecordOnDisk;
  site: Site;
  log: Transaction[];
  ids: Set<string>;
  historySize: number;
  /** The log's and the site's size, time and inode when last read or written: a change means another writer. */
  signature: string;
  /** The markers of what happened on opening that the person hasn't been told yet. */
  untold: Set<UntoldMarker>;
}

/** The store's in-memory state: a queue per project, the projects read, the versions listed, and the projects being made. */
export interface StoreMemory {
  readonly queues: Map<string, Promise<void>>;
  readonly projects: Map<string, LoadedProject>;
  readonly versions: Map<string, Map<string, VersionSummary | null>>;
  /** The working folders (names in `tmp/`) of projects being made right now, which clearing must leave alone. */
  readonly creating: Set<string>;
}

export function createStoreMemory(): StoreMemory {
  return { queues: new Map(), projects: new Map(), versions: new Map(), creating: new Set() };
}

/** The marker files, in the order their notices are told. */
const untoldMarkers = {
  "history.set-aside.untold": notices.changeSetAside,
  "history.reset.untold": notices.historyReset,
} as const satisfies Record<string, StoreNotice>;

type UntoldMarker = keyof typeof untoldMarkers;

const isUntoldMarker = (name: string): name is UntoldMarker => Object.hasOwn(untoldMarkers, name);

const memoryKey = Symbol.for("@builder/app/project-store-memory");

/**
 * The memory every store on `dataDir` shares in this process. It hangs off
 * `globalThis`, so a second copy of this module (Next.js in development can load
 * one per bundle) finds the same locks and the same projects rather than a
 * stale copy of its own.
 *
 * A development server that has been running since an earlier version of this
 * file may hold memory made by it, without a part added since: each missing
 * part is made here, and the parts it has (the locks above all) are kept.
 */
function processMemory(dataDir: string): StoreMemory {
  const holder = globalThis as unknown as Record<symbol, Map<string, StoreMemory> | undefined>;
  const all = (holder[memoryKey] ??= new Map<string, StoreMemory>());
  const found: Partial<StoreMemory> | undefined = all.get(dataDir);
  const fresh = createStoreMemory();
  const memory: StoreMemory = {
    queues: found?.queues instanceof Map ? found.queues : fresh.queues,
    projects: found?.projects instanceof Map ? found.projects : fresh.projects,
    versions: found?.versions instanceof Map ? found.versions : fresh.versions,
    creating: found?.creating instanceof Set ? found.creating : fresh.creating,
  };
  if (found === undefined) {
    all.set(dataDir, memory);
  } else {
    // The same object, completed, so that any copy of this module still holding it sees the parts.
    Object.assign(found, memory);
  }
  return found === undefined ? memory : (found as StoreMemory);
}

/** Runs `task` after every task already queued for `key`, so two never interleave. */
function locked<T>(memory: StoreMemory, key: string, task: () => Promise<T>): Promise<T> {
  const previous = memory.queues.get(key) ?? Promise.resolve();
  const run = previous.then(task);
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  memory.queues.set(key, settled);
  void settled.then(() => {
    if (memory.queues.get(key) === settled) memory.queues.delete(key);
  });
  return run;
}

// ---------------------------------------------------------------------------
// Expected failures, carried to the edge of each method
// ---------------------------------------------------------------------------

class StoreFailure extends Error {
  constructor(readonly error: StoreError) {
    super(error.code);
  }
}

const failure = (code: StoreError["code"], message: string, detail?: string): StoreFailure =>
  new StoreFailure(storeError(code, message, detail));

/** Runs a method body; whatever it throws becomes a plain error, never a rejection. */
async function guarded<T>(body: () => Promise<T>): Promise<Result<T, StoreError>> {
  try {
    return { ok: true, value: await body() };
  } catch (error) {
    if (error instanceof StoreFailure) return { ok: false, error: error.error };
    return { ok: false, error: storeError("fault", messages.fault, detailOf("store", error)) };
  }
}

/** A step that reads or writes storage: a failure says so, with the system's words kept for the log. */
async function io<T>(step: string, message: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof StoreFailure) throw error;
    throw failure("storage-failed", message, detailOf(step, error));
  }
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A record written by a later builder says so in its `format`. */
const isNewerFormat = (value: unknown): boolean =>
  isRecord(value) && typeof value.format === "number" && value.format > storeFormat;

const utf8 = new TextDecoder("utf-8", { fatal: true });

function parseJson(data: Uint8Array): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(utf8.decode(data)) as unknown };
  } catch {
    return { ok: false };
  }
}

const encode = (text: string): Buffer => Buffer.from(text, "utf8");

/** The words of a storage failure while opening a site that already speak of that one site, kept in the list. */
const wordedForThisSite: ReadonlySet<string> = new Set([
  messages.openWriteFailed,
  messages.damagedProject,
]);

const versionFilePattern = /^(ver_[a-z0-9]{1,32})\.json$/u;
const tempFilePattern = /^\..+\.tmp$/u;
/** A project's working folder in `tmp/`: its id and a random part. */
const workFolderPattern = /^proj_[a-z0-9]{10}\.[a-z0-9]{1,32}$/u;

function cursorOf(log: readonly Transaction[]): HistoryCursor {
  const cursor = historyCursor(log);
  // Every log the store holds was checked to fit together when it was read, and
  // each line added since was made by the history from it.
  return cursor.ok ? cursor.value : {};
}

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

export interface FileStoreOptions {
  /** The folder projects are kept in (`resolveDataDir()` in the app). */
  dataDir: string;
  /** The blocks every site is checked against. The store names no block itself. */
  registry: BlockRegistry;
  /** The clock: the time of each transaction, version and project. */
  now: () => Date;
  /** Where the random part of every new id comes from (`systemRandom` in the app). */
  random: RandomSource;
  /** Migrations by `schemaVersion`; the builder's own table unless given. */
  migrations?: SiteMigrations;
  /** The file-system steps; Node's own unless given. */
  fs?: StoreFs;
  /**
   * Locks and the projects read; the process's own for `dataDir` unless given
   * (a test gives a fresh one to act as a restarted server). The process's own
   * is shared by every store on `dataDir`, so they must all be made with the
   * same `registry`, `migrations` and `limits`: a project read by one is
   * served by the others as it was read. The app makes one store.
   */
  memory?: StoreMemory;
  /** Size limits; `storeLimits` unless given. */
  limits?: Partial<StoreLimits>;
}

export function createFileProjectStore(options: FileStoreOptions): ProjectStore {
  const dataDir = path.resolve(options.dataDir);
  const { registry, random } = options;
  const fs = options.fs ?? nodeStoreFs;
  const migrations = options.migrations ?? siteMigrations;
  const memory = options.memory ?? processMemory(dataDir);
  const limits: StoreLimits = { ...storeLimits, ...options.limits };

  const projectsRoot = path.join(dataDir, "projects");
  const trashRoot = path.join(dataDir, "trash");
  const workRoot = path.join(dataDir, "tmp");

  const now = (): string => options.now().toISOString();
  const randomPart = (): string => newId("site", random).slice("site_".length);

  // --- ids and paths -------------------------------------------------------

  /** The project's id, or `unknown-project` before any path is built from the text. */
  function projectIdOf(text: unknown): ProjectId {
    if (typeof text !== "string" || text.length > 64 || !isProjectId(text)) {
      throw failure("unknown-project", messages.unknownProject);
    }
    return text;
  }

  /** The project's folder, checked to be directly inside the projects folder. */
  function projectDir(id: ProjectId): string {
    const dir = path.resolve(projectsRoot, id);
    if (path.dirname(dir) !== projectsRoot || path.basename(dir) !== id) {
      throw failure("unknown-project", messages.unknownProject);
    }
    return dir;
  }

  function versionIdOf(text: unknown): VersionId {
    if (typeof text !== "string" || text.length > 64) {
      throw failure("unknown-version", messages.unknownVersion);
    }
    const parsed = versionIdSchema.safeParse(text);
    if (!parsed.success) throw failure("unknown-version", messages.unknownVersion);
    return parsed.data;
  }

  function versionPath(dir: string, id: VersionId): string {
    const versionsDir = path.join(dir, "versions");
    const file = path.resolve(versionsDir, `${id}.json`);
    if (path.dirname(file) !== versionsDir)
      throw failure("unknown-version", messages.unknownVersion);
    return file;
  }

  async function requireProjectDir(id: ProjectId): Promise<string> {
    const dir = projectDir(id);
    const found = await io("stat project", messages.readFailed, () => fs.stat(dir));
    if (found === undefined || !found.isDirectory) {
      throw failure("unknown-project", messages.unknownProject);
    }
    return dir;
  }

  // --- reading and writing -------------------------------------------------

  type ReadJson =
    | { kind: "ok"; value: unknown }
    | { kind: "missing" }
    | { kind: "too-large" }
    | { kind: "not-a-file" }
    | { kind: "not-json" };

  async function readJson(file: string, limit: number): Promise<ReadJson> {
    const read = await io("read", messages.readFailed, () => fs.readLimited(file, limit));
    if (read.kind !== "ok") return read;
    const parsed = parseJson(read.data);
    return parsed.ok ? { kind: "ok", value: parsed.value } : { kind: "not-json" };
  }

  /**
   * Something that is not a file where a file the project can't do without
   * should be: it can't be read, now or later. That is this site's own files
   * damaged, not the place that keeps every site refusing changes, so the
   * person is told so, and that a new site from a version can be made now.
   */
  const notAFile = (step: string): StoreFailure =>
    failure("storage-failed", messages.damagedProject, `${step}: not a regular file`);

  /**
   * Flushes a folder's entries after a rename or a new entry in it that has
   * already happened: the change stands either way, and a folder that can't be
   * flushed only makes its survival of a power cut less certain.
   */
  async function flushDir(dir: string): Promise<void> {
    await fs.syncDir(dir).catch(() => undefined);
  }

  /**
   * Makes one of the data folder's own folders (`projects/`, `trash/`, `tmp/`)
   * the first time it is needed, and flushes the data folder so that the new
   * entry survives a power cut with what is then put in it.
   */
  async function ensureRoot(root: string): Promise<void> {
    const found = await fs.stat(root);
    if (found?.isDirectory === true) return;
    await fs.makeDir(root, true);
    await flushDir(dataDir);
  }

  /** Writes a file whole or not at all: a temporary file beside it, flushed, then renamed over it. */
  async function writeAtomic(dir: string, name: string, data: Uint8Array): Promise<void> {
    const temp = path.join(dir, `.${name}.${randomPart()}.tmp`);
    try {
      await fs.writeNew(temp, data);
      await fs.rename(temp, path.join(dir, name));
    } catch (error) {
      await fs.removeFile(temp).catch(() => undefined);
      throw error;
    }
    // The rename has happened, so the file is written and the change stands; a
    // folder that can't be flushed only makes its survival of a power cut less
    // certain, and must not be reported as a failed write.
    await flushDir(dir);
  }

  /** The log's and the site's size, time and inode: what changes when anything but this store writes either. */
  async function signatureOf(dir: string): Promise<string> {
    const parts: string[] = [];
    for (const name of ["history.jsonl", "site.json"]) {
      const found = await fs.stat(path.join(dir, name));
      parts.push(found === undefined ? "none" : `${found.size}:${found.mtimeMs}:${found.ino}`);
    }
    return parts.join("/");
  }

  const siteRecordText = (after: TransactionId | null, site: Site): Buffer =>
    encode(JSON.stringify({ format: storeFormat, after, site }));

  const projectRecordText = (record: ProjectRecord): Buffer => encode(JSON.stringify(record));

  // --- opening a project ---------------------------------------------------

  type RecordRead = { kind: "ok"; record: ProjectRecord } | { kind: "wrong" } | { kind: "unread" };

  /**
   * The project's description, as far as it can be told (see `RecordOnDisk`).
   * It holds only a copy of the site's name, the time it was made and empty
   * settings, so one that can't be used is rebuilt rather than costing the
   * person an intact site; but only one that was read and found wrong is ever
   * written over. One written by a newer builder is refused.
   */
  async function readProjectRecord(dir: string, id: ProjectId): Promise<RecordRead> {
    let read: Awaited<ReturnType<StoreFs["readLimited"]>>;
    try {
      read = await fs.readLimited(path.join(dir, "project.json"), limits.projectRecord);
    } catch {
      return { kind: "unread" };
    }
    if (read.kind === "missing") return { kind: "wrong" };
    if (read.kind !== "ok") return { kind: "unread" };
    const parsed = parseJson(read.data);
    if (!parsed.ok) return { kind: "wrong" };
    if (isNewerFormat(parsed.value)) throw failure("newer-format", messages.newerProject);
    const record = parseWith(projectRecordSchema, parsed.value, "site", "open");
    if (!record.ok || record.value.id !== id) return { kind: "wrong" };
    return { kind: "ok", record: record.value };
  }

  async function readSiteRecord(dir: string): Promise<{ after: TransactionId | null; site: Site }> {
    const read = await readJson(path.join(dir, "site.json"), limits.site);
    if (read.kind === "too-large") throw failure("too-large", messages.projectTooLarge);
    if (read.kind === "not-a-file") throw notAFile("read site");
    if (read.kind !== "ok") throw failure("damaged-project", messages.damagedProject);
    if (isNewerFormat(read.value)) throw failure("newer-format", messages.newerProject);
    const record = parseWith(siteRecordSchema, read.value, "site", "open");
    if (!record.ok) throw failure("damaged-project", messages.damagedProject);
    const migrated = migrateSite(record.value.site, migrations);
    if (migrated.kind === "newer") throw failure("newer-format", messages.newerProject);
    if (migrated.kind === "unreadable") throw failure("damaged-project", messages.damagedProject);
    const site = parseSite(migrated.site);
    if (!site.ok) throw failure("damaged-project", messages.damagedProject);
    return { after: record.value.after, site: site.value };
  }

  /**
   * Removes the temporary files left by a write that stopped before its rename
   * (of a site, a description, a version or a picture); gives the names in the
   * project's folder. A picture's file renamed into place but not yet referred
   * to by the log is left: it is whole, and harmless.
   */
  async function removeStrayTemps(dir: string): Promise<string[]> {
    let projectNames: string[] = [];
    for (const folder of [dir, path.join(dir, "versions"), path.join(dir, "assets")]) {
      const names = await io("list", messages.readFailed, () => fs.readDir(folder));
      if (folder === dir) projectNames = names;
      for (const name of names) {
        if (tempFilePattern.test(name)) {
          await io("remove", messages.openWriteFailed, () =>
            fs.removeFile(path.join(folder, name)),
          );
        }
      }
    }
    return projectNames;
  }

  /**
   * Leaves a marker that the person is to be told what `marker` stands for.
   * Written before the step that makes it, so that no failure afterwards (the
   * rest of the opening, a restart) can lose the telling.
   */
  async function markUntold(project: LoadedProject, marker: UntoldMarker): Promise<void> {
    if (!project.untold.has(marker)) {
      await fs.append(path.join(project.dir, marker), new Uint8Array(0));
      await flushDir(project.dir);
    }
    project.untold.add(marker);
  }

  interface LogLine {
    start: number;
    /** End of the line's text, before its newline. */
    end: number;
    transaction: Transaction | undefined;
  }

  /** The log's lines; one with no newline after it (half written), or that does not read as a transaction, has none. */
  function readLines(data: Buffer): LogLine[] {
    const lines: LogLine[] = [];
    let start = 0;
    while (start < data.length) {
      const newline = data.indexOf(0x0a, start);
      const end = newline === -1 ? data.length : newline;
      let transaction: Transaction | undefined;
      if (newline !== -1 && end - start <= limits.historyLine) {
        const parsed = parseJson(data.subarray(start, end));
        if (parsed.ok) {
          const read = parseTransaction(parsed.value);
          if (read.ok) transaction = read.value;
        }
      }
      lines.push({ start, end, transaction });
      start = newline === -1 ? data.length : newline + 1;
    }
    return lines;
  }

  /** A description rebuilt from the folder's id, the site's name, and the first change's time (or now). */
  function rebuiltRecord(id: ProjectId, site: Site, firstAt: string | undefined): ProjectRecord {
    const record = parseWith(
      projectRecordSchema,
      { format: storeFormat, id, name: site.name, createdAt: firstAt ?? now(), settings: {} },
      "site",
      "save",
    );
    if (!record.ok) throw failure("fault", messages.fault, "load: rebuilt record refused");
    return record.value;
  }

  /**
   * Writes the project's description when it may be written over (best
   * effort: the project is served from memory either way). The record in
   * memory always carries the site's name, so a view never shows a stale one
   * (the list, which reads the description from disk, can until it is written).
   */
  async function writeRecord(project: LoadedProject, record: ProjectRecord): Promise<void> {
    project.record = record;
    if (project.recordOnDisk === "unread") return;
    await writeAtomic(project.dir, "project.json", projectRecordText(record)).then(
      () => {
        project.recordOnDisk = "ok";
      },
      () => undefined,
    );
  }

  /**
   * Takes in what was read of `project.json`: the record served, and whether
   * it is written back. A rebuilt record keeps the time of the one served so
   * far, which loading took from the log's first readable line (kept even when
   * the history was then reset), so that a description read again later and
   * found wrong is rebuilt with the same time.
   */
  async function settleRecord(project: LoadedProject, read: RecordRead): Promise<void> {
    if (read.kind === "ok") {
      project.recordOnDisk = "ok";
      project.record = read.record;
      if (read.record.name !== project.site.name) {
        await writeRecord(project, { ...read.record, name: project.site.name });
      }
      return;
    }
    project.recordOnDisk = read.kind;
    const rebuilt = rebuiltRecord(project.id, project.site, project.record.createdAt);
    // A description read and found wrong is written again; one that couldn't
    // be read is left as it is, and served rebuilt from memory.
    await writeRecord(project, rebuilt);
  }

  async function load(id: ProjectId, dir: string): Promise<LoadedProject> {
    const saved = await readSiteRecord(dir);
    const recordRead = await readProjectRecord(dir, id);
    const names = await removeStrayTemps(dir);

    const historyPath = path.join(dir, "history.jsonl");
    const read = await io("read history", messages.readFailed, () =>
      fs.readLimited(historyPath, limits.history),
    );
    if (read.kind === "too-large") throw failure("too-large", messages.projectTooLarge);
    if (read.kind === "not-a-file") throw notAFile("read history");
    const data = read.kind === "ok" ? read.data : Buffer.alloc(0);
    const lines = readLines(data);
    const firstAt = lines.find((line) => line.transaction !== undefined)?.transaction?.at;

    const project: LoadedProject = {
      id,
      dir,
      // Settled below, once the site and the log are known.
      record: recordRead.kind === "ok" ? recordRead.record : rebuiltRecord(id, saved.site, firstAt),
      recordOnDisk: recordRead.kind,
      site: saved.site,
      log: [],
      ids: new Set(),
      historySize: data.length,
      signature: "",
      // Not told yet: recovered by an earlier opening that failed before its answer, or by a listing.
      untold: new Set(names.filter(isUntoldMarker)),
    };

    // The lines the saved site includes: up to the one it names (none for `null`).
    const afterIndex =
      saved.after === null ? -1 : lines.findIndex((line) => line.transaction?.id === saved.after);
    const confirmed = lines.slice(0, afterIndex + 1);
    const prefixReadable =
      (saved.after === null || afterIndex !== -1) &&
      confirmed.every((line) => line.transaction !== undefined);
    const prefix = confirmed.flatMap((line) =>
      line.transaction === undefined ? [] : [line.transaction],
    );
    const prefixIds = new Set(prefix.map((transaction) => transaction.id));

    if (!prefixReadable || prefixIds.size !== prefix.length || !historyCursor(prefix).ok) {
      await resetHistory(project, saved.after);
    } else {
      project.log = prefix;
      project.ids = prefixIds;
      // Lines after the saved site's: appended, but the site was not written
      // after them. Each is brought forward; the first that cannot be (torn,
      // unreadable, an id already used, an operation that no longer applies, a
      // log that would no longer fit together) was never confirmed to anyone,
      // and is set aside with everything after it.
      let site = saved.site;
      let after = saved.after;
      let setAsideFrom: number | undefined;
      for (let index = afterIndex + 1; index < lines.length; index += 1) {
        const transaction = (lines[index] as LogLine).transaction;
        const replayed =
          transaction === undefined || project.ids.has(transaction.id)
            ? undefined
            : replayTransaction(site, transaction, registry);
        if (
          transaction === undefined ||
          replayed === undefined ||
          !replayed.ok ||
          !historyCursor([...project.log, transaction]).ok
        ) {
          setAsideFrom = (lines[index] as LogLine).start;
          break;
        }
        site = replayed.value;
        after = transaction.id;
        project.log.push(transaction);
        project.ids.add(transaction.id);
      }
      if (setAsideFrom !== undefined) {
        await setAside(project, data, setAsideFrom);
        project.historySize = setAsideFrom;
      }
      if (after !== saved.after) {
        await io("write site", messages.openWriteFailed, () =>
          writeAtomic(dir, "site.json", siteRecordText(after, site)),
        );
        project.site = site;
      }
    }

    // The name in project.json is a copy of the site's, for the list.
    await settleRecord(project, recordRead);

    project.signature = await io("stat history", messages.readFailed, () => signatureOf(dir));
    return project;
  }

  /** Moves the log's bytes from `from` on to the side file, then cuts them from the log. */
  async function setAside(project: LoadedProject, data: Buffer, from: number): Promise<void> {
    const moved = data.subarray(from);
    const ending = moved.at(-1) === 0x0a ? moved : Buffer.concat([moved, encode("\n")]);
    await io("set aside", messages.openWriteFailed, async () => {
      await markUntold(project, "history.set-aside.untold");
      await fs.append(path.join(project.dir, "history.set-aside.jsonl"), ending);
      await fs.truncate(path.join(project.dir, "history.jsonl"), from);
    });
  }

  /**
   * The log is damaged before the point the saved site includes, or does not
   * fit together: the site on disk is still the last one saved, but undo can't
   * reach back through the damage. The whole log is moved aside, kept, and the
   * history starts again from the saved site. The log goes first: a site that
   * says it follows nothing must never meet the old log.
   */
  async function resetHistory(project: LoadedProject, after: TransactionId | null): Promise<void> {
    const historyPath = path.join(project.dir, "history.jsonl");
    await io("set aside history", messages.openWriteFailed, async () => {
      await markUntold(project, "history.reset.untold");
      if ((await fs.stat(historyPath)) !== undefined) {
        const stamp = now().replace(/[:.]/gu, "-");
        await fs.rename(
          historyPath,
          path.join(project.dir, `history.damaged-${stamp}-${randomPart()}.jsonl`),
        );
        // Not best effort: the old log's new name must be on the disk before a
        // site that follows nothing is, or the two could meet after a power cut.
        await fs.syncDir(project.dir);
      }
      if (after !== null) {
        await writeAtomic(project.dir, "site.json", siteRecordText(null, project.site));
      }
    });
    project.log = [];
    project.ids = new Set();
    project.historySize = 0;
  }

  function remember(project: LoadedProject): void {
    memory.projects.delete(project.id);
    memory.projects.set(project.id, project);
    while (memory.projects.size > maxCachedProjects) {
      const oldest = memory.projects.keys().next();
      if (oldest.done === true) break;
      memory.projects.delete(oldest.value);
    }
  }

  /** The project, from memory while the log and the site on disk are the ones it was read from. */
  async function open(id: ProjectId): Promise<LoadedProject> {
    const dir = await requireProjectDir(id);
    const cached = memory.projects.get(id);
    if (cached !== undefined) {
      const signature = await io("stat history", messages.readFailed, () => signatureOf(dir));
      if (signature === cached.signature) {
        remember(cached);
        // A description that couldn't be read is tried again: the read that
        // failed may have been a passing one.
        if (cached.recordOnDisk === "unread") {
          const again = await readProjectRecord(dir, id);
          if (again.kind !== "unread") await settleRecord(cached, again);
        }
        return cached;
      }
      memory.projects.delete(id);
    }
    const loaded = await load(id, dir);
    remember(loaded);
    return loaded;
  }

  /**
   * The notices for an answer that is about to go out: what happened on
   * opening, once, and whether the history is nearly full. The markers are
   * removed now (best effort: one that stays only means telling again after
   * the project is next read from disk).
   */
  async function takeNotices(project: LoadedProject): Promise<StoreNotice[]> {
    const told: StoreNotice[] = [];
    for (const [marker, notice] of Object.entries(untoldMarkers)) {
      if (!isUntoldMarker(marker) || !project.untold.has(marker)) continue;
      told.push(notice);
      await fs.removeFile(path.join(project.dir, marker)).catch(() => undefined);
    }
    project.untold.clear();
    return project.historySize >= limits.historyNotice ? [...told, notices.historyLong] : told;
  }

  async function viewOf(project: LoadedProject): Promise<ProjectView> {
    return {
      id: project.id,
      name: project.record.name,
      createdAt: project.record.createdAt,
      site: project.site,
      cursor: cursorOf(project.log),
      notices: await takeNotices(project),
    };
  }

  // --- changing a project --------------------------------------------------

  function stampFor(project: LoadedProject): { id: TransactionId; at: string } {
    return { id: newId("transaction", random, project.ids), at: now() };
  }

  function accepted<T>(result: Result<T, TransactionError>): T {
    if (!result.ok) throw new StoreFailure(refused(result.error));
    return result.value;
  }

  /** Cuts the log back to `size` after a write that failed half-way, so the change is not brought forward later. */
  async function cutBack(historyPath: string, size: number): Promise<void> {
    try {
      const found = await fs.stat(historyPath);
      if (found !== undefined && found.size > size) await fs.truncate(historyPath, size);
    } catch {
      // The project is dropped from memory either way; opening it again reads
      // what is on disk, and brings the line forward if it is still there.
    }
  }

  interface Fitted {
    line: Buffer;
    siteText: Buffer;
  }

  /** The log line and the site record for a transaction, refused when either would be over its limit. */
  function fitted(project: LoadedProject, site: Site, transaction: Transaction): Fitted {
    const line = encode(`${JSON.stringify(transaction)}\n`);
    const siteText = siteRecordText(transaction.id, site);
    if (line.byteLength > limits.historyLine || siteText.byteLength > limits.site) {
      throw failure("too-large", messages.changeTooLarge);
    }
    if (project.historySize + line.byteLength > limits.history) {
      throw failure("history-full", messages.historyFull);
    }
    return { line, siteText };
  }

  /**
   * Records a transaction the history made: the log line first, then the site,
   * then the answer. Nothing is written when either would be over its limit
   * (checked by `fitted`, which a caller with something to write first runs
   * before writing it).
   */
  async function commit(
    project: LoadedProject,
    site: Site,
    transaction: Transaction,
    { line, siteText }: Fitted = fitted(project, site, transaction),
  ): Promise<ChangeResult> {
    const historyPath = path.join(project.dir, "history.jsonl");
    try {
      await fs.append(historyPath, line);
      await writeAtomic(project.dir, "site.json", siteText);
    } catch (error) {
      memory.projects.delete(project.id);
      await cutBack(historyPath, project.historySize);
      throw failure("storage-failed", messages.writeFailed, detailOf("commit", error));
    }
    project.site = site;
    project.log.push(transaction);
    project.ids.add(transaction.id);
    project.historySize += line.byteLength;
    try {
      project.signature = await signatureOf(project.dir);
    } catch {
      memory.projects.delete(project.id);
    }
    if (site.name !== project.record.name) {
      // A copy for the list; brought back in line on opening if this fails.
      await writeRecord(project, { ...project.record, name: site.name });
    }
    return {
      site,
      transaction,
      cursor: cursorOf(project.log),
      notices: await takeNotices(project),
    };
  }

  /** Runs `task` on the project under its lock. */
  function withProject<T>(
    projectId: string,
    task: (project: LoadedProject) => T | Promise<T>,
  ): Promise<Result<T, StoreError>> {
    return guarded(async () => {
      const id = projectIdOf(projectId);
      return locked(memory, id, async () => task(await open(id)));
    });
  }

  // --- versions ------------------------------------------------------------

  type VersionRead =
    | { kind: "ok"; version: Version }
    | { kind: "missing" }
    | { kind: "too-large" }
    | { kind: "newer" }
    | { kind: "damaged" };

  async function readVersionFile(file: string): Promise<VersionRead> {
    const read = await readJson(file, limits.version);
    if (read.kind === "missing" || read.kind === "too-large") return read;
    if (read.kind === "not-a-file" || read.kind === "not-json" || !isRecord(read.value)) {
      return { kind: "damaged" };
    }
    const migrated = migrateSite(read.value.site, migrations);
    if (migrated.kind === "newer") return { kind: "newer" };
    if (migrated.kind === "unreadable") return { kind: "damaged" };
    const version = parseVersion({ ...read.value, site: migrated.site });
    return version.ok ? { kind: "ok", version: version.value } : { kind: "damaged" };
  }

  async function loadVersion(dir: string, id: VersionId): Promise<Version> {
    const read = await readVersionFile(versionPath(dir, id));
    switch (read.kind) {
      case "ok":
        if (read.version.id !== id) throw failure("damaged-version", messages.damagedVersion);
        return read.version;
      case "missing":
        throw failure("unknown-version", messages.unknownVersion);
      case "too-large":
        throw failure("too-large", messages.versionTooLarge);
      case "newer":
        throw failure("newer-format", messages.newerVersion);
      case "damaged":
        throw failure("damaged-version", messages.damagedVersion);
    }
  }

  async function versionNames(dir: string): Promise<string[]> {
    const names = await io("list versions", messages.readFailed, () =>
      fs.readDir(path.join(dir, "versions")),
    );
    return names.filter((name) => versionFilePattern.test(name));
  }

  const summaryOf = (version: Version): VersionSummary => ({
    id: version.id,
    name: version.name,
    at: version.at,
  });

  // --- pictures ------------------------------------------------------------

  const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

  /** A picture's file in a project folder: named by its hash and type, as the site holds them (both checked by the site's schema). */
  function pictureFile(dir: string, asset: Pick<Asset, "hash" | "type">): string {
    const assetsDir = path.join(dir, "assets");
    const file = path.resolve(assetsDir, assetFileName(asset));
    if (path.dirname(file) !== assetsDir) throw failure("unknown-picture", messages.unknownPicture);
    return file;
  }

  /** Every picture the project knows: its site's, then those in its history's operations and inverses (reachable by undo or redo). */
  function* knownPictures(project: LoadedProject): Generator<Asset> {
    yield* Object.values(project.site.assets);
    for (const transaction of project.log) {
      for (const op of [...transaction.ops, ...transaction.inverse]) {
        if (op.type === "addAsset") yield op.asset;
      }
    }
  }

  function refusedPicture(header: Extract<HeaderRead, { kind: "refused" }>): StoreFailure {
    const detail = `addPicture: ${header.detail}`;
    switch (header.reason) {
      case "not-a-picture":
        return failure("unsupported-picture", messages.notAPicture, detail);
      case "drawing":
        return failure("unsupported-picture", messages.pictureDrawing, detail);
      case "other-format":
        return failure("unsupported-picture", messages.pictureOtherFormat, detail);
      case "jpeg-kind":
        return failure("unsupported-picture", messages.pictureJpegKind, detail);
      case "damaged":
        return failure("damaged-picture", messages.pictureDamaged, detail);
    }
  }

  /**
   * Characters that are never shown as themselves: control characters (C0, DEL
   * and C1), the marks that change the direction of text (which can make a
   * name read as something else), and the line and paragraph separators.
   */
  const hiddenCharacters =
    // eslint-disable-next-line no-control-regex -- control characters are what is taken out
    /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/gu;

  /**
   * The name shown to the person for the picture: the last part of the name
   * given, without characters that are not shown as themselves (`hiddenCharacters`), at most the site's limit (cut between
   * characters, never inside one). Never used for anything but showing.
   */
  function pictureName(given: unknown): string {
    const text = typeof given === "string" ? given : "";
    const last = text.split(/[/\\]/u).at(-1) ?? "";
    const clean = last.replace(hiddenCharacters, "").trim();
    let name = "";
    for (const char of clean) {
      if (name.length + char.length > siteLimits.assetName) break;
      name += char;
    }
    return name === "" ? "Picture" : name;
  }

  /**
   * Puts a picture's file in place under `assets/` and makes sure it is on the
   * disk before anything refers to it: written whole beside its place and
   * renamed (unless a whole file of that hash is already there), then the
   * folder flushed. That flush is required, unlike the one after other renames:
   * the log line that refers to the file comes next, and must never survive a
   * power cut that the file's name doesn't.
   */
  async function placePicture(dir: string, asset: Asset, data: Uint8Array): Promise<void> {
    const assetsDir = path.join(dir, "assets");
    const found = await fs.stat(assetsDir);
    if (found?.isDirectory !== true) {
      await fs.makeDir(assetsDir, true);
      await fs.syncDir(dir);
    }
    const file = pictureFile(dir, asset);
    // A file already there is kept only when it is this picture, byte for
    // byte (checked by its hash): adding a picture again is how a person
    // repairs one whose copy was damaged, or can't be read.
    const there = await holdsPicture(file, asset);
    if (there !== "holds") {
      if (there === "not-a-file") {
        // Something that is not a file (a folder, say) is in the picture's
        // place, which a file can't be renamed over: it is moved aside and
        // kept, as everything the store moves out of the way is.
        await fs.rename(
          file,
          path.join(assetsDir, `.${path.basename(file)}.${randomPart()}.aside`),
        );
      }
      const temp = path.join(assetsDir, `.${path.basename(file)}.${randomPart()}.tmp`);
      try {
        await fs.writeNew(temp, data);
        await fs.rename(temp, file);
      } catch (error) {
        await fs.removeFile(temp).catch(() => undefined);
        throw error;
      }
    }
    await fs.syncDir(assetsDir);
  }

  /**
   * What is at a picture's place: a file holding exactly its bytes; something
   * else that a file can be renamed over (nothing, a file of other bytes, or
   * one that can't be read just now, which writing it again repairs); or
   * something that is not a file.
   */
  async function holdsPicture(
    file: string,
    asset: Asset,
  ): Promise<"holds" | "replace" | "not-a-file"> {
    const there = await fs.stat(file);
    if (there === undefined) return "replace";
    if (!there.isFile) return "not-a-file";
    if (there.size !== asset.bytes) return "replace";
    try {
      const read = await fs.readLimited(file, asset.bytes);
      return read.kind === "ok" && sha256(read.data) === asset.hash ? "holds" : "replace";
    } catch {
      return "replace";
    }
  }

  /** A picture's file, read back and checked to be what was uploaded: its size and its hash. */
  async function readPictureFile(
    dir: string,
    asset: Asset,
  ): Promise<{ kind: "ok"; data: Buffer } | { kind: "lost"; why: string }> {
    const read = await io("read picture", messages.readFailed, () =>
      fs.readLimited(pictureFile(dir, asset), asset.bytes),
    );
    // Read at most the picture's size: a larger file is `too-large`, a shorter or different one fails the hash.
    if (read.kind !== "ok") return { kind: "lost", why: read.kind };
    if (sha256(read.data) !== asset.hash) return { kind: "lost", why: "hash" };
    return { kind: "ok", data: read.data };
  }

  // --- listing -------------------------------------------------------------

  /**
   * One project's entry in the list, or undefined for something in the
   * projects folder that is not a project (not a folder, or gone meanwhile).
   * A failure in one project's own files is that project's entry: it never
   * hides the others.
   */
  async function summaryOfProject(id: ProjectId): Promise<ProjectSummary | undefined> {
    const dir = projectDir(id);
    try {
      const found = await io("stat project", messages.projectUnreadable, () => fs.stat(dir));
      if (found === undefined || !found.isDirectory) return undefined;
      // Usually its description says enough. When it can't be used, the
      // project is opened under its lock (its recovery may cut the log, which
      // must never happen beside a change being appended), and the opening
      // rebuilds the description from its site.
      const read = await readProjectRecord(dir, id);
      const record =
        read.kind === "ok"
          ? read.record
          : await locked(memory, id, async () => (await open(id)).record);
      return { id, state: "ready", name: record.name, createdAt: record.createdAt };
    } catch (error) {
      if (!(error instanceof StoreFailure)) {
        return { id, state: "damaged", message: messages.fault };
      }
      if (error.error.code === "unknown-project") return undefined;
      // A failure already worded for this site (a write that tidying needed, a
      // file that isn't one) keeps its words, and their next step; any other
      // (a read that failed) can't tell this site's files from the place.
      const message =
        error.error.code === "storage-failed" && !wordedForThisSite.has(error.error.message)
          ? messages.projectUnreadable
          : error.error.message;
      return { id, state: "damaged", message };
    }
  }

  // --- making and deleting projects ---------------------------------------

  /**
   * Removes the working folders that projects stopped part-way while being
   * made left in `tmp/` (never confirmed to anyone; each held only the site it
   * was to start from), leaving those of projects being made right now. Best
   * effort: a folder left over is only clutter.
   */
  async function clearStoppedWork(): Promise<void> {
    const names = await fs.readDir(workRoot).catch((): string[] => []);
    for (const name of names) {
      if (!workFolderPattern.test(name) || memory.creating.has(name)) continue;
      const folder = path.resolve(workRoot, name);
      if (path.dirname(folder) !== workRoot) continue;
      await fs.removeTree(folder).catch(() => undefined);
    }
  }

  /**
   * Makes a project holding `site`, whole in a working folder in `tmp/` and
   * then renamed into `projects/`, so that it appears with all its files or not
   * at all. `bring` puts anything else the project needs into the working
   * folder first (a version's pictures).
   */
  async function makeProject(
    site: Site,
    bring?: (work: string) => Promise<void>,
  ): Promise<ProjectView> {
    const siteText = siteRecordText(null, site);
    if (siteText.byteLength > limits.site) throw failure("too-large", messages.changeTooLarge);

    let id: ProjectId | undefined;
    for (let attempt = 0; attempt < 50 && id === undefined; attempt += 1) {
      const candidate = `proj_${randomPart()}`;
      if (!isProjectId(candidate)) continue;
      const taken = await io("stat project", messages.createFailed, () =>
        fs.stat(projectDir(candidate)),
      );
      if (taken === undefined) id = candidate;
    }
    if (id === undefined) throw failure("fault", messages.fault, "createProject: no free id");

    const record = parseWith(
      projectRecordSchema,
      { format: storeFormat, id, name: site.name, createdAt: now(), settings: {} },
      "site",
      "save",
    );
    if (!record.ok) throw failure("fault", messages.fault, "createProject: record refused");

    const workName = `${id}.${randomPart()}`;
    const work = path.join(workRoot, workName);
    const dir = projectDir(id);
    memory.creating.add(workName);
    try {
      await clearStoppedWork();
      await io("create project", messages.createFailed, async () => {
        await ensureRoot(workRoot);
        await fs.makeDir(work, false);
        await fs.makeDir(path.join(work, "versions"), false);
        await fs.writeNew(path.join(work, "project.json"), projectRecordText(record.value));
        await fs.writeNew(path.join(work, "site.json"), siteText);
        await fs.writeNew(path.join(work, "history.jsonl"), new Uint8Array(0));
        if (bring !== undefined) await bring(work);
        await fs.syncDir(work);
        await ensureRoot(projectsRoot);
        await fs.rename(work, dir);
      });
    } catch (error) {
      // Nothing appeared: the working folder (with any pictures copied into
      // it) goes now, rather than at the next creation (best effort).
      await fs.removeTree(work).catch(() => undefined);
      throw error;
    } finally {
      memory.creating.delete(workName);
    }
    // The project is in place: from here on nothing may report the creation
    // as failed, or a second try would make a second site.
    await flushDir(projectsRoot);
    const project: LoadedProject = {
      id,
      dir,
      record: record.value,
      recordOnDisk: "ok",
      site,
      log: [],
      ids: new Set(),
      historySize: 0,
      // The project is in place: a stat that fails now must not report the
      // creation as failed. An empty signature makes the next use read it again.
      signature: await signatureOf(dir).catch(() => ""),
      untold: new Set(),
    };
    remember(project);
    return viewOf(project);
  }

  // --- the methods ---------------------------------------------------------

  return {
    listProjects: () =>
      guarded(async () => {
        const names = await io("list projects", messages.readFailed, () =>
          fs.readDir(projectsRoot),
        );
        const summaries: ProjectSummary[] = [];
        for (const name of names) {
          if (!isProjectId(name)) continue;
          const summary = await summaryOfProject(name);
          if (summary !== undefined) summaries.push(summary);
        }
        const rank = (summary: ProjectSummary) =>
          summary.state === "ready" ? summary.createdAt : "";
        return summaries.sort((a, b) => rank(b).localeCompare(rank(a)) || a.id.localeCompare(b.id));
      }),

    createProject: (input: NewProject) =>
      guarded(async () => {
        const site = parseSite(isRecord(input) ? input.site : undefined);
        if (!site.ok) throw failure("fault", messages.fault, "createProject: not a site");
        // Taken as given: the files of any pictures it has are not brought (a
        // version's site is started with createProjectFromVersion, which does).
        return makeProject(site.value);
      }),

    createProjectFromVersion: (projectId, versionId) =>
      guarded(async () => {
        const id = projectIdOf(projectId);
        const version = versionIdOf(versionId);
        return locked(memory, id, async () => {
          const dir = await requireProjectDir(id);
          const { site } = await loadVersion(dir, version);
          return makeProject(site, async (work) => {
            const pictures = new Map<string, Asset>();
            for (const asset of Object.values(site.assets)) {
              pictures.set(assetFileName(asset), asset);
            }
            if (pictures.size === 0) return;
            const assetsDir = path.join(work, "assets");
            await fs.makeDir(assetsDir, false);
            // One picture in memory at a time, each checked before it is copied.
            for (const [name, asset] of pictures) {
              const read = await readPictureFile(dir, asset);
              if (read.kind === "lost") {
                throw failure(
                  "damaged-picture",
                  messages.versionPictureLost,
                  `createProjectFromVersion: picture ${read.why}`,
                );
              }
              await fs.writeNew(path.join(assetsDir, name), read.data);
            }
            await fs.syncDir(assetsDir);
          });
        });
      }),

    readProject: (projectId) => withProject(projectId, viewOf),

    deleteProject: (projectId) =>
      guarded(async () => {
        const id = projectIdOf(projectId);
        return locked(memory, id, async () => {
          const dir = await requireProjectDir(id);
          await io("delete project", messages.deleteFailed, async () => {
            await ensureRoot(trashRoot);
            const stamp = now().replace(/[:.]/gu, "-");
            await fs.rename(dir, path.join(trashRoot, `${id}.${stamp}.${randomPart()}`));
          });
          // The project is in the trash: from here on nothing may report the
          // delete as failed, since nothing would then be as the person was told.
          await flushDir(projectsRoot);
          await flushDir(trashRoot);
          memory.projects.delete(id);
          memory.versions.delete(id);
          return { id };
        });
      }),

    applyTransaction: (projectId, change: ChangeInput) =>
      withProject(projectId, async (project) => {
        const given: Record<string, unknown> = isRecord(change) ? change : {};
        const ops: unknown = Array.isArray(given.ops) ? [...(given.ops as unknown[])] : given.ops;
        if (Array.isArray(ops) && ops.some((op) => isRecord(op) && op.type === "addAsset")) {
          // A picture comes in through addPicture only, which stores its file first.
          throw failure("fault", messages.fault, "applyTransaction: addAsset is addPicture's");
        }
        const input = {
          ...(given as unknown as ChangeInput),
          ops,
          ...stampFor(project),
        } as ChangeInput & ReturnType<typeof stampFor>;
        const made = accepted(applyTransaction(project.site, input, registry));
        return commit(project, made.site, made.transaction);
      }),

    undo: (projectId) =>
      withProject(projectId, async (project) => {
        const made = accepted(undo(project.site, project.log, registry, stampFor(project)));
        return commit(project, made.site, made.transaction);
      }),

    redo: (projectId) =>
      withProject(projectId, async (project) => {
        const made = accepted(redo(project.site, project.log, registry, stampFor(project)));
        return commit(project, made.site, made.transaction);
      }),

    historyCursor: (projectId) =>
      withProject(projectId, (project) => accepted(historyCursor(project.log))),

    listVersions: (projectId) =>
      guarded(async () => {
        const id = projectIdOf(projectId);
        return locked(memory, id, async (): Promise<VersionList> => {
          const dir = await requireProjectDir(id);
          const known = memory.versions.get(id) ?? new Map<string, VersionSummary | null>();
          const names = await versionNames(dir);
          const listed = new Map<string, VersionSummary | null>();
          for (const name of names) {
            let summary = known.get(name);
            if (summary === undefined) {
              const read = await readVersionFile(path.join(dir, "versions", name));
              const expected = versionFilePattern.exec(name)?.[1];
              summary =
                read.kind === "ok" && read.version.id === expected ? summaryOf(read.version) : null;
            }
            listed.set(name, summary);
          }
          memory.versions.set(id, listed);
          const versions = [...listed.values()].filter(
            (summary): summary is VersionSummary => summary !== null,
          );
          versions.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
          const unreadable = listed.size - versions.length;
          return { versions, notices: unreadable > 0 ? [versionsUnreadable(unreadable)] : [] };
        });
      }),

    readVersion: (projectId, versionId) =>
      guarded(async () => {
        const id = projectIdOf(projectId);
        const version = versionIdOf(versionId);
        return locked(memory, id, async () => loadVersion(await requireProjectDir(id), version));
      }),

    createVersion: (projectId, input: NewVersion) =>
      withProject(projectId, async (project) => {
        const taken = new Set(
          (await versionNames(project.dir)).map((name) => name.slice(0, -".json".length)),
        );
        const meta = {
          id: newId("version", random, taken),
          name: isRecord(input) ? input.name : undefined,
          at: now(),
        };
        const version = accepted(
          createVersion(project.site, meta as Parameters<typeof createVersion>[1]),
        );
        const text = encode(JSON.stringify(version));
        if (text.byteLength > limits.version) throw failure("too-large", messages.versionTooLarge);
        const versionsDir = path.join(project.dir, "versions");
        await io("write version", messages.writeFailed, async () => {
          await fs.makeDir(versionsDir, true);
          await writeAtomic(versionsDir, `${version.id}.json`, text);
        });
        const summary = summaryOf(version);
        memory.versions.get(project.id)?.set(`${version.id}.json`, summary);
        return summary;
      }),

    restoreVersion: (projectId, versionId, input?: RestoreInput) =>
      withProject(projectId, async (project) => {
        const version = await loadVersion(project.dir, versionIdOf(versionId));
        const stamp = {
          ...stampFor(project),
          ...(isRecord(input) && "final" in input ? { final: input.final } : {}),
        };
        const made = accepted(
          restoreVersion(
            project.site,
            version,
            registry,
            stamp as Parameters<typeof restoreVersion>[3],
          ),
        );
        return commit(project, made.site, made.transaction);
      }),

    addPicture: (projectId, input: NewPicture) =>
      guarded(async (): Promise<PictureAdded> => {
        const id = projectIdOf(projectId);
        const given: Record<string, unknown> = isRecord(input) ? input : {};
        const data = given.bytes;
        if (!(data instanceof Uint8Array)) {
          throw failure("fault", messages.fault, "addPicture: no bytes");
        }
        // Its size first, before anything is read from it.
        if (data.byteLength > limits.pictureBytes) {
          throw failure("too-large", pictureTooBig(limits.pictureBytes), "addPicture: bytes");
        }
        const header = readPictureHeader(data);
        if (header.kind === "refused") throw refusedPicture(header);
        const { type, width, height } = header;
        // The size shown first; then what any of a GIF's frames asks a decoder
        // for, which can be more than the size shown (a later frame reaching
        // past its edges) and is refused with words that are true of it.
        if (Math.max(width, height) > limits.pictureSide || width * height > limits.picturePixels) {
          throw failure(
            "too-large",
            pictureTooManyPixels(limits.pictureSide, limits.picturePixels),
            `addPicture: ${width}x${height}`,
          );
        }
        const frames = header.frames;
        if (
          frames !== undefined &&
          (frames.side > limits.pictureSide || frames.pixels > limits.picturePixels)
        ) {
          throw failure(
            "too-large",
            messages.pictureFrameTooLarge,
            `addPicture: ${width}x${height}, a frame to ${frames.side} (${frames.pixels} pixels)`,
          );
        }
        const hash = sha256(data);
        const name = pictureName(given.name);
        return locked(memory, id, async () => {
          const project = await open(id);
          const taken = new Set([...knownPictures(project)].map((asset) => asset.id));
          const asset: Asset = {
            id: newId("asset", random, taken),
            hash,
            type,
            width,
            height,
            bytes: data.byteLength,
            name,
          };
          const made = accepted(
            applyTransaction(
              project.site,
              {
                actor: "owner",
                label: "Added a picture",
                ops: [{ type: "addAsset", asset }],
                ...stampFor(project),
              },
              registry,
            ),
          );
          // Everything that could refuse the change is checked before the file is written.
          const lines = fitted(project, made.site, made.transaction);
          await io("write picture", messages.writeFailed, () =>
            placePicture(project.dir, asset, data),
          );
          return { ...(await commit(project, made.site, made.transaction, lines)), asset };
        });
      }),

    readPicture: (projectId, hash) =>
      withProject(projectId, async (project): Promise<PictureFile> => {
        // The text given is only compared with the hashes the project holds.
        let asset: Asset | undefined;
        for (const known of knownPictures(project)) {
          if (known.hash === hash) {
            asset = known;
            break;
          }
        }
        if (asset === undefined) throw failure("unknown-picture", messages.unknownPicture);
        // The file's place comes from the picture the project holds, not from the text given.
        const read = await readPictureFile(project.dir, asset);
        if (read.kind === "lost") {
          throw failure("damaged-picture", messages.pictureLost, `readPicture: ${read.why}`);
        }
        return { hash: asset.hash, type: asset.type, bytes: asset.bytes, data: read.data };
      }),
  };
}
