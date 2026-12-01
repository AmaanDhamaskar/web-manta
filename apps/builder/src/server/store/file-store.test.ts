// @vitest-environment node
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  historyCursor,
  newId,
  parseTransaction,
  parseVersion,
  seededRandom,
  type ChangeInput,
  type ProjectStore,
  type Result,
  type Site,
  type StoreError,
  type Transaction,
} from "@builder/site-model";
import {
  bakerySite,
  makeBakerySite,
  minimalSite,
  testRegistry,
} from "@builder/site-model/fixtures";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createFileProjectStore, storeLimits, type StoreLimits } from "./file-store";
import { nodeStoreFs, type StoreFs } from "./fs-seam";
import { messages, notices } from "./messages";
import {
  errorOf,
  listFiles,
  logLines,
  makeStore,
  makeTempDir,
  plainProblems,
  recordingFs,
  removeDir,
  snapshot,
  steppingClock,
  value,
} from "./test-support";

let dataDir: string;

beforeEach(async () => {
  dataDir = await makeTempDir();
});

afterEach(async () => {
  await removeDir(dataDir);
});

const projectPath = (id: string) => path.join(dataDir, "projects", id);

const rename = (name: string, label = `Renamed to ${name}`): ChangeInput => ({
  actor: "owner",
  label,
  ops: [{ type: "setSiteName", name }],
});

async function newProject(store: ProjectStore, site: Site = bakerySite) {
  return value(await store.createProject({ site }));
}

function expectPlain(error: { message: string }): void {
  expect(plainProblems(error.message), error.message).toEqual([]);
}

function expectRefused(error: StoreError, code: string): void {
  expect(error.code).toBe("refused");
  expect(error.transaction?.code).toBe(code);
  expect(error.message).toBe(error.transaction?.message);
}

// ---------------------------------------------------------------------------

describe("creating, opening and listing projects", () => {
  it("creates a project with the files the architecture names, and opens it again after a restart", async () => {
    const store = makeStore(dataDir);
    const view = await newProject(store);
    expect(view.id).toMatch(/^proj_[a-z0-9]{10}$/u);
    expect(view).toMatchObject({ name: bakerySite.name, cursor: {}, notices: [] });
    expect(view.site).toStrictEqual(bakerySite);

    expect(await listFiles(dataDir)).toEqual([
      "projects/",
      `projects/${view.id}/`,
      `projects/${view.id}/history.jsonl`,
      `projects/${view.id}/project.json`,
      `projects/${view.id}/site.json`,
      `projects/${view.id}/versions/`,
      "tmp/",
    ]);
    const dir = projectPath(view.id);
    expect(JSON.parse(await readFile(path.join(dir, "project.json"), "utf8"))).toStrictEqual({
      format: 1,
      id: view.id,
      name: bakerySite.name,
      createdAt: view.createdAt,
      settings: {},
    });
    expect(JSON.parse(await readFile(path.join(dir, "site.json"), "utf8"))).toStrictEqual({
      format: 1,
      after: null,
      site: bakerySite,
    });
    expect(await readFile(path.join(dir, "history.jsonl"), "utf8")).toBe("");

    const reopened = value(await makeStore(dataDir).readProject(view.id));
    expect(reopened).toStrictEqual({ ...view, notices: [] });
  });

  it("lists projects newest first, a damaged one as damaged, and ignores anything that is not a project", async () => {
    const store = makeStore(dataDir);
    expect(value(await store.listProjects())).toEqual([]);
    const first = await newProject(store, bakerySite);
    const second = await newProject(store, minimalSite);
    const damaged = await newProject(store, minimalSite);
    // The list reads each description; only when that can't be read is the site opened.
    await writeFile(path.join(projectPath(damaged.id), "project.json"), "{ not json");
    await writeFile(path.join(projectPath(damaged.id), "site.json"), "{ not json");
    await mkdir(path.join(dataDir, "projects", "notes"));
    await mkdir(path.join(dataDir, "projects", "proj_short"));
    // A file named like a project is not a project: not listed, and not deletable.
    await writeFile(path.join(dataDir, "projects", "proj_aaaaaaaaaa"), "{}");

    const listed = value(await makeStore(dataDir).listProjects());
    expect(listed).toEqual([
      { id: second.id, state: "ready", name: minimalSite.name, createdAt: second.createdAt },
      { id: first.id, state: "ready", name: bakerySite.name, createdAt: first.createdAt },
      { id: damaged.id, state: "damaged", message: messages.damagedProject },
    ]);
    expect(second.createdAt > first.createdAt).toBe(true);
    expect(errorOf(await store.deleteProject("proj_aaaaaaaaaa")).code).toBe("unknown-project");
    expect(value(await store.deleteProject(damaged.id))).toEqual({ id: damaged.id });
  });

  it("lists every other site when one project's own files can't be read", async () => {
    const store = makeStore(dataDir);
    const good = await newProject(store, bakerySite);
    const folderRecord = await newProject(store, minimalSite);
    const unreadable = await newProject(store, minimalSite);
    // A folder where a file should be can never be read, however often it is tried.
    await rm(path.join(projectPath(folderRecord.id), "project.json"));
    await mkdir(path.join(projectPath(folderRecord.id), "project.json"));
    for (const name of ["project.json", "site.json"]) {
      await rm(path.join(projectPath(unreadable.id), name));
      await mkdir(path.join(projectPath(unreadable.id), name));
    }

    const listed = value(await makeStore(dataDir).listProjects());
    expect(listed).toContainEqual({
      id: good.id,
      state: "ready",
      name: bakerySite.name,
      createdAt: good.createdAt,
    });
    // Its description is rebuilt from its site, in memory, since it can't be written over a folder.
    expect(listed).toContainEqual(
      expect.objectContaining({ id: folderRecord.id, state: "ready", name: minimalSite.name }),
    );
    expect(listed).toContainEqual({
      id: unreadable.id,
      state: "damaged",
      // Its own files are damaged, so a new site from a version can be made now.
      message: messages.damagedProject,
    });
    expect(listed).toHaveLength(3);
    expect(value(await makeStore(dataDir).readProject(folderRecord.id)).site).toStrictEqual(
      minimalSite,
    );
  });

  it("refuses to make a project from something that is not a site, writing nothing", async () => {
    const store = makeStore(dataDir);
    const error = errorOf(
      await store.createProject({ site: { name: "Not a site" } as unknown as Site }),
    );
    expect(error.code).toBe("fault");
    expectPlain(error);
    expect(value(await store.listProjects())).toEqual([]);
  });

  it("says plainly that a project it doesn't have can't be found", async () => {
    const error = errorOf(await makeStore(dataDir).readProject("proj_abcdefghij"));
    expect(error).toEqual({ code: "unknown-project", message: messages.unknownProject });
  });

  it("refuses a project whose saved site is damaged, and still lists its versions", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    const saved = value(await store.createVersion(id, { name: "Before" }));
    for (const damage of [
      "{ not json",
      JSON.stringify({ format: 1, after: null, site: { name: "x" } }),
      "[]",
    ]) {
      await writeFile(path.join(projectPath(id), "site.json"), damage);
      const fresh = makeStore(dataDir);
      const error = errorOf(await fresh.readProject(id));
      expect(error).toEqual({ code: "damaged-project", message: messages.damagedProject });
      expect(errorOf(await fresh.applyTransaction(id, rename("A"))).code).toBe("damaged-project");
      expect(value(await fresh.listVersions(id)).versions).toEqual([saved]);
      expect(value(await fresh.readVersion(id, saved.id)).site).toStrictEqual(bakerySite);
    }
  });

  it("rebuilds a damaged, missing or misplaced description from the folder and the site, and serves the site", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    const first = value(await store.applyTransaction(id, rename("A"))).transaction;
    value(await store.applyTransaction(id, rename("B")));
    const file = path.join(projectPath(id), "project.json");
    const record = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    const damages: Array<string | undefined> = [
      undefined,
      "{ not json",
      JSON.stringify({ ...record, id: "proj_otherother" }),
      JSON.stringify({ ...record, extra: true }),
      JSON.stringify({ ...record, createdAt: "yesterday" }),
    ];
    for (const damage of damages) {
      if (damage === undefined) await rm(file);
      else await writeFile(file, damage);
      const fresh = makeStore(dataDir);
      const view = value(await fresh.readProject(id));
      expect(view).toMatchObject({ id, name: "B", site: { name: "B" }, notices: [] });
      expect(view.cursor.undo).toBeDefined();
      expect(view.createdAt).toBe(first.at);
      expect(JSON.parse(await readFile(file, "utf8"))).toStrictEqual({
        format: 1,
        id,
        name: "B",
        createdAt: first.at,
        settings: {},
      });
    }
  });

  it("rebuilds the description with the time it is opened when the history is empty", async () => {
    const store = makeStore(dataDir, { now: () => new Date("2026-12-01T10:00:00.000Z") });
    const { id } = await newProject(store);
    await rm(path.join(projectPath(id), "project.json"));
    const view = value(
      await makeStore(dataDir, { now: () => new Date("2026-12-02T10:00:00.000Z") }).readProject(id),
    );
    expect(view.createdAt).toBe("2026-12-02T10:00:00.000Z");
    expect(view.site).toStrictEqual(bakerySite);
  });
});

// ---------------------------------------------------------------------------

describe("ids the store did not make", () => {
  const badProjectIds: unknown[] = [
    "..",
    "../projects",
    "proj_abcdefghij/../../etc",
    "proj_abc/defghij",
    "proj_abc\\defghij",
    "/etc/passwd",
    "/tmp/projects/proj_abcdefghij",
    "C:\\Windows",
    "",
    `proj_${"a".repeat(10_000)}`,
    "proj_ABCDEFGHIJ",
    "proj_abcdefghi",
    "site_bakery",
    " proj_abcdefghij",
    "proj_abcdefghij\n",
    42,
    null,
  ];

  const everyMethod = (
    store: ProjectStore,
    id: unknown,
  ): Promise<Result<unknown, StoreError>>[] => {
    const text = id as string;
    return [
      store.readProject(text),
      store.deleteProject(text),
      store.applyTransaction(text, rename("A")),
      store.undo(text),
      store.redo(text),
      store.historyCursor(text),
      store.listVersions(text),
      store.readVersion(text, "ver_abc"),
      store.createVersion(text, { name: "A" }),
      store.restoreVersion(text, "ver_abc"),
    ];
  };

  it.each(badProjectIds.map((id) => [JSON.stringify(id).slice(0, 40), id]))(
    "refuses %s in every method before any path is built",
    async (_, id) => {
      const recorded = recordingFs();
      const store = makeStore(dataDir, { fs: recorded.fs });
      for (const result of await Promise.all(everyMethod(store, id))) {
        expect(errorOf(result)).toEqual({
          code: "unknown-project",
          message: messages.unknownProject,
        });
      }
      expect(recorded.calls).toEqual([]);
    },
  );

  it("refuses a version id that is not one before any path is built from it", async () => {
    const { id } = await newProject(makeStore(dataDir));
    for (const bad of [
      "..",
      "ver_a/../../project",
      "ver_a\\b",
      "/etc/passwd",
      "",
      `ver_${"a".repeat(5000)}`,
      "ver_ABC",
      "tx_abc",
    ]) {
      const recorded = recordingFs();
      const store = makeStore(dataDir, { fs: recorded.fs });
      expect(errorOf(await store.readVersion(id, bad))).toEqual({
        code: "unknown-version",
        message: messages.unknownVersion,
      });
      expect(errorOf(await store.restoreVersion(id, bad)).code).toBe("unknown-version");
      // Opening the project lists its versions folder; nothing inside it is reached.
      const reached = recorded.calls.flatMap((call) => call.paths);
      expect(reached.filter((file) => /versions[\\/]/u.test(file))).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------

describe("changes, undo and redo", () => {
  it("appends the transaction to the log and writes the site after it", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    const result = value(await store.applyTransaction(id, rename("Kirkstall Bakes")));
    expect(result.site.name).toBe("Kirkstall Bakes");
    expect(result.transaction).toMatchObject({
      kind: "change",
      actor: "owner",
      label: "Renamed to Kirkstall Bakes",
    });
    expect(result.cursor).toEqual({
      undo: { transactionId: result.transaction.id, label: "Renamed to Kirkstall Bakes" },
    });

    const dir = projectPath(id);
    expect(await logLines(dir)).toStrictEqual([JSON.parse(JSON.stringify(result.transaction))]);
    const siteRecord = JSON.parse(await readFile(path.join(dir, "site.json"), "utf8")) as {
      after: string;
      site: unknown;
    };
    expect(siteRecord.after).toBe(result.transaction.id);
    expect(siteRecord.site).toStrictEqual(result.site);
    const record = JSON.parse(await readFile(path.join(dir, "project.json"), "utf8")) as {
      name: string;
    };
    expect(record.name).toBe("Kirkstall Bakes");
    expect(value(await store.listProjects())[0]).toMatchObject({ name: "Kirkstall Bakes" });
  });

  it("passes the history's refusal on whole and leaves every file untouched", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    value(await store.applyTransaction(id, rename("A")));
    const before = await snapshot(dataDir);

    const badOp = errorOf(await store.applyTransaction(id, rename("")));
    expectRefused(badOp, "op-refused");
    const aiFinal = errorOf(
      await store.applyTransaction(id, { ...rename("B"), actor: "ai", final: true }),
    );
    expectRefused(aiFinal, "invalid-transaction");
    const notAList = errorOf(
      await store.applyTransaction(id, {
        actor: "owner",
        label: "x",
        ops: "nope",
      } as unknown as ChangeInput),
    );
    expectRefused(notAList, "invalid-transaction");
    const removingLastPage = errorOf(
      await makeStore(dataDir).applyTransaction(id, {
        actor: "owner",
        label: "Removed the page",
        ops: [{ type: "removePage", pageId: "pg_missing" }],
      }),
    );
    expectRefused(removingLastPage, "op-refused");

    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("gives every transaction its own id and time, ignoring any the caller sends", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    const sneaky = { ...rename("A"), id: "tx_mine", at: "2000-01-01T00:00:00.000Z" } as ChangeInput;
    const { transaction } = value(await store.applyTransaction(id, sneaky));
    expect(transaction.id).not.toBe("tx_mine");
    expect(transaction.at).not.toBe("2000-01-01T00:00:00.000Z");
  });

  it("never gives a transaction an id the log already holds", async () => {
    const first = makeStore(dataDir, { random: seededRandom(42) });
    const { id } = await newProject(first);
    // The first store drew 20 numbers for the project and its working folder, then the transaction's id.
    const a = value(await first.applyTransaction(id, rename("A"))).transaction;
    const replay = seededRandom(42);
    for (let draw = 0; draw < 20; draw += 1) replay();
    expect(newId("transaction", replay)).toBe(a.id);

    // A restarted store whose random source repeats the same numbers draws that id first.
    const repeating = seededRandom(42);
    for (let draw = 0; draw < 20; draw += 1) repeating();
    const second = makeStore(dataDir, { random: repeating });
    const b = value(await second.applyTransaction(id, rename("B"))).transaction;
    expect(b.id).not.toBe(a.id);
    const lines = (await logLines(projectPath(id))) as Transaction[];
    expect(lines.map((line) => line.id)).toEqual([a.id, b.id]);
  });

  it("undoes and redoes, recording each, and says when there is nothing to do", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    const empty = await snapshot(dataDir);
    expectRefused(errorOf(await store.undo(id)), "nothing-to-undo");
    expectRefused(errorOf(await store.redo(id)), "nothing-to-redo");
    expect(await snapshot(dataDir)).toEqual(empty);

    const changed = value(await store.applyTransaction(id, rename("A")));
    const undone = value(await store.undo(id));
    expect(undone.site).toStrictEqual(bakerySite);
    expect(undone.transaction).toMatchObject({ kind: "undo", undoes: changed.transaction.id });
    expect(undone.cursor).toEqual({
      redo: { transactionId: undone.transaction.id, label: "Renamed to A" },
    });
    expect(value(await store.historyCursor(id))).toEqual(undone.cursor);

    const redone = value(await store.redo(id));
    expect(redone.site.name).toBe("A");
    expect(redone.transaction).toMatchObject({ kind: "redo", undoes: undone.transaction.id });
    expectRefused(errorOf(await store.redo(id)), "nothing-to-redo");
    expect(((await logLines(projectPath(id))) as Transaction[]).map((line) => line.kind)).toEqual([
      "change",
      "undo",
      "redo",
    ]);
  });

  it("passes the owner's `final` through as given, and never sets it itself", async () => {
    const withGhost = makeBakerySite();
    withGhost.unconfirmed.push({
      id: "fact_ghost" as never,
      sectionId: "sec_nothere" as never,
      path: ["heading"],
      reason: "Gone.",
    });
    const store = makeStore(dataDir);
    const { id } = await newProject(store, withGhost);
    const confirm: ChangeInput = {
      actor: "owner",
      label: "Confirmed",
      ops: [{ type: "confirmFact", factId: "fact_ghost" }],
    };
    const before = await snapshot(dataDir);
    expectRefused(errorOf(await store.applyTransaction(id, confirm)), "would-not-undo");
    expect(await snapshot(dataDir)).toEqual(before);

    value(await store.applyTransaction(id, rename("A")));
    const confirmed = value(await store.applyTransaction(id, { ...confirm, final: true }));
    expect(confirmed.transaction).toMatchObject({ final: true });
    expect(confirmed.cursor).toEqual({});
    const lines = (await logLines(projectPath(id))) as Transaction[];
    expect(lines.map((line) => "final" in line)).toEqual([false, true]);
  });
});

// ---------------------------------------------------------------------------

describe("versions", () => {
  it("saves a version as createVersion returned it, lists and reads it", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    const first = value(await store.createVersion(id, { name: "Before the launch" }));
    value(await store.applyTransaction(id, rename("A")));
    const second = value(await store.createVersion(id, { name: "After" }));
    expect(first).toMatchObject({ name: "Before the launch" });
    expect(first.id).toMatch(/^ver_/u);

    const file = path.join(projectPath(id), "versions", `${first.id}.json`);
    const stored = parseVersion(JSON.parse(await readFile(file, "utf8")));
    expect(stored.ok && stored.value).toStrictEqual({ ...first, site: bakerySite });

    const fresh = makeStore(dataDir);
    expect(value(await fresh.listVersions(id))).toEqual({ versions: [second, first], notices: [] });
    expect(value(await fresh.readVersion(id, first.id))).toStrictEqual({
      ...first,
      site: bakerySite,
    });
  });

  it("never writes a version over one already saved under the same id", async () => {
    const first = makeStore(dataDir, { random: seededRandom(77) });
    const { id } = await newProject(first);
    // The first store drew 20 numbers for the project and its working folder, then the version's id.
    const a = value(await first.createVersion(id, { name: "First" }));
    const replay = seededRandom(77);
    for (let draw = 0; draw < 20; draw += 1) replay();
    expect(newId("version", replay)).toBe(a.id);

    value(await first.applyTransaction(id, rename("A")));
    const repeating = seededRandom(77);
    for (let draw = 0; draw < 20; draw += 1) repeating();
    const b = value(
      await makeStore(dataDir, { random: repeating }).createVersion(id, { name: "Second" }),
    );
    expect(b.id).not.toBe(a.id);
    const fresh = makeStore(dataDir);
    expect(value(await fresh.readVersion(id, a.id))).toMatchObject({
      name: "First",
      site: bakerySite,
    });
    expect(value(await fresh.readVersion(id, b.id))).toMatchObject({
      name: "Second",
      site: { name: "A" },
    });
  });

  it("refuses a version name the history refuses, writing nothing", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    const before = await snapshot(dataDir);
    const error = errorOf(await store.createVersion(id, { name: "" }));
    expect(error.code).toBe("refused");
    expect(error.transaction?.input?.length).toBeGreaterThan(0);
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("skips a damaged version in the list, saying so, and refuses to read it", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    const kept = value(await store.createVersion(id, { name: "Kept" }));
    const versions = path.join(projectPath(id), "versions");
    await writeFile(path.join(versions, "ver_broken.json"), "{ not json");
    await writeFile(
      path.join(versions, "ver_other.json"),
      JSON.stringify({ ...kept, id: "ver_else", site: bakerySite }),
    );
    await writeFile(path.join(versions, "notes.txt"), "ignored");

    const listed = value(await makeStore(dataDir).listVersions(id));
    expect(listed.versions).toEqual([kept]);
    expect(listed.notices).toEqual([
      {
        code: "version-unreadable",
        message:
          "2 saved versions couldn't be opened, so they aren't listed. Your site and your other versions are fine.",
      },
    ]);
    expect(errorOf(await store.readVersion(id, "ver_broken"))).toEqual({
      code: "damaged-version",
      message: messages.damagedVersion,
    });
    expect(errorOf(await store.readVersion(id, "ver_other")).code).toBe("damaged-version");
    expect(errorOf(await store.readVersion(id, "ver_nothere"))).toEqual({
      code: "unknown-version",
      message: messages.unknownVersion,
    });
  });

  it("brings a version back as a transaction in the log, never by copying it over the site", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    const saved = value(await store.createVersion(id, { name: "Original" }));
    const unchanged = await snapshot(dataDir);
    expectRefused(errorOf(await store.restoreVersion(id, saved.id)), "no-change");
    expect(await snapshot(dataDir)).toEqual(unchanged);

    value(await store.applyTransaction(id, rename("A")));
    const restored = value(await store.restoreVersion(id, saved.id));
    expect(restored.site).toStrictEqual(bakerySite);
    expect(restored.transaction).toMatchObject({
      kind: "restore",
      versionId: saved.id,
      actor: "owner",
    });
    expect(restored.transaction.ops.length).toBeGreaterThan(0);
    const lines = (await logLines(projectPath(id))) as Transaction[];
    expect(lines.at(-1)).toStrictEqual(JSON.parse(JSON.stringify(restored.transaction)));
    const undone = value(await store.undo(id));
    expect(undone.site.name).toBe("A");
  });

  it("passes the owner's `final` through when bringing a version back", async () => {
    const withGhost = makeBakerySite();
    withGhost.unconfirmed.push({
      id: "fact_ghost" as never,
      sectionId: "sec_nothere" as never,
      path: ["heading"],
      reason: "Gone.",
    });
    const store = makeStore(dataDir);
    const { id } = await newProject(store, withGhost);
    const clean = {
      id: "ver_clean",
      name: "Clean",
      at: "2026-11-30T08:00:00.000Z",
      site: bakerySite,
    };
    await writeFile(
      path.join(projectPath(id), "versions", "ver_clean.json"),
      JSON.stringify(clean),
    );
    const before = await snapshot(dataDir);
    expectRefused(errorOf(await store.restoreVersion(id, "ver_clean")), "would-not-undo");
    expect(await snapshot(dataDir)).toEqual(before);
    const restored = value(await store.restoreVersion(id, "ver_clean", { final: true }));
    expect(restored.site).toStrictEqual(bakerySite);
    expect(restored.transaction).toMatchObject({ kind: "restore", final: true });
  });

  it("refuses to bring back a version it doesn't have", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    expect(errorOf(await store.restoreVersion(id, "ver_nothere")).code).toBe("unknown-version");
  });
});

// ---------------------------------------------------------------------------

describe("deleting a project", () => {
  it("moves it to the trash, keeping every file, and then it can't be found", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    value(await store.applyTransaction(id, rename("A")));
    const files = await snapshot(projectPath(id));

    expect(value(await store.deleteProject(id))).toEqual({ id });
    expect(errorOf(await store.readProject(id)).code).toBe("unknown-project");
    expect(errorOf(await makeStore(dataDir).readProject(id)).code).toBe("unknown-project");
    expect(value(await store.listProjects())).toEqual([]);
    expect(errorOf(await store.deleteProject(id)).code).toBe("unknown-project");

    const trash = (await listFiles(path.join(dataDir, "trash"))).filter((name) =>
      /^[^/]+\/$/u.test(name),
    );
    expect(trash).toHaveLength(1);
    expect(trash[0]?.startsWith(`${id}.`)).toBe(true);
    expect(await snapshot(path.join(dataDir, "trash", trash[0] ?? ""))).toEqual(files);
  });
});

// ---------------------------------------------------------------------------

describe("a round of work, then a restart", () => {
  it("keeps the site, the cursor and the versions, in the files the documents name", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    value(await store.applyTransaction(id, rename("One")));
    value(await store.applyTransaction(id, rename("Two")));
    value(await store.applyTransaction(id, rename("Three")));
    value(await store.undo(id));
    value(await store.undo(id));
    value(await store.redo(id));
    const version = value(await store.createVersion(id, { name: "Two, again" }));
    // Bringing the version back at once would change nothing (refused, above);
    // one change first, so that bringing it back does something.
    value(await store.applyTransaction(id, rename("Four")));
    const last = value(await store.restoreVersion(id, version.id));
    expect(last.site.name).toBe("Two");
    const versions = value(await store.listVersions(id));

    const restarted = makeStore(dataDir);
    const view = value(await restarted.readProject(id));
    expect(view.site).toStrictEqual(last.site);
    expect(view.cursor).toStrictEqual(last.cursor);
    expect(view.cursor.undo?.transactionId).toBe(last.transaction.id);
    expect(value(await restarted.historyCursor(id))).toStrictEqual(last.cursor);
    expect(value(await restarted.listVersions(id))).toStrictEqual(versions);
    expect(view.notices).toEqual([]);

    const dir = projectPath(id);
    expect(await listFiles(dir)).toEqual([
      "history.jsonl",
      "project.json",
      "site.json",
      "versions/",
      `versions/${version.id}.json`,
    ]);
    const lines = (await logLines(dir)) as Transaction[];
    expect(lines.map((line) => line.kind)).toEqual([
      "change",
      "change",
      "change",
      "undo",
      "undo",
      "redo",
      "change",
      "restore",
    ]);
    expect(lines.every((line) => parseTransaction(line).ok)).toBe(true);
    expect(historyCursor(lines)).toStrictEqual({ ok: true, value: last.cursor });
    const siteRecord = JSON.parse(await readFile(path.join(dir, "site.json"), "utf8")) as {
      format: number;
      after: string;
      site: Site;
    };
    expect(siteRecord).toStrictEqual({ format: 1, after: lines.at(-1)?.id, site: last.site });

    // And the restarted store carries on where the first left off.
    expect(value(await restarted.undo(id)).site.name).toBe("Four");
  });
});

// ---------------------------------------------------------------------------

describe("size limits", () => {
  const limited = (limits: Partial<StoreLimits>) => makeStore(dataDir, { limits });

  it("refuses each file over its limit before reading what is in it", async () => {
    const { id } = await newProject(makeStore(dataDir));
    const dir = projectPath(id);
    const saved = value(await makeStore(dataDir).createVersion(id, { name: "Kept" }));
    const garbage = (bytes: number) => "x".repeat(bytes);

    // Each file is replaced by something that is not even JSON, one byte over
    // its limit: "too large", not "damaged", shows the size was checked first.
    const cases: Array<[string, keyof StoreLimits, string]> = [
      ["site.json", "site", "too-large"],
      ["history.jsonl", "history", "too-large"],
    ];
    for (const [name, limit, code] of cases) {
      const file = path.join(dir, name);
      const original = await readFile(file);
      await writeFile(file, garbage(1001));
      const error = errorOf(await limited({ [limit]: 1000 }).readProject(id));
      expect(error).toEqual({ code, message: messages.projectTooLarge });
      await writeFile(file, original);
    }
    const versionFile = path.join(dir, "versions", `${saved.id}.json`);
    await writeFile(versionFile, garbage(1001));
    expect(errorOf(await limited({ version: 1000 }).readVersion(id, saved.id))).toEqual({
      code: "too-large",
      message: messages.versionTooLarge,
    });
  });

  it("rebuilds a description over its limit without reading it", async () => {
    const { id } = await newProject(makeStore(dataDir));
    const file = path.join(projectPath(id), "project.json");
    await writeFile(file, "x".repeat(1001));
    const reads: string[] = [];
    const fs: StoreFs = {
      ...nodeStoreFs,
      async readLimited(at, limit) {
        const read = await nodeStoreFs.readLimited(at, limit);
        reads.push(`${path.basename(at)}:${read.kind}`);
        return read;
      },
    };
    const view = value(await limited({ projectRecord: 1000 }).readProject(id));
    expect(view.name).toBe(bakerySite.name);
    const watched = makeStore(dataDir, { fs, limits: { projectRecord: 10 } });
    value(await watched.readProject(id));
    expect(reads).toContain("project.json:too-large");
  });

  it("applies the default limit to a site file before parsing it", async () => {
    const { id } = await newProject(makeStore(dataDir));
    await writeFile(path.join(projectPath(id), "site.json"), "x".repeat(storeLimits.site + 1));
    const recorded = recordingFs();
    expect(errorOf(await makeStore(dataDir, { fs: recorded.fs }).readProject(id)).code).toBe(
      "too-large",
    );
  });

  it("has limits that follow from the site model's", () => {
    expect(storeLimits.version).toBeGreaterThan(storeLimits.site);
    expect(storeLimits.historyLine).toBeGreaterThanOrEqual(2 * storeLimits.site);
    expect(storeLimits.history).toBeGreaterThan(storeLimits.historyLine);
    expect(storeLimits.historyNotice).toBeLessThan(storeLimits.history);
  });

  it("refuses a change too big for one line, or that makes the site too big, writing nothing", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    const before = await snapshot(dataDir);
    const tooBigLine = errorOf(
      await limited({ historyLine: 200 }).applyTransaction(id, rename("A")),
    );
    expect(tooBigLine).toEqual({ code: "too-large", message: messages.changeTooLarge });

    const siteSize = (await readFile(path.join(projectPath(id), "site.json"))).byteLength;
    const tooBigSite = errorOf(
      await limited({ site: siteSize + 5 }).applyTransaction(
        id,
        rename(`${bakerySite.name} and a much longer name`),
      ),
    );
    expect(tooBigSite.code).toBe("too-large");
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("says when the history is nearly full, then refuses changes once it is, cutting nothing", async () => {
    const store = makeStore(dataDir);
    const { id } = await newProject(store);
    const historyFile = path.join(projectPath(id), "history.jsonl");
    value(await store.applyTransaction(id, rename("A")));
    const one = (await readFile(historyFile)).byteLength;

    const nearly = makeStore(dataDir, { limits: { historyNotice: one + 1 } });
    expect(value(await nearly.readProject(id)).notices).toEqual([]);
    const two = value(await nearly.applyTransaction(id, rename("B")));
    expect(two.notices).toEqual([notices.historyLong]);
    expect(value(await nearly.readProject(id)).notices).toEqual([notices.historyLong]);

    const size = (await readFile(historyFile)).byteLength;
    const full = makeStore(dataDir, { limits: { history: size + 10, historyNotice: one + 1 } });
    const before = await snapshot(dataDir);
    expect(errorOf(await full.applyTransaction(id, rename("C")))).toEqual({
      code: "history-full",
      message: messages.historyFull,
    });
    expect(errorOf(await full.undo(id)).code).toBe("history-full");
    expect(await snapshot(dataDir)).toEqual(before);
    expect(await logLines(projectPath(id))).toHaveLength(2);
    // Still open, and still served: only growing the history is refused.
    expect(value(await full.readProject(id)).site.name).toBe("B");
  });
});

// ---------------------------------------------------------------------------

describe("one write at a time", () => {
  /** Node's file system, with every step recorded and each append held back a little. */
  function slowFs(events: string[]): StoreFs {
    return {
      ...nodeStoreFs,
      async append(file, data) {
        events.push(`append ${path.basename(file)}`);
        await new Promise((resolve) => setTimeout(resolve, 20));
        await nodeStoreFs.append(file, data);
      },
      async rename(from, to) {
        events.push(`rename ${path.basename(to)}`);
        await nodeStoreFs.rename(from, to);
      },
    };
  }

  it("runs two changes started together one after the other; the second sees the first", async () => {
    const events: string[] = [];
    const store = makeStore(dataDir, { fs: slowFs(events) });
    const { id } = await newProject(store);
    events.length = 0;
    const [a, b] = await Promise.all([
      store.applyTransaction(id, rename("A")),
      store.applyTransaction(id, rename("B")),
    ]);
    expect(value(a).site.name).toBe("A");
    expect(value(b).site.name).toBe("B");
    // B's inverse puts back A's name: it was made from the site A left.
    expect(value(b).transaction.inverse).toEqual([{ type: "setSiteName", name: "A" }]);
    expect(events).toEqual([
      "append history.jsonl",
      "rename site.json",
      "rename project.json",
      "append history.jsonl",
      "rename site.json",
      "rename project.json",
    ]);
    expect(((await logLines(projectPath(id))) as Transaction[]).map((line) => line.id)).toEqual([
      value(a).transaction.id,
      value(b).transaction.id,
    ]);
  });

  it("shares the lock and the projects read between two stores on one folder in one process", async () => {
    const events: string[] = [];
    const options = {
      dataDir,
      registry: testRegistry,
      now: steppingClock(),
      fs: slowFs(events),
    };
    // No `memory` given: both use the process's own for this folder, as two
    // copies of the module would.
    const one = createFileProjectStore({ ...options, random: seededRandom(1) });
    const two = createFileProjectStore({ ...options, random: seededRandom(2) });
    const { id } = value(await one.createProject({ site: bakerySite }));
    events.length = 0;
    const results = await Promise.all([
      one.applyTransaction(id, rename("A")),
      two.applyTransaction(id, rename("B")),
      one.applyTransaction(id, rename("C")),
    ]);
    expect(results.map((result) => value(result).site.name)).toEqual(["A", "B", "C"]);
    expect(events.filter((event) => event.startsWith("append"))).toHaveLength(3);
    expect(events.join(",")).not.toMatch(/append history\.jsonl,append/u);
    const lines = (await logLines(projectPath(id))) as Transaction[];
    expect(historyCursor(lines).ok).toBe(true);
    expect(value(await two.undo(id)).site.name).toBe("B");
  });

  it("notices a change written by another process, and builds on it", async () => {
    const first = makeStore(dataDir);
    const { id } = await newProject(first);
    value(await first.applyTransaction(id, rename("A")));
    const other = makeStore(dataDir);
    value(await other.applyTransaction(id, rename("B")));
    expect(value(await first.readProject(id)).site.name).toBe("B");
    const third = value(await first.applyTransaction(id, rename("C")));
    expect(third.transaction.inverse).toEqual([{ type: "setSiteName", name: "B" }]);
    expect(historyCursor((await logLines(projectPath(id))) as Transaction[]).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("sites saved by another builder", () => {
  /** A made-up earlier shape: version 0 had no list of details to check. */
  const migrations = {
    0: (site: Readonly<Record<string, unknown>>) => ({
      ...site,
      schemaVersion: 1,
      unconfirmed: [],
    }),
  };

  function versionZero(): Record<string, unknown> {
    const site = makeBakerySite() as unknown as Record<string, unknown>;
    delete site.unconfirmed;
    return { ...site, schemaVersion: 0 };
  }

  async function projectWithSite(site: unknown): Promise<string> {
    const { id } = await newProject(makeStore(dataDir));
    await writeFile(
      path.join(projectPath(id), "site.json"),
      JSON.stringify({ format: 1, after: null, site }),
    );
    return id;
  }

  it("migrates an older site on reading, serves it, and saves it with the next change", async () => {
    const id = await projectWithSite(versionZero());
    const siteFile = path.join(projectPath(id), "site.json");
    const store = makeStore(dataDir, { migrations });
    const view = value(await store.readProject(id));
    expect(view.site).toStrictEqual({ ...makeBakerySite(), unconfirmed: [] });
    // Reading changes nothing on disk; the next change writes the migrated site.
    expect(
      (JSON.parse(await readFile(siteFile, "utf8")) as { site: { schemaVersion: number } }).site
        .schemaVersion,
    ).toBe(0);
    const changed = value(await store.applyTransaction(id, rename("A")));
    const saved = JSON.parse(await readFile(siteFile, "utf8")) as { site: Site };
    expect(saved.site).toStrictEqual(changed.site);
    expect(saved.site).toMatchObject({ schemaVersion: 1, unconfirmed: [], name: "A" });
    expect(value(await makeStore(dataDir).readProject(id)).site).toStrictEqual(changed.site);
  });

  it("migrates the site inside a saved version when it is read", async () => {
    const store = makeStore(dataDir, { migrations });
    const { id } = await newProject(store);
    const old = { id: "ver_old", name: "Old", at: "2026-01-01T00:00:00.000Z", site: versionZero() };
    await writeFile(path.join(projectPath(id), "versions", "ver_old.json"), JSON.stringify(old));
    expect(value(await store.listVersions(id)).versions).toEqual([
      { id: "ver_old", name: "Old", at: old.at },
    ]);
    expect(value(await store.readVersion(id, "ver_old")).site).toStrictEqual({
      ...makeBakerySite(),
      unconfirmed: [],
    });
    value(await store.applyTransaction(id, rename("A")));
    expect(value(await store.restoreVersion(id, "ver_old")).site.name).toBe(bakerySite.name);
    // Without the migration, the old version can't be read.
    expect(errorOf(await makeStore(dataDir).readVersion(id, "ver_old")).code).toBe(
      "damaged-version",
    );
  });

  it("can't read an older site no migration starts from", async () => {
    const id = await projectWithSite(versionZero());
    expect(errorOf(await makeStore(dataDir).readProject(id)).code).toBe("damaged-project");
  });

  it("refuses a site, a version or a record from a newer builder, changing nothing", async () => {
    const id = await projectWithSite({ ...makeBakerySite(), schemaVersion: 2 });
    const before = await snapshot(dataDir);
    expect(errorOf(await makeStore(dataDir).readProject(id))).toEqual({
      code: "newer-format",
      message: messages.newerProject,
    });
    expect(errorOf(await makeStore(dataDir).applyTransaction(id, rename("A"))).code).toBe(
      "newer-format",
    );
    expect(await snapshot(dataDir)).toEqual(before);

    const other = await newProject(makeStore(dataDir));
    const dir = projectPath(other.id);
    await writeFile(
      path.join(dir, "versions", "ver_new.json"),
      JSON.stringify({
        id: "ver_new",
        name: "New",
        at: "2026-01-01T00:00:00.000Z",
        site: { schemaVersion: 2 },
      }),
    );
    expect(errorOf(await makeStore(dataDir).readVersion(other.id, "ver_new"))).toEqual({
      code: "newer-format",
      message: messages.newerVersion,
    });
    const record = JSON.parse(await readFile(path.join(dir, "project.json"), "utf8")) as object;
    await writeFile(path.join(dir, "project.json"), JSON.stringify({ ...record, format: 2 }));
    expect(errorOf(await makeStore(dataDir).readProject(other.id)).code).toBe("newer-format");
    await writeFile(path.join(dir, "project.json"), JSON.stringify(record));
    await writeFile(path.join(dir, "site.json"), JSON.stringify({ format: 2 }));
    expect(errorOf(await makeStore(dataDir).readProject(other.id)).code).toBe("newer-format");
  });
});

// ---------------------------------------------------------------------------

describe("nothing throws", () => {
  it("answers every method with a plain error when storage fails", async () => {
    const { id } = await newProject(makeStore(dataDir));
    const failing: StoreFs = Object.fromEntries(
      Object.keys(nodeStoreFs).map((step) => [
        step,
        () =>
          Promise.reject(Object.assign(new Error(`EIO: i/o error, ${dataDir}`), { code: "EIO" })),
      ]),
    ) as unknown as StoreFs;
    const store = makeStore(dataDir, { fs: failing });
    const results = await Promise.all<Result<unknown, StoreError>>([
      store.listProjects(),
      store.createProject({ site: bakerySite }),
      store.readProject(id),
      store.deleteProject(id),
      store.applyTransaction(id, rename("A")),
      store.undo(id),
      store.redo(id),
      store.historyCursor(id),
      store.listVersions(id),
      store.readVersion(id, "ver_abc"),
      store.createVersion(id, { name: "A" }),
      store.restoreVersion(id, "ver_abc"),
    ]);
    for (const result of results) {
      const error = errorOf(result);
      expect(error.code).toBe("storage-failed");
      expectPlain(error);
      expect(error.message).not.toContain(dataDir);
      expect(error.detail).toMatch(/: EIO$/u);
      expect(error.detail).not.toContain(dataDir);
    }
  });

  it("answers with a fault for a clock or a random source that breaks its promise, writing nothing", async () => {
    const { id } = await newProject(makeStore(dataDir));
    const before = await snapshot(dataDir);
    const badClock = makeStore(dataDir, { now: () => new Date(Number.NaN) });
    expect(errorOf(await badClock.applyTransaction(id, rename("A"))).code).toBe("fault");
    const badRandom = makeStore(dataDir, { random: () => 2 });
    expect(errorOf(await badRandom.applyTransaction(id, rename("A"))).code).toBe("fault");
    expect(errorOf(await badRandom.createProject({ site: bakerySite })).code).toBe("fault");
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("writes every message and notice for the person", () => {
    for (const message of Object.values(messages)) expectPlain({ message });
    for (const notice of Object.values(notices)) expectPlain(notice);
  });
});
