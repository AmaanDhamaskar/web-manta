// Helpers for the route tests. Nothing outside the tests imports this file.
//
// A route test replaces `project-store.ts` with `vi.mock`, so that the route
// modules get the store made here, on the test's own temporary folder:
//
//   vi.mock("server-only", () => ({}));
//   vi.mock("@/server/http/project-store", async () => ({
//     projectStore: (await import("@/server/http/test-support")).currentStore,
//   }));
//
// and calls the exported handlers with `Request` objects; no server runs.

import type { ProjectStore } from "@builder/site-model";
import { expect } from "vitest";

import { makeStore, makeTempDir, removeDir } from "../store/test-support";
import type { ApiErrorBody } from "./errors";
import type { HandlerContext } from "./route";

let store: ProjectStore | undefined;
let folder: string | undefined;

/** The store the mocked `projectStore()` gives: the one the current test made. */
export function currentStore(): ProjectStore {
  if (store === undefined) throw new Error("No store: call useTempStore() in beforeEach.");
  return store;
}

/** A new temporary data folder and a store on it, for one test. */
export async function useTempStore(): Promise<{ dataDir: string; store: ProjectStore }> {
  folder = await makeTempDir();
  store = makeStore(folder);
  return { dataDir: folder, store };
}

/** Puts another store in its place (a restarted server's, or one that fails on purpose). */
export function replaceStore(next: ProjectStore): void {
  store = next;
}

export async function dropTempStore(): Promise<void> {
  if (folder !== undefined) await removeDir(folder);
  folder = undefined;
  store = undefined;
}

/** Where the tests send requests: the builder in development, as the browser addresses it. */
export const origin = "http://localhost:3000";

export type Handler<P> = (request: Request, context: HandlerContext<P>) => Promise<Response>;

export interface Call<P> {
  method?: string;
  /** The path and query, from the origin. */
  path: string;
  params: P;
  headers?: Record<string, string>;
  /** A value sent as JSON (with its type), or bytes and text sent as they are. */
  json?: unknown;
  body?: BodyInit | Uint8Array;
}

/**
 * Calls a route handler as Next.js would: a request to `localhost:3000` with
 * its `Host` header, sent by the builder's own page (`Origin`), and the params
 * as a promise.
 */
export function call<P>(handler: Handler<P>, options: Call<P>): Promise<Response> {
  const headers: Record<string, string> = {
    host: "localhost:3000",
    origin,
    ...(options.json === undefined ? {} : { "content-type": "application/json" }),
    ...options.headers,
  };
  for (const [name, value] of Object.entries(headers)) {
    if (value === "") delete headers[name];
  }
  // Node's Request takes any Uint8Array; the DOM types ask for one over a plain ArrayBuffer.
  const body = (options.json === undefined ? options.body : JSON.stringify(options.json)) as
    BodyInit | undefined;
  const request = new Request(`${origin}${options.path}`, {
    method: options.method ?? (body === undefined ? "GET" : "POST"),
    headers,
    ...(body === undefined ? {} : { body }),
    // A stream body needs saying it is sent in one direction (Node's fetch asks for it).
    ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
  });
  return handler(request, { params: Promise.resolve(options.params) });
}

/** The JSON of a response, after checking its status. */
export async function jsonOf<T = unknown>(response: Response, status: number): Promise<T> {
  const text = await response.text();
  expect(response.status, text.slice(0, 400)).toBe(status);
  expect(response.headers.get("content-type")).toMatch(/^application\/json/u);
  return JSON.parse(text) as T;
}

/**
 * The error of a failed response, after checking its status and code, and that
 * it holds nothing a client must not be given: a file path, a stack, system
 * words, the store's `detail`, or an id the client did not send (`sent`).
 */
export async function errorOf(
  response: Response,
  status: number,
  code: string,
  sent: readonly string[] = [],
): Promise<ApiErrorBody["error"]> {
  const text = await response.text();
  expect(response.status, text.slice(0, 400)).toBe(status);
  const body = JSON.parse(text) as ApiErrorBody;
  expect(Object.keys(body)).toEqual(["error"]);
  expect(body.error.code).toBe(code);
  expect(typeof body.error.message).toBe("string");
  expect(cleanProblems(text, sent)).toEqual([]);
  return body.error;
}

/** What an error body must not hold. */
export function cleanProblems(text: string, sent: readonly string[] = []): string[] {
  const found: string[] = [];
  if (/(?:^|[\s"'(])\/(?:tmp|home|root|usr|var|private|Users)\b/u.test(text)) found.push("a path");
  if (/[A-Za-z]:\\\\/u.test(text)) found.push("a Windows path");
  if (/builder-store-test-/u.test(text)) found.push("the test's folder");
  if (/\bat .+:\d+:\d+/u.test(text) || /\n\s+at /u.test(text)) found.push("a stack");
  if (/\bE[A-Z]{3,}\b/u.test(text)) found.push("a system error code");
  if (/"detail"/u.test(text)) found.push("detail");
  for (const id of text.match(/\b(?:proj|ver|tx)_[a-z0-9]+/gu) ?? []) {
    if (!sent.includes(id)) found.push(`an id not sent: ${id}`);
  }
  return found;
}
