// Helpers for the store's tests. Nothing outside the tests imports this file.
// Every test works in its own folder under the system's temporary folder and
// removes it afterwards; nothing here touches the repository's `.data`.

import { execFileSync } from "node:child_process";
import { constants, openSync, closeSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { seededRandom, type ProjectStore, type Result } from "@builder/site-model";
import { testRegistry } from "@builder/site-model/fixtures";

import { createFileProjectStore, createStoreMemory, type FileStoreOptions } from "./file-store";
import { nodeStoreFs, type StoreFs } from "./fs-seam";

/** A new, empty folder for one test's data. */
export const makeTempDir = (): Promise<string> =>
  mkdtemp(path.join(tmpdir(), "builder-store-test-"));

export const removeDir = (dir: string): Promise<void> => rm(dir, { recursive: true, force: true });

/** A clock that moves on one second each time it is read. */
export function steppingClock(start = Date.parse("2026-11-30T09:00:00.000Z")): () => Date {
  let tick = 0;
  return () => new Date(start + 1000 * tick++);
}

let seed = 1;

/**
 * A store on `dataDir` with the test registry and memory of its own, so that a
 * second store on the same folder acts as a server that has restarted.
 */
export function makeStore(dataDir: string, options: Partial<FileStoreOptions> = {}): ProjectStore {
  return createFileProjectStore({
    dataDir,
    registry: testRegistry,
    now: steppingClock(Date.parse("2026-11-30T09:00:00.000Z") + 3_600_000 * seed),
    random: seededRandom(seed++),
    memory: createStoreMemory(),
    ...options,
  });
}

/** The value of a result that must have succeeded. */
export function value<T, E extends { message: string }>(result: Result<T, E>): T {
  if (!result.ok) throw new Error(`expected success, got: ${JSON.stringify(result.error)}`);
  return result.value;
}

/** The error of a result that must have failed. */
export function errorOf<T, E>(result: Result<T, E>): E {
  if (result.ok) throw new Error("expected a failure, got success");
  return result.error;
}

/** Every file under `dir`, by path relative to it, with its bytes. */
export async function snapshot(dir: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const walk = async (folder: string): Promise<void> => {
    for (const name of (await readdir(folder)).sort()) {
      const full = path.join(folder, name);
      if ((await stat(full)).isDirectory()) {
        files.set(`${path.relative(dir, full)}/`, "");
        await walk(full);
      } else {
        files.set(path.relative(dir, full), (await readFile(full)).toString("base64"));
      }
    }
  };
  await walk(dir);
  return files;
}

/** The names under a folder, recursively, relative to it (folders end in "/"). */
export async function listFiles(dir: string): Promise<string[]> {
  return [...(await snapshot(dir)).keys()];
}

/** The lines of a project's log, read back as JSON. */
export async function logLines(projectDir: string): Promise<unknown[]> {
  const text = await readFile(path.join(projectDir, "history.jsonl"), "utf8");
  return text
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as unknown);
}

// ---------------------------------------------------------------------------
// Things that are not regular files, put where the store expects one
// ---------------------------------------------------------------------------

const fifos = new Set<string>();

/**
 * Makes a named pipe (FIFO) at `at`. A test that needs one fails here, with a
 * reason, on a system that can't make one; it is never skipped.
 */
export async function makeFifo(at: string): Promise<string> {
  try {
    execFileSync("mkfifo", [at], { stdio: "pipe" });
  } catch (error) {
    throw new Error(
      `This test needs a named pipe and could not make one with mkfifo (${String(error)}).`,
    );
  }
  fifos.add(at);
  await stat(at);
  return at;
}

/**
 * Opens every pipe made so far for writing, without waiting, and closes it:
 * anything still waiting to read one (only a store that waits, which is the
 * fault the tests look for) then reads nothing and moves on.
 */
export async function unblockFifos(): Promise<void> {
  for (const fifo of fifos) {
    try {
      closeSync(openSync(fifo, constants.O_WRONLY | constants.O_NONBLOCK));
    } catch {
      // Nothing waiting on it (ENXIO), or it is gone.
    }
  }
  fifos.clear();
  await Promise.resolve();
}

/** A listening socket at `at`, and a way to close it. */
export async function makeSocket(
  at: string,
): Promise<{ path: string; close: () => Promise<void> }> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(at, resolve);
  });
  return {
    path: at,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** `promise`, or a failure saying it was still waiting after `ms`. */
export function withinTime<T>(promise: Promise<T>, ms = 2000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`still waiting after ${ms} ms`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

export type FsStep = keyof StoreFs;

/** One recorded call to the file system: the step and the paths it was given. */
export interface FsCall {
  step: FsStep;
  paths: string[];
}

/**
 * Node's file system with every call recorded, and a way to stop half-way: when
 * `crash` matches a call, `partial` (if any) runs in its place, and from then on
 * every call fails, as if the server had stopped there. A test then opens the
 * project with a fresh store, as a restarted server would.
 */
export function recordingFs(
  crash?: (call: FsCall) => boolean,
  partial?: (call: FsCall, args: unknown[]) => Promise<void>,
): { fs: StoreFs; calls: FsCall[]; crashed: () => boolean } {
  const calls: FsCall[] = [];
  let crashed = false;
  const wrap =
    <K extends FsStep>(step: K) =>
    async (...args: unknown[]): Promise<unknown> => {
      const call: FsCall = {
        step,
        paths: args.filter((arg): arg is string => typeof arg === "string"),
      };
      calls.push(call);
      if (crashed) throw new Error("stopped");
      if (crash?.(call) === true) {
        crashed = true;
        if (partial !== undefined) await partial(call, args);
        throw new Error("stopped");
      }
      const real = nodeStoreFs[step] as (...given: unknown[]) => Promise<unknown>;
      return real(...args);
    };
  const fs = Object.fromEntries(
    (Object.keys(nodeStoreFs) as FsStep[]).map((step) => [step, wrap(step)]),
  ) as unknown as StoreFs;
  return { fs, calls, crashed: () => crashed };
}

/**
 * Words and marks a message for the person must not hold: docs/ui-guidelines.md
 * section 9's list, file and system words, and anything shaped like a path or
 * an error code.
 */
const ruledOut = [
  /\bblock\b/iu,
  /\bcomponent\b/iu,
  /\bmodule\b/iu,
  /\bvariant\b/iu,
  /\btokens?\b/iu,
  /\broute\b/iu,
  /\basset\b/iu,
  /\balt text\b/iu,
  /\bcheckpoints?\b/iu,
  /\bsnapshots?\b/iu,
  /\bcommits?\b/iu,
  /\brevert\b/iu,
  /\broll(?:ed)? back\b/iu,
  /\bexport\b/iu,
  /\bmodel\b/iu,
  /\bvalidat/iu,
  /\bjson\b/iu,
  /\bfiles?\b/iu,
  /\bfolder\b/iu,
  /\bdirectory\b/iu,
  /\bschema\b/iu,
  /\btransaction\b/iu,
  /\blog\b/iu,
  /\bE[A-Z]{3,}\b/u,
  /[/\\]/u,
  /\.(?:json|jsonl)\b/u,
  /\b(?:proj|ver|tx|site)_[a-z0-9]/u,
];

/** What is wrong with a message for the person; empty when nothing is. */
export function plainProblems(message: string): string[] {
  const found = ruledOut.filter((pattern) => pattern.test(message)).map(String);
  if (!/^[A-Z“]/u.test(message)) found.push("does not start a sentence");
  if (!/[.!?]$/u.test(message)) found.push("does not end a sentence");
  return found;
}
