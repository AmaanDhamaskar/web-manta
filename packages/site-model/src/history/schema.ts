// What the history stores (docs/site-model.md, "Transactions and history"): the
// transactions, in a log that is only ever appended to, and the versions, each a
// whole site with a name. Everything here is plain data that survives a JSON
// round trip, read back through the guarded readers (`parseTransaction`,
// `parseVersion`), so what M1-T04 writes to disk is exactly what these functions
// returned, and what it reads is checked like everything else the package accepts.

import * as z from "zod";

import { transactionIdSchema, versionIdSchema } from "../ids";
import { opSchema, actorSchema } from "../ops/schema";
import { field } from "../schema/labels";
import { readExactly, type Problem } from "../schema/problems";
import { fail, ok, type Result } from "../schema/result";
import { siteSchema } from "../schema/site";

/** Bounds for what the history holds, so a runaway reply cannot make an unbounded log. */
export const historyLimits = {
  /**
   * Operations in one transaction, and in its inverse. The largest transactions
   * this package makes are well under it: bringing back a version of the largest
   * site (about 5,000 operations at most), a build of 30 pages of 40 sections.
   */
  ops: 10_000,
  /** A transaction's label: "Changed the heading". */
  label: 120,
  /** An AI turn's summary of what changed and why. */
  summary: 2_000,
  /** The harness's id for an AI run. */
  runId: 64,
  /** A version's name. */
  versionName: 80,
} as const;

const daysIn = (year: number, month: number): number =>
  month === 2
    ? year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
      ? 29
      : 28
    : [4, 6, 9, 11].includes(month)
      ? 30
      : 31;

/** Whether text in the shape `isoTimeSchema` takes names a real date and time (by arithmetic: no clock). */
function isRealTime(text: string): boolean {
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/u.exec(text);
  if (parts === null) return false;
  const [year, month, day, hour, minute, second] = parts.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysIn(year, month) &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59
  );
}

/**
 * A time, as `Date.prototype.toISOString()` writes it: UTC, to the second or a
 * fraction of it ("2026-11-30T09:15:00.000Z"), and a real date and time (no
 * thirteenth month, no 30 February, no 24:00). The caller passes the time in;
 * nothing here reads a clock.
 */
export const isoTimeSchema = field(
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/u)
    .refine(isRealTime, {
      message: "The time isn't a real date and time. Give the time it happened.",
    }),
  { label: "Time", help: "When this happened." },
);

/** Text that is not empty and not all spaces, up to `max` characters. */
const words = (max: number, label: string, help: string) =>
  field(z.string().min(1).max(max).regex(/\S/u), { label, help });

const labelSchema = words(
  historyLimits.label,
  "Description",
  "What this change did, in a few words, as the history shows it.",
);
const summarySchema = field(z.string().max(historyLimits.summary), {
  label: "Summary",
  help: "What the AI changed and why, in plain words.",
});
const runIdSchema = field(
  z
    .string()
    .min(1)
    .max(historyLimits.runId)
    .regex(/^[A-Za-z0-9_-]+$/u),
  { label: "Run", help: "Which AI run made this change." },
);
const opsSchema = field(z.array(opSchema).max(historyLimits.ops), {
  label: "Changes",
  help: "The changes this step made, in order.",
});

/**
 * What a transaction is.
 * - `change`: an owner's action or an AI turn (a build, stopped or not, included).
 * - `undo`: replays the inverse of the transaction it undoes.
 * - `redo`: replays the inverse of the undo it undoes.
 * - `restore`: brings back a version.
 * Each kind has exactly its own fields (`transactionSchema`).
 */
export const transactionKindSchema = z.enum(["change", "undo", "redo", "restore"]);
export type TransactionKind = z.infer<typeof transactionKindSchema>;

/** Present only when true: the site it started from, or the site it gave, had problems. */
const problemsFlags = {
  /**
   * The site it started from already had problems (it was read from disk that
   * way, or the blocks changed): its undo brings that site back, problems and
   * all.
   */
  startedWithProblems: z.literal(true).exactOptional(),
  /** The site it gave has problems (the ones it started with, or fewer). */
  endsWithProblems: z.literal(true).exactOptional(),
};

/** Present only when true: the owner was told it can't be undone, and made it anyway. Undo stops at it. */
const finalFlag = { final: z.literal(true).exactOptional() };

const common = {
  id: transactionIdSchema,
  at: isoTimeSchema,
  label: labelSchema,
  ...problemsFlags,
  ops: opsSchema,
  inverse: opsSchema,
};

/**
 * `final` only where this package makes it: the owner's, on a site that
 * started with problems.
 */
const finalOnlyFromProblems = (value: {
  final?: true;
  actor: string;
  startedWithProblems?: true;
}) => value.final !== true || (value.actor === "owner" && value.startedWithProblems === true);
const finalMisplaced = {
  message: "Only the owner's change on a site with problems can be one that can't be undone.",
  path: ["final"],
};

/** An owner's action or an AI turn (a build, stopped or not, included). */
const changeSchema = z
  .strictObject({
    ...common,
    kind: z.literal("change"),
    actor: actorSchema,
    summary: summarySchema.exactOptional(),
    runId: runIdSchema.exactOptional(),
    ...finalFlag,
  })
  .refine(finalOnlyFromProblems, finalMisplaced);
/** An undo (it replays the inverse of the transaction it undoes) or a redo (of the undo it undoes): the owner's. */
const replaySchema = (kind: "undo" | "redo") =>
  z.strictObject({
    ...common,
    kind: z.literal(kind),
    actor: z.literal("owner"),
    undoes: transactionIdSchema,
  });
/** A version brought back: the owner's. */
const restoreSchema = z
  .strictObject({
    ...common,
    kind: z.literal("restore"),
    actor: z.literal("owner"),
    versionId: versionIdSchema,
    ...finalFlag,
  })
  .refine(finalOnlyFromProblems, finalMisplaced);

/**
 * One stored transaction: one owner action, one AI turn, one undo or redo, or
 * one version brought back, each kind with exactly its own fields. `ops` are
 * the operations as applied, in order (an owner's edits followed each by the
 * `confirmFact` operations for the details to check it cleared); `inverse`
 * gives back the site before, applied in order to the site after.
 */
export const transactionSchema = z.discriminatedUnion("kind", [
  changeSchema,
  replaySchema("undo"),
  replaySchema("redo"),
  restoreSchema,
]);
export type Transaction = z.infer<typeof transactionSchema>;

/**
 * What describes a new transaction, beside its operations: its id and time (the
 * caller passes both in) and its label; for an AI turn a summary and the run's
 * id; `final` when the owner was told the change can't be undone and confirmed it.
 */
export const transactionMetaSchema = z.strictObject({
  id: transactionIdSchema,
  at: isoTimeSchema,
  label: labelSchema,
  summary: summarySchema.exactOptional(),
  runId: runIdSchema.exactOptional(),
  ...finalFlag,
});
export type TransactionMeta = z.infer<typeof transactionMetaSchema>;

/** The id and time of a transaction the history makes itself: an undo or a redo. */
export const stampSchema = z.strictObject({
  id: transactionIdSchema,
  at: isoTimeSchema,
});
export type Stamp = z.infer<typeof stampSchema>;

/** The id and time of a version brought back, and `final` when the owner confirmed it can't be undone. */
export const restoreStampSchema = z.strictObject({
  id: transactionIdSchema,
  at: isoTimeSchema,
  ...finalFlag,
});
export type RestoreStamp = z.infer<typeof restoreStampSchema>;

/** What a new transaction is made from: who, its description, and its operations (any values: each is read). */
export interface TransactionInput extends TransactionMeta {
  actor: z.infer<typeof actorSchema>;
  ops: readonly unknown[];
}

const versionNameLabel = "Version name";
const versionNameHelp = "A name for this version, so you can find it again.";

/**
 * Characters that are not shown as themselves: control characters (C0 and C1),
 * the marks that change the direction of text (which can make a name read as
 * something else) and the line and paragraph separators. The same set the app's
 * store takes out of a picture's name; accents, emoji joiners and the letters of
 * every script are not among them.
 */
// eslint-disable-next-line no-control-regex -- control characters are what is looked for
const hiddenCharacter = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/u;

/**
 * A new version's name, as the owner gives it: "Before the launch". A name with a
 * character that is not shown as itself (`hiddenCharacter`) is refused, so no
 * version is saved under a name that reads as something else. Only a name being
 * given is held to that: a version already saved is read with
 * `storedVersionNameSchema`, so none becomes unreadable.
 */
export const versionNameSchema = field(
  z
    .string()
    .min(1)
    .max(historyLimits.versionName)
    .regex(/\S/u)
    .refine((name) => !hiddenCharacter.test(name), {
      message: `“${versionNameLabel}” holds a hidden character, such as a line break or a mark that turns text the other way. Type the name again without it.`,
    }),
  { label: versionNameLabel, help: versionNameHelp },
);

/**
 * A saved version's name, read back as it was stored: not refused for a hidden
 * character, since a version saved before new names were held to that must stay
 * readable.
 */
const storedVersionNameSchema = words(historyLimits.versionName, versionNameLabel, versionNameHelp);

/**
 * A named version: the whole site as it was, with the name the owner gave it and
 * when it was saved.
 */
export const versionSchema = z.strictObject({
  id: versionIdSchema,
  name: storedVersionNameSchema,
  at: isoTimeSchema,
  site: siteSchema,
});
export type Version = z.infer<typeof versionSchema>;

/** What a new version is made with, beside the site: its id, name and time. */
export const versionMetaSchema = z.strictObject({
  id: versionIdSchema,
  name: versionNameSchema,
  at: isoTimeSchema,
});
export type VersionMeta = z.infer<typeof versionMetaSchema>;

/**
 * Reads a stored transaction (a line of the log M1-T04 keeps) into a private
 * copy, or gives its problems in plain language. Never throws.
 */
export function parseTransaction(value: unknown): Result<Transaction, Problem[]> {
  const read = readExactly(transactionSchema, value, "change", "open");
  return read.ok ? ok(read.value.read as Transaction) : fail(read.error);
}

/**
 * Reads a stored version into a private copy, or gives its problems in plain
 * language. Its site is read as `parseSite` reads one: shaped like a site, not
 * yet checked against the blocks (`restoreVersion` does that). Never throws.
 */
export function parseVersion(value: unknown): Result<Version, Problem[]> {
  const read = readExactly(versionSchema, value, "site", "open");
  return read.ok ? ok(read.value.read as Version) : fail(read.error);
}
