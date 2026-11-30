// The app's one project store, made the first time a route asks for it: the
// data folder from `BUILDER_DATA_DIR` (`resolveDataDir`), the registry from
// `server/blocks.ts`, the real clock, and ids from Node's `crypto`. Next.js can
// load this module twice in development; the store keeps its locks and the
// projects it has read on `globalThis` per data folder, so two copies share them.
//
// Route tests replace this module with `vi.mock`, giving each test a store on a
// temporary folder: nothing here can be switched by a request.
import "server-only";

import type { ProjectStore } from "@builder/site-model";

import { blockRegistry } from "../blocks";
import { createFileProjectStore, resolveDataDir } from "../store";
import { cryptoRandom } from "./random";

let store: ProjectStore | undefined;

export function projectStore(): ProjectStore {
  store ??= createFileProjectStore({
    dataDir: resolveDataDir(),
    registry: blockRegistry(),
    now: () => new Date(),
    random: cryptoRandom,
  });
  return store;
}
