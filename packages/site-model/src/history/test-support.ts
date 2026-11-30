// Helpers for the history's tests. They import nothing from a test runner, so
// they are ordinary package files; nothing outside the tests uses them.

import type { TransactionId, VersionId } from "../ids";
import type { Actor } from "../ops/schema";
import type { Stamp, TransactionInput } from "./schema";

/** An id and a time for the `n`th transaction of a test. */
export const stampOf = (n: number): Stamp => ({
  id: `tx_t${n}` as TransactionId,
  at: `2026-11-30T10:00:${String(n % 60).padStart(2, "0")}.000Z`,
});

/** A transaction to apply: the `n`th, by `actor`, with `ops`. */
export const inputOf = (
  n: number,
  actor: Actor,
  ops: readonly unknown[],
  label = `Change ${n}`,
): TransactionInput => ({ ...stampOf(n), actor, label, ops });

/** What describes a version. */
export const versionMeta = (n: number, name = `Version ${n}`) => ({
  id: `ver_t${n}` as VersionId,
  name,
  at: `2026-11-30T11:00:${String(n % 60).padStart(2, "0")}.000Z`,
});

/** A copy through JSON, as a value read from disk or a request would be. */
export const viaJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
