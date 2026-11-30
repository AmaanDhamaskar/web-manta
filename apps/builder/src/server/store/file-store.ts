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
//   <dataDir>/trash/<projectId>.<time>.<random>/   deleted projects, kept
//   <dataDir>/tmp/                        projects being created, before they appear
//
// A change: the history makes the transaction; its line is appended to the log
// (flushed), then the site is written atomically (a temporary file, flushed,
// renamed); only then is the caller answered. On opening, a site behind the log
// is brought forward with `replayTransaction`; a last line that is torn or that
// cannot be replayed was never confirmed, and is moved to the side file.
//
// One lock per project, in memory, shared by every store on the same data
// folder in this process (a module Next.js loads twice included); the projects
// read are kept in memory too, and dropped when the log on disk changes behind
// the store's back, when a write fails, when the project is deleted, or when
// more than `maxCachedProjects` are open.

import path from "node:path";

import {
  applyTransaction,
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
  type BlockRegistry,
  type ChangeInput,
  type ChangeResult,
  type HistoryCursor,
  type NewProject,
  type NewVersion,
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

import { nodeStoreFs, type StoreFs } from "./fs-seam";
import { detailOf, messages, notices, refused, storeError, versionsUnreadable } from "./messages";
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
}

export const storeLimits: StoreLimits = {
  projectRecord: 64 * KiB,
  site: 8 * MiB,
  version: 8 * MiB + 64 * KiB,
  historyLine: 17 * MiB,
  history: 64 * MiB,
  historyNotice: 48 * MiB,
};

/** How many projects stay in memory at once; the least recently used is dropped first. */
export const maxCachedProjects = 8;

// ---------------------------------------------------------------------------
// Memory: locks and the projects read, per data folder
// ---------------------------------------------------------------------------

interface LoadedProject {
  readonly id: ProjectId;
  readonly dir: string;
  record: ProjectRecord;
  site: Site;
  log: Transaction[];
  ids: Set<string>;
  historySize: number;
  /** The log's size, time and inode when last read or written: a change means another writer. */
  signature: string;
  /** What happened on opening, told once, with the next answer. */
  pending: StoreNotice[];
}

/** The store's in-memory state: a queue per project, the projects read, and the versions listed. */
export interface StoreMemory {
  readonly queues: Map<string, Promise<void>>;
  readonly projects: Map<string, LoadedProject>;
  readonly versions: Map<string, Map<string, VersionSummary | null>>;
}

export function createStoreMemory(): StoreMemory {
  return { queues: new Map(), projects: new Map(), versions: new Map() };
}

const memoryKey = Symbol.for("@builder/app/project-store-memory");

/**
 * The memory every store on `dataDir` shares in this process. It hangs off
 * `globalThis`, so a second copy of this module (Next.js in development can load
 * one per bundle) finds the same locks and the same projects rather than a
 * stale copy of its own.
 */
function processMemory(dataDir: string): StoreMemory {
  const holder = globalThis as unknown as Record<symbol, Map<string, StoreMemory> | undefined>;
  const all = (holder[memoryKey] ??= new Map<string, StoreMemory>());
  let memory = all.get(dataDir);
  if (memory === undefined) {
    memory = createStoreMemory();
    all.set(dataDir, memory);
  }
  return memory;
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

const versionFilePattern = /^(ver_[a-z0-9]{1,32})\.json$/u;
const tempFilePattern = /^\..+\.tmp$/u;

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
  /** Locks and the projects read; the process's own for `dataDir` unless given (a test gives a fresh one to act as a restarted server). */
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
    | { kind: "not-json" };

  async function readJson(file: string, limit: number): Promise<ReadJson> {
    const read = await io("read", messages.readFailed, () => fs.readLimited(file, limit));
    if (read.kind !== "ok") return read;
    const parsed = parseJson(read.data);
    return parsed.ok ? { kind: "ok", value: parsed.value } : { kind: "not-json" };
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
    await fs.syncDir(dir).catch(() => undefined);
  }

  async function signatureOf(dir: string): Promise<string> {
    const found = await fs.stat(path.join(dir, "history.jsonl"));
    return found === undefined ? "none" : `${found.size}:${found.mtimeMs}:${found.ino}`;
  }

  const siteRecordText = (after: TransactionId | null, site: Site): Buffer =>
    encode(JSON.stringify({ format: storeFormat, after, site }));

  const projectRecordText = (record: ProjectRecord): Buffer => encode(JSON.stringify(record));

  // --- opening a project ---------------------------------------------------

  async function readProjectRecord(dir: string, id: ProjectId): Promise<ProjectRecord> {
    const read = await readJson(path.join(dir, "project.json"), limits.projectRecord);
    if (read.kind === "too-large") throw failure("too-large", messages.projectTooLarge);
    if (read.kind !== "ok") throw failure("damaged-project", messages.damagedProject);
    if (isNewerFormat(read.value)) throw failure("newer-format", messages.newerProject);
    const parsed = parseWith(projectRecordSchema, read.value, "site", "open");
    if (!parsed.ok || parsed.value.id !== id) {
      throw failure("damaged-project", messages.damagedProject);
    }
    return parsed.value;
  }

  async function readSiteRecord(dir: string): Promise<{ after: TransactionId | null; site: Site }> {
    const read = await readJson(path.join(dir, "site.json"), limits.site);
    if (read.kind === "too-large") throw failure("too-large", messages.projectTooLarge);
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

  /** Temporary files left by a write that stopped before its rename. */
  async function removeStrayTemps(dir: string): Promise<void> {
    for (const folder of [dir, path.join(dir, "versions")]) {
      const names = await io("list", messages.readFailed, () => fs.readDir(folder));
      for (const name of names) {
        if (tempFilePattern.test(name)) {
          await io("remove", messages.openWriteFailed, () =>
            fs.removeFile(path.join(folder, name)),
          );
        }
      }
    }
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

  /**
   * The project's description, or undefined when it can't be read (missing,
   * damaged, another project's id, too large, or a read that fails): it holds
   * only a copy of the site's name, the time it was made and empty settings, so
   * it is rebuilt rather than costing the person an intact site. One written by
   * a newer builder is refused, never overwritten.
   */
  async function readProjectRecordIfAny(
    dir: string,
    id: ProjectId,
  ): Promise<ProjectRecord | undefined> {
    try {
      return await readProjectRecord(dir, id);
    } catch (error) {
      if (error instanceof StoreFailure && error.error.code === "newer-format") throw error;
      return undefined;
    }
  }

  /** A description rebuilt from the folder's id, the site's name, and the first change's time (or now). */
  function rebuiltRecord(id: ProjectId, site: Site, lines: readonly LogLine[]): ProjectRecord {
    const first = lines.find((line) => line.transaction !== undefined)?.transaction;
    const record = parseWith(
      projectRecordSchema,
      { format: storeFormat, id, name: site.name, createdAt: first?.at ?? now(), settings: {} },
      "site",
      "save",
    );
    if (!record.ok) throw failure("fault", messages.fault, "load: rebuilt record refused");
    return record.value;
  }

  async function load(id: ProjectId, dir: string): Promise<LoadedProject> {
    const saved = await readSiteRecord(dir);
    const readRecord = await readProjectRecordIfAny(dir, id);
    await removeStrayTemps(dir);

    const historyPath = path.join(dir, "history.jsonl");
    const read = await io("read history", messages.readFailed, () =>
      fs.readLimited(historyPath, limits.history),
    );
    if (read.kind === "too-large") throw failure("too-large", messages.projectTooLarge);
    const data = read.kind === "ok" ? read.data : Buffer.alloc(0);
    const lines = readLines(data);
    const record = readRecord ?? rebuiltRecord(id, saved.site, lines);

    const project: LoadedProject = {
      id,
      dir,
      record,
      site: saved.site,
      log: [],
      ids: new Set(),
      historySize: data.length,
      signature: "",
      pending: [],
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
        await setAside(dir, data, setAsideFrom);
        project.historySize = setAsideFrom;
        project.pending.push(notices.changeSetAside);
      }
      if (after !== saved.after) {
        await io("write site", messages.openWriteFailed, () =>
          writeAtomic(dir, "site.json", siteRecordText(after, site)),
        );
        project.site = site;
      }
    }

    // The name in project.json is a copy of the site's, for the list; a
    // description that couldn't be read is written again (best effort: the
    // project is served from the rebuilt one either way).
    if (readRecord === undefined || project.record.name !== project.site.name) {
      const fixed = { ...project.record, name: project.site.name };
      await writeAtomic(dir, "project.json", projectRecordText(fixed)).then(
        () => {
          project.record = fixed;
        },
        () => undefined,
      );
    }

    project.signature = await io("stat history", messages.readFailed, () => signatureOf(dir));
    return project;
  }

  /** Moves the log's bytes from `from` on to the side file, then cuts them from the log. */
  async function setAside(dir: string, data: Buffer, from: number): Promise<void> {
    const moved = data.subarray(from);
    const ending = moved.at(-1) === 0x0a ? moved : Buffer.concat([moved, encode("\n")]);
    await io("set aside", messages.openWriteFailed, async () => {
      await fs.append(path.join(dir, "history.set-aside.jsonl"), ending);
      await fs.truncate(path.join(dir, "history.jsonl"), from);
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
      if ((await fs.stat(historyPath)) !== undefined) {
        const stamp = now().replace(/[:.]/gu, "-");
        await fs.rename(
          historyPath,
          path.join(project.dir, `history.damaged-${stamp}-${randomPart()}.jsonl`),
        );
        await fs.syncDir(project.dir);
      }
      if (after !== null) {
        await writeAtomic(project.dir, "site.json", siteRecordText(null, project.site));
      }
    });
    project.log = [];
    project.ids = new Set();
    project.historySize = 0;
    project.pending.push(notices.historyReset);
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

  /** The project, from memory while the log on disk is the one it was read from. */
  async function open(id: ProjectId): Promise<LoadedProject> {
    const dir = await requireProjectDir(id);
    const cached = memory.projects.get(id);
    if (cached !== undefined) {
      const signature = await io("stat history", messages.readFailed, () => signatureOf(dir));
      if (signature === cached.signature) {
        remember(cached);
        return cached;
      }
      memory.projects.delete(id);
    }
    const loaded = await load(id, dir);
    remember(loaded);
    return loaded;
  }

  function takeNotices(project: LoadedProject): StoreNotice[] {
    const told = project.pending;
    project.pending = [];
    return project.historySize >= limits.historyNotice ? [...told, notices.historyLong] : told;
  }

  function viewOf(project: LoadedProject): ProjectView {
    return {
      id: project.id,
      name: project.record.name,
      createdAt: project.record.createdAt,
      site: project.site,
      cursor: cursorOf(project.log),
      notices: takeNotices(project),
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

  /**
   * Records a transaction the history made: the log line first, then the site,
   * then the answer. Nothing is written when either would be over its limit.
   */
  async function commit(
    project: LoadedProject,
    site: Site,
    transaction: Transaction,
  ): Promise<ChangeResult> {
    const line = encode(`${JSON.stringify(transaction)}\n`);
    const siteText = siteRecordText(transaction.id, site);
    if (line.byteLength > limits.historyLine || siteText.byteLength > limits.site) {
      throw failure("too-large", messages.changeTooLarge);
    }
    if (project.historySize + line.byteLength > limits.history) {
      throw failure("history-full", messages.historyFull);
    }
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
      const renamed = { ...project.record, name: site.name };
      await writeAtomic(project.dir, "project.json", projectRecordText(renamed)).then(
        () => {
          project.record = renamed;
        },
        () => undefined,
      );
    }
    return { site, transaction, cursor: cursorOf(project.log), notices: takeNotices(project) };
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
    if (read.kind === "not-json" || !isRecord(read.value)) return { kind: "damaged" };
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
      // Usually its description says enough. When it can't be read, the
      // project is opened, which rebuilds the description from its site.
      const record =
        (await readProjectRecordIfAny(dir, id)) ??
        (await locked(memory, id, async () => (await open(id)).record));
      return { id, state: "ready", name: record.name, createdAt: record.createdAt };
    } catch (error) {
      if (!(error instanceof StoreFailure)) {
        return { id, state: "damaged", message: messages.fault };
      }
      if (error.error.code === "unknown-project") return undefined;
      const message =
        error.error.code === "storage-failed" ? messages.projectUnreadable : error.error.message;
      return { id, state: "damaged", message };
    }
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
        const siteText = siteRecordText(null, site.value);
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
          { format: storeFormat, id, name: site.value.name, createdAt: now(), settings: {} },
          "site",
          "save",
        );
        if (!record.ok) throw failure("fault", messages.fault, "createProject: record refused");

        // Made whole in a working folder, then renamed into place: a project
        // appears with all its files, or not at all.
        const work = path.join(workRoot, `${id}.${randomPart()}`);
        const dir = projectDir(id);
        await io("create project", messages.createFailed, async () => {
          await fs.makeDir(work, true);
          await fs.makeDir(path.join(work, "versions"), false);
          await fs.writeNew(path.join(work, "project.json"), projectRecordText(record.value));
          await fs.writeNew(path.join(work, "site.json"), siteText);
          await fs.writeNew(path.join(work, "history.jsonl"), new Uint8Array(0));
          await fs.syncDir(work);
          await fs.makeDir(projectsRoot, true);
          await fs.rename(work, dir);
          await fs.syncDir(projectsRoot);
        });
        const project: LoadedProject = {
          id,
          dir,
          record: record.value,
          site: site.value,
          log: [],
          ids: new Set(),
          historySize: 0,
          // The project is in place: a stat that fails now must not report the
          // creation as failed. An empty signature makes the next use read it again.
          signature: await signatureOf(dir).catch(() => ""),
          pending: [],
        };
        remember(project);
        return viewOf(project);
      }),

    readProject: (projectId) => withProject(projectId, viewOf),

    deleteProject: (projectId) =>
      guarded(async () => {
        const id = projectIdOf(projectId);
        return locked(memory, id, async () => {
          const dir = await requireProjectDir(id);
          await io("delete project", messages.deleteFailed, async () => {
            await fs.makeDir(trashRoot, true);
            const stamp = now().replace(/[:.]/gu, "-");
            await fs.rename(dir, path.join(trashRoot, `${id}.${stamp}.${randomPart()}`));
            await fs.syncDir(projectsRoot);
          });
          memory.projects.delete(id);
          memory.versions.delete(id);
          return { id };
        });
      }),

    applyTransaction: (projectId, change: ChangeInput) =>
      withProject(projectId, async (project) => {
        const given: object = isRecord(change) ? change : {};
        const input = { ...(given as ChangeInput), ...stampFor(project) };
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
  };
}
