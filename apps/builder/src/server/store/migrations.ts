// Sites saved by an earlier builder are brought up to today's shape when they
// are read (docs/site-model.md, "Versioning"). Each migration takes a site at
// one `schemaVersion` to the next; they run in order, on the value as read from
// disk, before `parseSite` reads it. The site in `site.json` and the sites in
// saved versions are migrated the same way.

import { siteSchema, type SiteMigrations } from "@builder/site-model";

/** The `schemaVersion` this builder writes. */
export const currentSchemaVersion: number = siteSchema.shape.schemaVersion.value;

/**
 * The builder's migrations, keyed by the version each one upgrades from. Empty
 * while version 1 is the only one: a change to the site's shape adds an entry
 * here and a test that reads a site saved at the earlier version.
 */
export const siteMigrations: SiteMigrations = {};

export type Migrated =
  | { kind: "ok"; site: unknown; migrated: boolean }
  /** Saved by a newer builder: refused, never downgraded. */
  | { kind: "newer"; version: number }
  /** A version no migration starts from, or a migration that failed: the site can't be read. */
  | { kind: "unreadable" };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Brings a site read from disk up to `current`. A value with no whole-number
 * `schemaVersion` is passed on unchanged, for `parseSite` to report.
 */
export function migrateSite(
  value: unknown,
  migrations: SiteMigrations,
  current: number = currentSchemaVersion,
): Migrated {
  if (!isRecord(value)) return { kind: "ok", site: value, migrated: false };
  const version = value.schemaVersion;
  if (typeof version !== "number" || !Number.isInteger(version)) {
    return { kind: "ok", site: value, migrated: false };
  }
  if (version > current) return { kind: "newer", version };
  let site: unknown = value;
  for (let from = version; from < current; from += 1) {
    const migration = migrations[from];
    if (migration === undefined || !isRecord(site)) return { kind: "unreadable" };
    try {
      site = migration(site);
    } catch {
      return { kind: "unreadable" };
    }
  }
  return { kind: "ok", site, migrated: version < current };
}
