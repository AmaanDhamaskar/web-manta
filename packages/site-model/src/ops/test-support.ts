// Helpers for the operations' tests. They import nothing from a test runner, so
// they are ordinary package files; nothing outside the tests uses them.

import type { BlockRegistry } from "../registry";
import { fail, ok, type Result } from "../schema/result";
import type { Site } from "../schema/site";
import { applyOp } from "./apply";
import type { OpError } from "./errors";
import type { Actor } from "./schema";
import type { Applied } from "./types";

/** Freezes a value and everything inside it, so a test that changes it fails loudly. */
export function freezeDeep<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) freezeDeep(inner);
  }
  return value;
}

/** Applies `ops` in order, stopping at the first that fails. */
export function applyAll(
  site: Site,
  ops: readonly unknown[],
  registry: BlockRegistry,
  actor: Actor = "owner",
): Result<Site, OpError> {
  let current = site;
  for (const op of ops) {
    const applied = applyOp(current, op, registry, actor);
    if (!applied.ok) return applied;
    current = applied.value.site;
  }
  return ok(current);
}

/** What applying an operation and then its inverse gave. */
export interface RoundTrip {
  applied: Applied;
  /** The site after the inverse was applied to the new site. */
  restored: Site;
}

/** Applies `op`, then its inverse (as JSON, as a stored change would hold it). */
export function roundTrip(
  site: Site,
  op: unknown,
  registry: BlockRegistry,
  actor: Actor = "owner",
): Result<RoundTrip, OpError> {
  const applied = applyOp(site, freezeDeep(op), registry, actor);
  if (!applied.ok) return applied;
  const stored = JSON.parse(JSON.stringify(applied.value.inverse)) as unknown[];
  const restored = applyAll(applied.value.site, stored, registry);
  if (!restored.ok) return fail(restored.error);
  return ok({ applied: applied.value, restored: restored.value });
}

/** Words the interface never uses with the owner (docs/ui-guidelines.md, section 9), and code words. */
const notForPeople = [
  "block",
  "component",
  "module",
  "variant",
  "asset",
  "alt",
  "route",
  "token",
  "tokens",
  "theme",
  "schema",
  "json",
  "id",
  "ids",
  "slug",
  "null",
  "undefined",
  "props",
  "property",
  "operation",
  "op",
  "header",
  "footer",
  "validate",
  "invalid",
  "error",
  "export",
  "revert",
  "index",
];

/**
 * Why `message` is not a sentence a first-time site owner could act on: it must
 * start with a capital or a quotation mark, end with a full stop, hold at least
 * two sentences (what happened, then what to do), and name no id, code word or
 * word the interface avoids. Empty when it is fine.
 */
export function plainSentenceProblems(message: string): string[] {
  const problems: string[] = [];
  if (!/^[A-Z“]/u.test(message)) problems.push("does not start a sentence");
  if (!message.endsWith(".")) problems.push("does not end with a full stop");
  const sentences = message.split(/[.!?](?:\s|$)/u).filter((part) => part.trim() !== "");
  if (sentences.length < 2) problems.push("does not say what happened and what to do");
  if (/\b(?:site|pg|sec|ast|fact|tx|ver)_[a-z0-9]+/u.test(message)) problems.push("names an id");
  if (/[{}[\]<>`]|[a-z][A-Z]/u.test(message)) problems.push("holds code");
  for (const word of message.toLowerCase().match(/[a-z]+/gu) ?? []) {
    if (notForPeople.includes(word)) problems.push(`uses the word "${word}"`);
  }
  return problems;
}
