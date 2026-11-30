// @vitest-environment node
import { describe, expect, it } from "vitest";

import { currentSchemaVersion, migrateSite, siteMigrations } from "./migrations";

describe("migrateSite", () => {
  it("knows the version the site model writes, and has no migration while it is the only one", () => {
    expect(currentSchemaVersion).toBe(1);
    expect(siteMigrations).toEqual({});
  });

  it("leaves a site at today's version alone", () => {
    const site = { schemaVersion: 1, name: "Bakery" };
    expect(migrateSite(site, {})).toEqual({ kind: "ok", site, migrated: false });
  });

  it("runs every migration in order, from the saved version up to today's", () => {
    const seen: number[] = [];
    const result = migrateSite(
      { schemaVersion: 0, steps: [] },
      {
        0: (site) => {
          seen.push(0);
          return { ...site, schemaVersion: 1, steps: ["0→1"] };
        },
        1: (site) => {
          seen.push(1);
          return { ...site, schemaVersion: 2, steps: [...(site.steps as string[]), "1→2"] };
        },
      },
      2,
    );
    expect(seen).toEqual([0, 1]);
    expect(result).toEqual({
      kind: "ok",
      site: { schemaVersion: 2, steps: ["0→1", "1→2"] },
      migrated: true,
    });
  });

  it("refuses a site saved by a newer builder, without changing it", () => {
    expect(migrateSite({ schemaVersion: 2 }, {})).toEqual({ kind: "newer", version: 2 });
  });

  it("cannot read a version no migration starts from, or a migration that fails", () => {
    expect(migrateSite({ schemaVersion: 0 }, {})).toEqual({ kind: "unreadable" });
    expect(
      migrateSite(
        { schemaVersion: 0 },
        {
          0: () => {
            throw new Error("broken");
          },
        },
      ),
    ).toEqual({ kind: "unreadable" });
    expect(migrateSite({ schemaVersion: -1 }, { 0: (site) => site })).toEqual({
      kind: "unreadable",
    });
  });

  it("passes on anything without a whole-number version, for the site's reader to report", () => {
    for (const value of [null, [], "site", { schemaVersion: "1" }, { schemaVersion: 1.5 }, {}]) {
      expect(migrateSite(value, {})).toEqual({ kind: "ok", site: value, migrated: false });
    }
  });
});
