// The project store (docs/architecture.md, "State and persistence"): where the
// server keeps each project, behind an interface a database can replace later.
//
// Types and the shapes of the store's own records only. Nothing here touches a
// file, a clock or a random source: the file implementation lives in the app
// (apps/builder/src/server/store), and a database implementation would sit
// beside it. Every method that can fail resolves to a `Result` whose error is
// written for the person; a route passes on its code, message and history error
// as they are and drops `detail`, which is for the server's log only. None of
// them rejects or throws for a missing or damaged project.
//
// Pictures (M1-T12): `addPicture` adds one from its bytes, as a transaction with
// an `addAsset` operation committed like any other change; `readPicture` reads a
// picture's file back by its hash; `createProjectFromVersion` starts a new
// project from a saved version, bringing its pictures' files across. A change
// cannot put a picture in `site.assets` any other way: `applyTransaction`
// refuses an `addAsset` operation (undo, redo and bringing back a version add
// back only pictures the project has had). `createProject` takes the site it is
// given as it is, and brings no files: it is for a new, empty site (and the
// tests' fixtures); a version's site starts with `createProjectFromVersion`.
//
// Room left on purpose, so that later tasks add members without changing these:
// - M3 adds AI runs: a method that opens a transaction on the project's current
//   site (`openTransaction`), which the harness adds operations to outside the
//   store (`addOperation`), and methods that close or stop it
//   (`closeTransaction`, `stopTransaction`). The store gives the closed or kept
//   transaction its id and time, checks under the project's lock that the site is
//   still the one the transaction was opened on, and commits it by the same path
//   as `applyTransaction`. Nothing here needs to change for that.

import * as z from "zod";

import type { HistoryCursor } from "./history/log";
import type { TransactionError } from "./history/errors";
import {
  isoTimeSchema,
  type Transaction,
  type TransactionInput,
  type Version,
} from "./history/schema";
import { transactionIdSchema, type VersionId } from "./ids";
import type { Asset, AssetType } from "./schema/asset";
import type { Result } from "./schema/result";
import { siteSchema, type Site } from "./schema/site";

// ---------------------------------------------------------------------------
// Project ids
// ---------------------------------------------------------------------------

/**
 * A project's id: "proj_" and ten lowercase letters and digits, made by the
 * store and by nothing else (the ids of the site model have no project kind, so
 * the store keeps its own prefix; the random part comes from `newId`). The
 * pattern is exact, so an id a person or a request makes up (`..`, a separator,
 * an absolute path, an empty or very long id) is refused before any path is
 * built from it.
 */
export const projectIdSchema = z
  .string()
  .regex(/^proj_[a-z0-9]{10}$/u)
  .brand<"ProjectId">();
export type ProjectId = z.infer<typeof projectIdSchema>;

export const isProjectId = (value: unknown): value is ProjectId =>
  projectIdSchema.safeParse(value).success;

// ---------------------------------------------------------------------------
// What the store's own records hold (the file store writes them as JSON)
// ---------------------------------------------------------------------------

/** The format of the store's own records. A record of a later format is refused, never read as damage. */
export const storeFormat = 1;

/**
 * `project.json`: what describes a project apart from its site. `name` is a
 * copy of the site's name, for listing projects without opening every site; the
 * site is the source of truth, and the store brings the copy back in line when
 * they differ. `settings` is empty in v0.
 */
export const projectRecordSchema = z.strictObject({
  format: z.literal(storeFormat),
  id: projectIdSchema,
  name: siteSchema.shape.name,
  createdAt: isoTimeSchema,
  settings: z.strictObject({}),
});
export type ProjectRecord = z.infer<typeof projectRecordSchema>;

/**
 * `site.json`: the current site, with the id of the last transaction in the log
 * that it includes (`null` before the first), so that on opening it can be
 * checked against the log and brought forward. `site` is read on its own, after
 * any migration, with `parseSite`.
 */
export const siteRecordSchema = z.strictObject({
  format: z.literal(storeFormat),
  after: transactionIdSchema.nullable(),
  site: z.unknown(),
});

// ---------------------------------------------------------------------------
// Migrations
// ---------------------------------------------------------------------------

/**
 * Turns a site saved at one `schemaVersion` into the next one. It is given the
 * value as read from disk (plain data) and returns the value at the next
 * version, which is read with `parseSite` once the last migration has run.
 */
export type SiteMigration = (site: Readonly<Record<string, unknown>>) => unknown;

/** Migrations keyed by the `schemaVersion` each one upgrades from. */
export type SiteMigrations = Readonly<Partial<Record<number, SiteMigration>>>;

// ---------------------------------------------------------------------------
// Errors and notices
// ---------------------------------------------------------------------------

export type StoreErrorCode =
  /** No project has that id, or the id is not one the store makes. */
  | "unknown-project"
  /** The project has no saved version with that id, or the id is not one. */
  | "unknown-version"
  /**
   * What is saved for the project cannot be read as a project: its site is
   * damaged. (A description that can't be read never gives this: it is
   * rebuilt from the site.)
   */
  | "damaged-project"
  /** A saved version cannot be read as one. */
  | "damaged-version"
  /** Something saved, a change to save or a picture to add (in bytes or in pixels) is larger than the store's limit for it. */
  | "too-large"
  /** Saved by a newer builder than this one: refused, never downgraded. */
  | "newer-format"
  /** The project's history of changes has reached its limit; nothing is cut from it. */
  | "history-full"
  /** The history refused the change: `transaction` is its error, passed on whole. */
  | "refused"
  /** No picture with that hash is in the project's site or its history, or the text is not a hash. */
  | "unknown-picture"
  /** Not a picture, or a picture in a format the store does not take (decided from its bytes). */
  | "unsupported-picture"
  /**
   * A picture being added is damaged or cut short; or the copy kept of a
   * picture the site has is missing or damaged (reading it, or starting a new
   * project from a version that has it).
   */
  | "damaged-picture"
  /** Reading or writing the store's storage failed. */
  | "storage-failed"
  /** Something unexpected in the builder. */
  | "fault";

export interface StoreError {
  code: StoreErrorCode;
  /** For the person: what happened, then what to do. No ids, paths or system words. */
  message: string;
  /**
   * For `refused`: the history's own error, whole (its `problems` list is
   * complete; a route cuts it to a sensible number and says how many more).
   */
  transaction?: TransactionError;
  /** For the server's log only, never sent to a person: the system's own words for what failed. */
  detail?: string;
}

export type StoreNoticeCode =
  /** A change that was never confirmed (the builder stopped half-way) was set aside, kept for inspection. */
  | "change-set-aside"
  /** The history was damaged and was set aside; changes before now can't be undone. */
  | "history-reset"
  /** The history is nearing its limit. */
  | "history-long"
  /** Some saved versions could not be read and are not listed. */
  | "version-unreadable";

/** Something the person should know, though what they asked for worked. */
export interface StoreNotice {
  code: StoreNoticeCode;
  message: string;
}

// ---------------------------------------------------------------------------
// What the store gives back
// ---------------------------------------------------------------------------

/** A project in the list of projects. */
export type ProjectSummary =
  | { id: ProjectId; state: "ready"; name: string; createdAt: string }
  /**
   * A project the list can't describe: its description is from a newer
   * builder, or its description can't be used and opening the project to
   * rebuild it failed (its site is damaged, too large or from a newer builder,
   * or it couldn't be read just now). A project whose description reads is
   * listed as ready from it alone, even when its site is damaged; opening it
   * then refuses it with the reason. It can still be deleted, and its versions
   * listed. Anything in the projects folder that is not a folder is not a
   * project, and is not listed.
   */
  | { id: ProjectId; state: "damaged"; message: string };

/** A project opened: its site as it is now, and what undo and redo would do. */
export interface ProjectView {
  id: ProjectId;
  name: string;
  createdAt: string;
  site: Site;
  cursor: HistoryCursor;
  /** What happened when it was opened (a change set aside, a history reset) and whether the history is nearly full. */
  notices: StoreNotice[];
}

/** The outcome of a change, an undo, a redo or a version brought back. */
export interface ChangeResult {
  site: Site;
  /** As appended to the history. */
  transaction: Transaction;
  cursor: HistoryCursor;
  notices: StoreNotice[];
}

export interface VersionSummary {
  id: VersionId;
  name: string;
  at: string;
}

export interface VersionList {
  /** Newest first. */
  versions: VersionSummary[];
  notices: StoreNotice[];
}

// ---------------------------------------------------------------------------
// What the store is given
// ---------------------------------------------------------------------------

/** A new project starts from a site the caller made (`createEmptySite`, or a saved version's site). */
export interface NewProject {
  site: Site;
}

/**
 * A change to apply: everything `applyTransaction` takes except the id and the
 * time, which the store makes (an id the log does not hold, and the clock it
 * was given). `final` is passed through as the caller gives it: only the owner's
 * word may set it, and the store never sets it itself.
 */
export type ChangeInput = Omit<TransactionInput, "id" | "at">;

/** A version to save: the person's name for it. */
export interface NewVersion {
  name: string;
}

/** Bringing a version back: `final` when the owner confirmed it can't be undone. */
export interface RestoreInput {
  final?: true;
}

/**
 * A picture to add: its bytes exactly as uploaded, and the name the person's
 * file had (shown to them; tidied to fit, never used to decide anything). The
 * store checks `bytes.byteLength` against its limit before anything else and
 * never copies the bytes; a caller reading a request body checks the size too,
 * before and while reading it, so the picture is never held twice.
 */
export interface NewPicture {
  bytes: Uint8Array;
  name: string;
}

/** A picture added: the change, as for any other, and the picture as the site now holds it. */
export interface PictureAdded extends ChangeResult {
  asset: Asset;
}

/** A picture's file, read back: byte for byte what was uploaded, and the type decided from it then. */
export interface PictureFile {
  hash: string;
  type: AssetType;
  /** The size of `data`, in bytes. */
  bytes: number;
  data: Uint8Array;
}

// ---------------------------------------------------------------------------
// The interface
// ---------------------------------------------------------------------------

/**
 * Where projects are kept. Ids arrive as plain text (from a request) and are
 * checked before anything is looked up. Every method resolves; none rejects.
 */
export interface ProjectStore {
  /**
   * Every project, newest first, from each one's description; a project whose
   * description can't be used is opened, and its description rebuilt from its
   * site (listed as damaged only when that fails too).
   */
  listProjects(): Promise<Result<ProjectSummary[], StoreError>>;
  /**
   * A new project holding `site`, with an empty history. No picture files come
   * with it: a site whose pictures should come along (a saved version's) is
   * started with `createProjectFromVersion`.
   */
  createProject(input: NewProject): Promise<Result<ProjectView, StoreError>>;
  /**
   * A new project holding a saved version's site, with an empty history, and
   * a copy of the file of every picture that site has. Refused, with nothing
   * made, when one of those files is missing or damaged. Works on a project
   * whose site is damaged.
   */
  createProjectFromVersion(
    projectId: string,
    versionId: string,
  ): Promise<Result<ProjectView, StoreError>>;
  /** A project as it is now: brought forward after an unfinished write, or migrated, as needed. */
  readProject(projectId: string): Promise<Result<ProjectView, StoreError>>;
  /** Takes the project out of the list. The file store keeps it in a trash folder; nothing is destroyed. */
  deleteProject(projectId: string): Promise<Result<{ id: ProjectId }, StoreError>>;
  /**
   * Applies a change (`applyTransaction`) and records it; on a refusal nothing
   * is written. A change that adds a picture (`addAsset`) is refused: pictures
   * come in through `addPicture` only.
   */
  applyTransaction(
    projectId: string,
    change: ChangeInput,
  ): Promise<Result<ChangeResult, StoreError>>;
  /** Undoes the last change in effect (`undo`) and records the undo. */
  undo(projectId: string): Promise<Result<ChangeResult, StoreError>>;
  /** Redoes the last undo (`redo`) and records the redo. */
  redo(projectId: string): Promise<Result<ChangeResult, StoreError>>;
  /** What undo and redo would do next, worked out from the history alone. */
  historyCursor(projectId: string): Promise<Result<HistoryCursor, StoreError>>;
  /** The project's saved versions, newest first. Works on a project whose site is damaged. */
  listVersions(projectId: string): Promise<Result<VersionList, StoreError>>;
  /** One saved version, whole. Works on a project whose site is damaged. */
  readVersion(projectId: string, versionId: string): Promise<Result<Version, StoreError>>;
  /** Saves the site as it is now under a name (`createVersion`). Never refused because the site has problems. */
  createVersion(projectId: string, input: NewVersion): Promise<Result<VersionSummary, StoreError>>;
  /** Brings a saved version back, as a transaction in the history (`restoreVersion`). */
  restoreVersion(
    projectId: string,
    versionId: string,
    input?: RestoreInput,
  ): Promise<Result<ChangeResult, StoreError>>;
  /**
   * Adds a picture from its bytes: its type and size are read from its
   * content, its file is stored once per hash, and then a transaction with one
   * `addAsset` operation is recorded like any other change (undo takes the
   * picture out of the site; its file stays). Refused, writing nothing, when it
   * is not a picture the store takes, is damaged or cut short, or is over a
   * limit in bytes or in pixels.
   */
  addPicture(projectId: string, input: NewPicture): Promise<Result<PictureAdded, StoreError>>;
  /**
   * A picture's file, by its hash: one of the pictures in the project's site
   * or in its history's operations (so also one taken out, which undo or redo
   * can bring back). The file's place is worked out from the picture the
   * project holds, never from the text given. A picture whose file is missing
   * or not what was uploaded is `damaged-picture`.
   */
  readPicture(projectId: string, hash: string): Promise<Result<PictureFile, StoreError>>;
}
