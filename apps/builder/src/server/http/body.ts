// Reading a request's body with a limit, before anything is parsed: a declared
// `Content-Length` over the limit is refused without reading a byte; a body with
// no declared length, or more than it declared, is counted as it arrives and cut
// off at the limit. The bytes arrive into one buffer, grown as needed and never
// past the limit, so a picture is held once. On a route whose body may be left
// out, a body with no type is taken only when it is empty, so one that declares
// a length other than 0 is refused before its size is weighed
// (docs/architecture.md, "The project API": Limits).

import { parseWith, type Subject } from "@builder/site-model";
import type * as z from "zod";

import { invalidRequest, type ApiError } from "./errors";
import { routeMessages } from "./messages";

const KiB = 1024;
const MiB = 1024 * KiB;

/**
 * The body limits, in bytes.
 * - `change`: a posted transaction. A change can't leave a site larger than
 *   the store's 8 MiB, and what an owner's change carries is what it adds, so
 *   its JSON fits in the same size; a larger one is refused before it is read.
 * - `small`: every other JSON body (a new site's brief and look, a version's
 *   name, bringing a version back): a few kilobytes at most.
 * The picture route's limit is the store's own `storeLimits.pictureBytes`.
 */
export const bodyLimits = {
  change: 8 * MiB,
  small: 64 * KiB,
} as const;

export type BodyRead =
  { ok: true; bytes: Uint8Array } | { ok: false; reason: "too-large" | "unreadable" };

/** The declared length: a whole number of bytes, `undefined` when none is declared, `null` when it can't be read. */
function declaredLength(headers: Headers): number | undefined | null {
  const text = headers.get("content-length");
  if (text === null) return undefined;
  if (!/^\d{1,15}$/u.test(text.trim())) return null;
  return Number(text.trim());
}

/** Stops a body nobody will read, so the connection doesn't wait on it (best effort). */
async function drop(request: Request): Promise<void> {
  if (request.body !== null && !request.bodyUsed) {
    await request.body.cancel().catch(() => undefined);
  }
}

/**
 * Whether a body with no declared length is empty, reading only until its
 * first byte arrives; the rest is never read.
 */
async function isEmpty(request: Request): Promise<boolean | "unreadable"> {
  if (request.body === null) return true;
  const reader = request.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return true;
      if (value.byteLength > 0) {
        await reader.cancel().catch(() => undefined);
        return false;
      }
    }
  } catch {
    // The connection was cut, or the body could not be read.
    return "unreadable";
  } finally {
    reader.releaseLock();
  }
}

/**
 * The body's bytes, at most `limit` of them: refused as `too-large` when its
 * declared length is over the limit (without reading it) or when more than the
 * limit arrives (reading stops there).
 */
export async function readBody(request: Request, limit: number): Promise<BodyRead> {
  const declared = declaredLength(request.headers);
  if (declared === null) {
    await drop(request);
    return { ok: false, reason: "unreadable" };
  }
  if (declared !== undefined && declared > limit) {
    await drop(request);
    return { ok: false, reason: "too-large" };
  }
  if (request.body === null) return { ok: true, bytes: new Uint8Array(0) };

  // One buffer: the declared size, or a small start doubled as needed, never past the limit.
  let buffer = new Uint8Array(Math.min(limit, declared ?? 64 * KiB));
  let size = 0;
  const reader = request.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > limit) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too-large" };
      }
      if (size + value.byteLength > buffer.byteLength) {
        let capacity = Math.max(buffer.byteLength, 1);
        while (capacity < size + value.byteLength) capacity *= 2;
        const grown = new Uint8Array(Math.min(capacity, limit));
        grown.set(buffer.subarray(0, size));
        buffer = grown;
      }
      buffer.set(value, size);
      size += value.byteLength;
    }
  } catch {
    // The connection was cut, or the body could not be read.
    return { ok: false, reason: "unreadable" };
  } finally {
    reader.releaseLock();
  }
  return { ok: true, bytes: size === buffer.byteLength ? buffer : buffer.subarray(0, size) };
}

/** Whether the request says its body is JSON (`application/json`, in UTF-8 if it names a charset). */
export function saysJson(headers: Headers): boolean {
  const type = headers.get("content-type");
  if (type === null) return false;
  const [media = "", ...parameters] = type.split(";").map((part) => part.trim().toLowerCase());
  if (media !== "application/json") return false;
  return parameters.every((parameter) => {
    const [name, value] = parameter.split("=").map((part) => part.trim());
    return name !== "charset" || value === "utf-8" || value === '"utf-8"';
  });
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

export type JsonRead<T> = { ok: true; value: T } | { ok: false; error: ApiError };

export interface JsonBodyOptions {
  /** The body limit, in bytes. */
  limit: number;
  /** What a body over the limit is told. */
  tooLarge: string;
  /** Whether the body may be left out (an empty body reads as `{}`). */
  optional?: boolean;
  /** What the body describes, for a message that can't name a field ("Something in this site…"). */
  subject: Subject;
}

/**
 * A JSON body read with its limit, then checked against `schema` with the
 * site model's `parseWith` (problems in plain words, naming the field). A body
 * that is not said to be JSON is refused before it is read, so a plain web
 * form can't post here; a route whose body may be left out takes an empty one
 * without a type, and nothing else without a type: a declared length other
 * than 0 is refused before a byte is read, and a body with none declared is
 * read only until its first byte. A JSON body that is empty (`Content-Length:
 * 0` with the type) reads as `{}` where the body may be left out, and is
 * refused as unreadable elsewhere.
 */
export async function readJsonBody<T extends z.ZodType>(
  request: Request,
  schema: T,
  options: JsonBodyOptions,
): Promise<JsonRead<z.output<T>>> {
  const json = saysJson(request.headers);
  const hasType = request.headers.get("content-type") !== null;
  const unsupported: JsonRead<z.output<T>> = {
    ok: false,
    error: { code: "unsupported-content", message: routeMessages.unsupportedContent },
  };
  if (!json && (hasType || options.optional !== true)) {
    await drop(request);
    return unsupported;
  }
  if (!json) {
    // No type, on a route whose body may be left out: only an empty body is
    // taken. A declared length other than 0 says it isn't empty, so it is
    // refused unread (a large one too: it isn't JSON, whatever its size); with
    // none declared, reading stops at the first byte.
    const declared = declaredLength(request.headers);
    if (declared !== undefined && declared !== null && declared > 0) {
      await drop(request);
      return unsupported;
    }
    if (declared === undefined) {
      const empty = await isEmpty(request);
      if (empty === "unreadable") {
        return {
          ok: false,
          error: { code: "unreadable-request", message: routeMessages.unreadable },
        };
      }
      return empty ? checked(schema, {}, options.subject) : unsupported;
    }
  }
  const read = await readBody(request, options.limit);
  if (!read.ok) {
    return {
      ok: false,
      error:
        read.reason === "too-large"
          ? { code: "too-large", message: options.tooLarge }
          : { code: "unreadable-request", message: routeMessages.unreadable },
    };
  }
  // With no type, only an empty body is taken (a route whose body may be left
  // out): bytes without a type are never read as JSON.
  if (!json && read.bytes.byteLength > 0) {
    return {
      ok: false,
      error: { code: "unsupported-content", message: routeMessages.unsupportedContent },
    };
  }
  let value: unknown = {};
  if (read.bytes.byteLength > 0 || options.optional !== true) {
    try {
      value = JSON.parse(utf8.decode(read.bytes)) as unknown;
    } catch {
      return {
        ok: false,
        error: { code: "unreadable-request", message: routeMessages.unreadable },
      };
    }
  }
  return checked(schema, value, options.subject);
}

/** A value checked against `schema` with `parseWith`, or `invalid-request` with its problems. */
export function checked<T extends z.ZodType>(
  schema: T,
  value: unknown,
  subject: Subject,
): JsonRead<z.output<T>> {
  const parsed = parseWith(schema, value, subject);
  if (parsed.ok) return { ok: true, value: parsed.value };
  return { ok: false, error: invalidRequest(parsed.error, routeMessages.invalid) };
}
