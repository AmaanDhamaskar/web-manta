// The project store, for server code (route handlers, server components).
//
// `server-only` makes the build fail if a client component imports this, so the
// store and the Node modules under it never reach a browser bundle. Next.js
// resolves `server-only` itself (no package is installed for it); tests import
// the files beside this one directly.
import "server-only";

export { resolveDataDir } from "./data-dir";
export {
  createFileProjectStore,
  createStoreMemory,
  maxCachedProjects,
  storeLimits,
} from "./file-store";
export type { FileStoreOptions, StoreLimits, StoreMemory } from "./file-store";
export { nodeStoreFs } from "./fs-seam";
export type { StoreFs } from "./fs-seam";
export { currentSchemaVersion, siteMigrations } from "./migrations";
