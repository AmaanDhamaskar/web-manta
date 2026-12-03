// The one place every route handler under /api/projects runs through: the
// same-origin check, the answer in one shape, the log line for a failure, and
// the catch for anything thrown (a fault in the builder), answered with the
// plain "Something went wrong" error and logged without the request's content.

import type { Result, StoreError } from "@builder/site-model";

import { messages as storeMessages } from "../store/messages";
import { checkOrigin } from "../origin";
import { fromStoreError, statusOf, type ApiError, type ApiErrorBody } from "./errors";
import { routeMessages } from "./messages";

/** What a route's work comes to: a value to send, an error to send, or a response made already (a picture). */
export type Reply =
  | { kind: "value"; status: number; value: unknown }
  | { kind: "error"; error: ApiError; detail?: string; headers?: Record<string, string> }
  | { kind: "response"; response: Response };

export const value = (value: unknown, status = 200): Reply => ({ kind: "value", status, value });

export const failed = (error: ApiError, detail?: string): Reply =>
  detail === undefined ? { kind: "error", error } : { kind: "error", error, detail };

/** A store's result: its value as it is (notices and all), or its error without `detail`, which goes to the log. */
export function fromResult<T>(result: Result<T, StoreError>, status = 200): Reply {
  if (result.ok) return value(result.value, status);
  return failed(fromStoreError(result.error), result.error.detail);
}

/** Headers on every answer: nothing here is cached by a browser or anything between, and nothing is sniffed. */
const commonHeaders = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

export function errorResponse(error: ApiError, headers: Record<string, string> = {}): Response {
  const body: ApiErrorBody = { error };
  return Response.json(body, {
    status: statusOf[error.code],
    headers: { ...commonHeaders, ...headers },
  });
}

/**
 * One line in the server's log for a failed request: the route, the status, the
 * code, and the store's `detail` (the system's code and the step, never a path).
 * Never the request's body, its query, or the environment.
 */
export function logFailure(name: string, status: number, code: string, detail?: string): void {
  const line = `[api] ${name} ${status} ${code}${detail === undefined ? "" : ` (${detail})`}`;
  if (status >= 500) console.error(line);
  else console.warn(line);
}

/** The frames of a thrown error's stack, without its message (which can quote what was sent). */
function framesOf(error: unknown): string {
  if (!(error instanceof Error) || typeof error.stack !== "string") return "";
  return error.stack
    .split("\n")
    .filter((line) => /^\s+at /u.test(line))
    .slice(0, 8)
    .join("\n");
}

function toResponse(name: string, reply: Reply): Response {
  switch (reply.kind) {
    case "response":
      return reply.response;
    case "value":
      return Response.json(reply.value, { status: reply.status, headers: commonHeaders });
    case "error":
      logFailure(name, statusOf[reply.error.code], reply.error.code, reply.detail);
      return errorResponse(reply.error, reply.headers);
  }
}

/** What Next.js passes a route handler beside the request. */
export interface HandlerContext<P> {
  params: Promise<P>;
}

/**
 * A route handler: `name` ("POST /api/projects/[projectId]/undo") for the log;
 * `work` gets the request and its params once the request has passed the
 * same-origin check.
 */
export function route<P>(
  name: string,
  work: (request: Request, params: P) => Promise<Reply>,
): (request: Request, context: HandlerContext<P>) => Promise<Response> {
  return async (request, context) => {
    try {
      const origin = checkOrigin(request.headers, request.url);
      if (!origin.ok) {
        await request.body?.cancel().catch(() => undefined);
        return toResponse(name, {
          kind: "error",
          error: { code: "other-origin", message: routeMessages.otherOrigin },
          detail: origin.reason,
        });
      }
      return toResponse(name, await work(request, await context.params));
    } catch (error) {
      const kind = error instanceof Error ? error.name : typeof error;
      const frames = framesOf(error);
      console.error(
        `[api] ${name} 500 fault (thrown: ${kind})${frames === "" ? "" : `\n${frames}`}`,
      );
      return errorResponse({ code: "fault", message: storeMessages.fault });
    }
  };
}

/**
 * The methods a route answers, for `Allow`: its own, `HEAD` where it has `GET`
 * (Next.js answers it from `GET`), and `OPTIONS`.
 */
export function allowHeader(allowed: readonly string[]): string {
  return [...allowed, ...(allowed.includes("GET") ? ["HEAD"] : []), "OPTIONS"].join(", ");
}

/**
 * `OPTIONS`: 204 with the methods the route really has. Without it, Next.js
 * answers on its own and lists every exported method, the 405 stubs included.
 */
export function options(allowed: readonly string[]): () => Promise<Response> {
  return () =>
    Promise.resolve(
      new Response(null, {
        status: 204,
        headers: { Allow: allowHeader(allowed), "Cache-Control": "no-store" },
      }),
    );
}

/**
 * The handler for a method a route doesn't have: 405 in the same shape, with
 * the methods it has.
 */
export function notAllowed(
  name: string,
  allowed: readonly string[],
): (request: Request) => Promise<Response> {
  return async (request) => {
    await request.body?.cancel().catch(() => undefined);
    logFailure(`${request.method} ${name}`, 405, "method-not-allowed");
    return errorResponse(
      { code: "method-not-allowed", message: routeMessages.methodNotAllowed },
      { Allow: allowHeader(allowed) },
    );
  };
}
