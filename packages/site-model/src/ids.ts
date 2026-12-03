// Ids for the nodes of a site, and the temporary references the AI uses instead.
//
// An id is a prefix naming its kind, an underscore and a short part of lowercase
// letters and digits: "pg_k3x9q2m7ab". Nothing here reaches for randomness on its
// own: every function that makes an id takes a `RandomSource`, so applying an
// operation stays pure and a test can make the same ids every time. The app
// passes `systemRandom` (or a stronger source) at the outermost call.

import * as z from "zod";

import type { Path } from "./schema/path";
import { fail, ok, type Result } from "./schema/result";
import { copyPlain } from "./schema/same-value";

/** The kinds of id, and the prefix each one starts with. */
export const idPrefixes = {
  site: "site",
  page: "pg",
  section: "sec",
  asset: "ast",
  fact: "fact",
  transaction: "tx",
  version: "ver",
} as const;

export type IdKind = keyof typeof idPrefixes;

/** Length of the random part of an id this package makes. */
export const generatedIdLength = 10;

/** The part after the prefix: lowercase letters and digits. Readable ids ("pg_menu") pass too. */
const idBody = "[a-z0-9]{1,32}";

const idPattern = (kind: IdKind) => new RegExp(`^${idPrefixes[kind]}_${idBody}$`, "u");

export const siteIdSchema = z.string().regex(idPattern("site")).brand<"SiteId">();
export const pageIdSchema = z.string().regex(idPattern("page")).brand<"PageId">();
export const sectionIdSchema = z.string().regex(idPattern("section")).brand<"SectionId">();
export const assetIdSchema = z.string().regex(idPattern("asset")).brand<"AssetId">();
export const factIdSchema = z.string().regex(idPattern("fact")).brand<"FactId">();
export const transactionIdSchema = z
  .string()
  .regex(idPattern("transaction"))
  .brand<"TransactionId">();
export const versionIdSchema = z.string().regex(idPattern("version")).brand<"VersionId">();

export type SiteId = z.infer<typeof siteIdSchema>;
export type PageId = z.infer<typeof pageIdSchema>;
export type SectionId = z.infer<typeof sectionIdSchema>;
export type AssetId = z.infer<typeof assetIdSchema>;
export type FactId = z.infer<typeof factIdSchema>;
export type TransactionId = z.infer<typeof transactionIdSchema>;
export type VersionId = z.infer<typeof versionIdSchema>;

/** The schema for each kind of id. */
export const idSchemas = {
  site: siteIdSchema,
  page: pageIdSchema,
  section: sectionIdSchema,
  asset: assetIdSchema,
  fact: factIdSchema,
  transaction: transactionIdSchema,
  version: versionIdSchema,
} as const;

/** The id type of one kind: `IdOf<"page">` is `PageId`. */
export type IdOf<K extends IdKind> = z.infer<(typeof idSchemas)[K]>;

/** Any id of any kind. */
export type AnyId = IdOf<IdKind>;

/** Whether `value` is an id of the given kind. */
export function isIdOf<K extends IdKind>(kind: K, value: unknown): value is IdOf<K> {
  return idSchemas[kind].safeParse(value).success;
}

export const isSiteId = (value: unknown): value is SiteId => isIdOf("site", value);
export const isPageId = (value: unknown): value is PageId => isIdOf("page", value);
export const isSectionId = (value: unknown): value is SectionId => isIdOf("section", value);
export const isAssetId = (value: unknown): value is AssetId => isIdOf("asset", value);
export const isFactId = (value: unknown): value is FactId => isIdOf("fact", value);

const kinds = Object.keys(idPrefixes) as IdKind[];

/** The kind of an id, or undefined for anything that is not one. */
export function kindOfId(value: unknown): IdKind | undefined {
  return kinds.find((kind) => isIdOf(kind, value));
}

// ---------------------------------------------------------------------------
// Random sources
// ---------------------------------------------------------------------------

/** Returns a number in [0, 1) each time it is called, like `Math.random`. */
export type RandomSource = () => number;

/** The platform's `Math.random`, for the outermost caller to pass in. Never used by default. */
export const systemRandom: RandomSource = () => Math.random();

/**
 * A deterministic source (mulberry32) for tests and for replaying a run: the
 * same seed gives the same numbers, in Node and in the browser.
 */
export function seededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";

function randomBody(random: RandomSource): string {
  let body = "";
  for (let index = 0; index < generatedIdLength; index += 1) {
    const roll = random();
    if (!(roll >= 0 && roll < 1)) {
      throw new RangeError(`A random source returned ${roll}; it must return a number in [0, 1).`);
    }
    body += alphabet[Math.floor(roll * alphabet.length)];
  }
  return body;
}

/** Anything that can say whether an id is already in use: a Set, or a site's id index. */
export interface TakenIds {
  has(id: string): boolean;
}

const maxAttempts = 50;

/**
 * A new id of the given kind. When `taken` is given, the id is not one of them.
 *
 * With 36^10 possible random parts, two ids in a site of ten thousand nodes
 * coincide with a chance near one in a hundred million; `taken` removes even that
 * for the ids the caller knows, and the site's invariants reject a duplicate.
 */
export function newId<K extends IdKind>(kind: K, random: RandomSource, taken?: TakenIds): IdOf<K> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = `${idPrefixes[kind]}_${randomBody(random)}`;
    if (!taken?.has(candidate)) return idSchemas[kind].parse(candidate) as IdOf<K>;
  }
  throw new Error(
    `No unused ${kind} id after ${maxAttempts} attempts; the random source keeps repeating itself.`,
  );
}

// ---------------------------------------------------------------------------
// Temporary references
// ---------------------------------------------------------------------------

/**
 * A temporary reference, written by the AI where a new node's id would go:
 * "ref:" and a short name of lowercase letters, digits and hyphens. An id never
 * contains a colon, so a reference can never be mistaken for one.
 */
export const tempRefSchema = z.string().regex(/^ref:[a-z0-9][a-z0-9-]{0,47}$/u);
export type TempRef = z.infer<typeof tempRefSchema>;

export const isTempRef = (value: unknown): value is TempRef =>
  tempRefSchema.safeParse(value).success;

/** Any string that starts with "ref:" is read as an attempt at a reference. */
const looksLikeRef = /^ref:/u;

/**
 * How deeply `resolve` follows nested lists and objects. An operation from the
 * AI is far shallower (a path inside a section has at most 16 steps); anything
 * deeper is refused before it can exhaust the stack.
 */
export const maxResolveDepth = 64;

export type RefErrorCode =
  | "duplicate-ref"
  | "unknown-ref"
  | "malformed-ref"
  | "too-deep"
  /**
   * Something that is not plain data (a class instance, a date, a map, a function,
   * a sparse array, an own "__proto__" key): an operation is JSON.
   */
  | "not-plain"
  /** Reading the value threw (a getter or a proxy). */
  | "reading-failed";

export interface RefError {
  code: RefErrorCode;
  /** The reference as written ("" for `too-deep`, `not-plain` and `reading-failed`). */
  ref: string;
  /** Where it was found inside the value given to `resolve`; empty for `define`. */
  path: Path;
  /** For the AI's repair loop: what went wrong and what to write instead. */
  message: string;
}

/**
 * Maps the AI's temporary references to real ids for one run. `define` is called
 * when an operation creates a node with a reference in place of its id; `resolve`
 * replaces every reference inside a value (an operation, however deeply nested)
 * with its id. Real ids and other strings pass through untouched.
 */
export interface RefMapper {
  /** Assigns a new id of `kind` to `ref`. Fails if `ref` is malformed or already defined. */
  define<K extends IdKind>(ref: string, kind: K): Result<IdOf<K>, RefError>;
  /** The id assigned to `ref`, if any. */
  idFor(ref: string): AnyId | undefined;
  /**
   * A copy of `value` with every reference replaced by its id. Fails on the first
   * reference that is unknown or malformed, naming where it was, on a value nested
   * more than `maxResolveDepth` levels deep, on anything that is not plain data
   * (`not-plain`, with its path) and on a value that throws when read
   * (`reading-failed`). Never throws.
   */
  resolve(value: unknown): Result<unknown, RefError>;
  /** Every reference defined so far, in the order defined. */
  entries(): ReadonlyArray<readonly [TempRef, AnyId]>;
}

/**
 * A mapper for one run. New ids avoid `taken` (the site's existing ids) and one
 * another.
 */
export function createRefMapper(random: RandomSource, taken: TakenIds): RefMapper {
  const ids = new Map<TempRef, AnyId>();
  const issued = new Set<string>();
  const isTaken: TakenIds = { has: (id) => issued.has(id) || taken.has(id) };

  const malformed = (ref: string, path: Path): RefError => ({
    code: "malformed-ref",
    ref,
    path,
    message: `"${ref}" is not a valid reference. Write "ref:" followed by lowercase letters, digits and hyphens, such as "ref:about-page".`,
  });

  const tooDeep = (path: Path): RefError => ({
    code: "too-deep",
    ref: "",
    path: path.slice(0, maxResolveDepth),
    message: `This change nests lists and groups more than ${maxResolveDepth} levels deep. Write it with less nesting.`,
  });

  // Walks a private copy made by `copyPlain`: plain objects, plain arrays and
  // primitives only, none of whose reads can throw or answer differently.
  const resolveAt = (value: unknown, path: Path): Result<unknown, RefError> => {
    if (path.length > maxResolveDepth) return fail(tooDeep(path));
    if (typeof value === "string") {
      if (!looksLikeRef.test(value)) return ok(value);
      if (!isTempRef(value)) return fail(malformed(value, path));
      const id = ids.get(value);
      if (id === undefined) {
        return fail({
          code: "unknown-ref",
          ref: value,
          path,
          message: `"${value}" does not refer to anything added in this run. Add the page or section first, or use the id of one that exists.`,
        });
      }
      return ok(id);
    }
    if (Array.isArray(value)) {
      const copy: unknown[] = [];
      for (const [index, item] of value.entries()) {
        const resolved = resolveAt(item, [...path, index]);
        if (!resolved.ok) return resolved;
        copy.push(resolved.value);
      }
      return ok(copy);
    }
    if (isPlainObject(value)) {
      const copy: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value)) {
        const resolved = resolveAt(item, [...path, key]);
        if (!resolved.ok) return resolved;
        Object.defineProperty(copy, key, {
          value: resolved.value,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return ok(copy);
    }
    return ok(value);
  };

  return {
    define(ref, kind) {
      if (!isTempRef(ref)) return fail(malformed(ref, []));
      if (ids.has(ref)) {
        return fail({
          code: "duplicate-ref",
          ref,
          path: [],
          message: `"${ref}" is already used for something added earlier in this run. Give each new page or section its own reference.`,
        });
      }
      const id = newId(kind, random, isTaken);
      ids.set(ref, id);
      issued.add(id);
      return ok(id);
    },
    idFor: (ref) => (isTempRef(ref) ? ids.get(ref) : undefined),
    resolve(value) {
      // The value is read once, guarded, into a private copy (the readers' own
      // copier), and the copy is what is walked: a getter or proxy that throws, and
      // anything that is not plain data, give a plain error instead of an exception.
      let copy: ReturnType<typeof copyPlain>;
      try {
        copy = copyPlain(value);
      } catch {
        return fail({
          code: "reading-failed",
          ref: "",
          path: [],
          message:
            "Part of this change couldn't be read. Write it again as plain data: text, numbers, true or false, lists and groups.",
        });
      }
      if (!copy.ok) {
        const { kind, path } = copy.error;
        if (kind === "too-deep") return fail(tooDeep(path));
        return fail({
          code: "not-plain",
          ref: "",
          path,
          message:
            kind === "proto-key"
              ? 'Part of this change is named "__proto__", which can\'t be used. Give it another name.'
              : "Part of this change isn't plain data. Write it again using only text, numbers, true or false, lists and groups.",
        });
      }
      return resolveAt(copy.value, []);
    },
    entries: () => [...ids.entries()],
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
