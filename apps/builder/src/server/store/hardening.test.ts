// @vitest-environment node
//
// What M1-T04's two reviews left (M1-T14): the notices told from the files, the
// description never written over unless it was read and found wrong, the
// working folders cleared, the flushes after a rename treated as best effort,
// and anything that is not a regular file refused without waiting.
import { appendFile, lstat, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { seededRandom, type ChangeInput, type Transaction } from "@builder/site-model";
import { bakerySite, minimalSite, testRegistry } from "@builder/site-model/fixtures";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  createFileProjectStore,
  createStoreMemory,
  maxCachedProjects,
  type StoreMemory,
} from "./file-store";
import { nodeStoreFs, type StoreFs } from "./fs-seam";
import { messages, notices } from "./messages";
import {
  errorOf,
  logLines,
  makeFifo,
  makeSocket,
  makeStore,
  makeTempDir,
  recordingFs,
  removeDir,
  steppingClock,
  unblockFifos,
  value,
  withinTime,
} from "./test-support";

let dataDir: string;

beforeEach(async () => {
  dataDir = await makeTempDir();
});

afterEach(async () => {
  await unblockFifos();
  await removeDir(dataDir);
});

const rename = (name: string): ChangeInput => ({
  actor: "owner",
  label: `Renamed to ${name}`,
  ops: [{ type: "setSiteName", name }],
});

const projectPath = (id: string) => path.join(dataDir, "projects", id);

const ioError = (code: string): Error => Object.assign(new Error(code), { code });

/** A project with two confirmed changes, "A" then "B". */
async function projectWithTwoChanges(): Promise<{ id: string; dir: string; createdAt: string }> {
  const store = makeStore(dataDir);
  const view = value(await store.createProject({ site: bakerySite }));
  value(await store.applyTransaction(view.id, rename("A")));
  value(await store.applyTransaction(view.id, rename("B")));
  return { id: view.id, dir: projectPath(view.id), createdAt: view.createdAt };
}

const tearLastLine = (dir: string) => appendFile(path.join(dir, "history.jsonl"), '{"half":');

async function damageFirstLine(dir: string): Promise<void> {
  const file = path.join(dir, "history.jsonl");
  const lines = (await readFile(file, "utf8")).split("\n");
  lines[0] = "#damaged";
  await writeFile(file, lines.join("\n"));
}

/** Node's file system, with `step` failing (once, or every time) for paths ending in `suffix`. */
function failingFs(
  step: "stat" | "readLimited" | "writeNew" | "rename" | "removeFile" | "syncDir" | "append",
  suffix: string,
  options: { once?: boolean; code?: string; skip?: number } = {},
): StoreFs {
  let failed = false;
  let skipped = 0;
  const steps = nodeStoreFs as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const real = (...args: unknown[]) =>
    (steps[step] as (...given: unknown[]) => Promise<unknown>)(...args);
  return {
    ...nodeStoreFs,
    [step]: async (...args: unknown[]) => {
      const at = args[0] as string;
      const skipping = at.endsWith(suffix) && skipped < (options.skip ?? 0);
      if (skipping) skipped += 1;
      if (!skipping && at.endsWith(suffix) && !(options.once === true && failed)) {
        failed = true;
        throw ioError(options.code ?? "EIO");
      }
      return real(...args);
    },
  };
}

const markers = async (dir: string) =>
  (await readdir(dir)).filter((name) => name.endsWith(".untold")).sort();

// ---------------------------------------------------------------------------

describe("what happened on opening is told once, from the files (points 1 and 7)", () => {
  it("a change set aside is told even when the opening fails after setting it aside", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await tearLastLine(dir);
    // The last look at the log, after the line was set aside, fails.
    const failing = makeStore(dataDir, { fs: failingFs("stat", "history.jsonl") });
    expect(errorOf(await failing.readProject(id)).code).toBe("storage-failed");
    expect(await logLines(dir)).toHaveLength(2);

    const restarted = makeStore(dataDir);
    expect(value(await restarted.readProject(id)).notices).toEqual([notices.changeSetAside]);
    expect(value(await restarted.readProject(id)).notices).toEqual([]);
    expect(value(await makeStore(dataDir).readProject(id)).notices).toEqual([]);
    expect(await markers(dir)).toEqual([]);
  });

  it("a change set aside is told even when rewriting the site after it fails", async () => {
    const { id, dir } = await projectWithTwoChanges();
    // C's line appended, and the server stopped before its site was written.
    const stopped = recordingFs(
      (call) => call.step === "writeNew" && call.paths.some((at) => at.includes(".site.json.")),
    );
    expect(
      (await makeStore(dataDir, { fs: stopped.fs }).applyTransaction(id, rename("C"))).ok,
    ).toBe(false);
    expect(await logLines(dir)).toHaveLength(3);
    await tearLastLine(dir);

    // Opening brings C forward and sets the torn line aside; writing the site then fails.
    const failing = makeStore(dataDir, { fs: failingFs("writeNew", ".tmp") });
    expect(errorOf(await failing.readProject(id))).toMatchObject({
      code: "storage-failed",
      message: messages.openWriteFailed,
    });

    const view = value(await makeStore(dataDir).readProject(id));
    expect(view).toMatchObject({ site: { name: "C" }, notices: [notices.changeSetAside] });
    expect(value(await makeStore(dataDir).readProject(id)).notices).toEqual([]);
  });

  it("a history reset is told even when the opening fails after the reset", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await damageFirstLine(dir);
    // The reset looks for the log once; the look after the reset fails.
    const failing = makeStore(dataDir, { fs: failingFs("stat", "history.jsonl", { skip: 1 }) });
    expect(errorOf(await failing.readProject(id)).code).toBe("storage-failed");
    expect((await readdir(dir)).some((name) => name.startsWith("history.damaged-"))).toBe(true);

    const restarted = makeStore(dataDir);
    const view = value(await restarted.readProject(id));
    expect(view).toMatchObject({
      site: { name: "B" },
      cursor: {},
      notices: [notices.historyReset],
    });
    expect(value(await makeStore(dataDir).readProject(id)).notices).toEqual([]);
  });

  it.each([
    ["a change set aside", tearLastLine, notices.changeSetAside],
    ["a history reset", damageFirstLine, notices.historyReset],
  ] as const)(
    "%s by a listing is told at the opening after a restart",
    async (_, damage, notice) => {
      const { id, dir } = await projectWithTwoChanges();
      await damage(dir);
      // The description is missing, so the listing opens the project and recovers it.
      await rm(path.join(dir, "project.json"));
      const listed = value(await makeStore(dataDir).listProjects());
      expect(listed).toEqual([expect.objectContaining({ id, state: "ready", name: "B" })]);

      const restarted = makeStore(dataDir);
      expect(value(await restarted.readProject(id)).notices).toEqual([notice]);
      expect(value(await restarted.readProject(id)).notices).toEqual([]);
      expect(value(await makeStore(dataDir).readProject(id)).notices).toEqual([]);
    },
  );

  it("a listing's recovery in the same process is told at the opening, once", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await tearLastLine(dir);
    await rm(path.join(dir, "project.json"));
    const store = makeStore(dataDir);
    value(await store.listProjects());
    expect(value(await store.readProject(id)).notices).toEqual([notices.changeSetAside]);
    expect(value(await store.readProject(id)).notices).toEqual([]);
  });

  it("is told with the first answer that succeeds, not lost on a refusal", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await tearLastLine(dir);
    const store = makeStore(dataDir);
    expect(errorOf(await store.applyTransaction(id, rename(""))).code).toBe("refused");
    expect(value(await makeStore(dataDir).applyTransaction(id, rename("C"))).notices).toEqual([
      notices.changeSetAside,
    ]);
    expect(value(await makeStore(dataDir).readProject(id)).notices).toEqual([]);
  });

  it("is told again, rather than never, when the record of the telling can't be removed", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await tearLastLine(dir);
    const stuck = makeStore(dataDir, { fs: failingFs("removeFile", ".untold") });
    expect(value(await stuck.readProject(id)).notices).toEqual([notices.changeSetAside]);
    expect(value(await stuck.readProject(id)).notices).toEqual([]);
    expect(await markers(dir)).toEqual(["history.set-aside.untold"]);
    expect(value(await makeStore(dataDir).readProject(id)).notices).toEqual([
      notices.changeSetAside,
    ]);
    expect(await markers(dir)).toEqual([]);
  });

  it("tells both, in order, when both happened before the person was told", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await tearLastLine(dir);
    await rm(path.join(dir, "project.json"));
    value(await makeStore(dataDir).listProjects());
    await damageFirstLine(dir);
    expect(value(await makeStore(dataDir).readProject(id)).notices).toEqual([
      notices.changeSetAside,
      notices.historyReset,
    ]);
  });
});

// ---------------------------------------------------------------------------

describe("the description is written over only when it was read and found wrong (point 6)", () => {
  const recordFile = (dir: string) => path.join(dir, "project.json");

  it("a read of a good description that fails once leaves it byte for byte, and the project is served", async () => {
    const { id, dir, createdAt } = await projectWithTwoChanges();
    const before = await readFile(recordFile(dir));
    for (const code of ["EIO", "EMFILE", "EACCES"]) {
      const store = makeStore(dataDir, {
        fs: failingFs("readLimited", "project.json", { once: true, code }),
      });
      const view = value(await store.readProject(id));
      expect(view.site.name).toBe("B");
      expect(await readFile(recordFile(dir))).toEqual(before);
      // The read is tried again on the next use, and the description is the one on disk.
      expect(value(await store.readProject(id)).createdAt).toBe(createdAt);
      expect(await readFile(recordFile(dir))).toEqual(before);
    }
  });

  it("a change made just after such a read doesn't write over the description; the next opening brings its name in line", async () => {
    const { id, dir, createdAt } = await projectWithTwoChanges();
    const before = await readFile(recordFile(dir));
    const store = makeStore(dataDir, {
      fs: failingFs("readLimited", "project.json", { once: true }),
    });
    const changed = value(await store.applyTransaction(id, rename("C")));
    expect(changed.site.name).toBe("C");
    expect(await readFile(recordFile(dir))).toEqual(before);

    const reopened = value(await makeStore(dataDir).readProject(id));
    expect(reopened).toMatchObject({ name: "C", createdAt });
    expect(JSON.parse(await readFile(recordFile(dir), "utf8"))).toMatchObject({
      name: "C",
      createdAt,
    });
  });

  it("never writes over a description from a newer builder, even one over its limit", async () => {
    const { id, dir } = await projectWithTwoChanges();
    const record = JSON.parse(await readFile(recordFile(dir), "utf8")) as Record<string, unknown>;
    const newer = JSON.stringify({ ...record, format: 2, settings: { notes: "x".repeat(70_000) } });
    await writeFile(recordFile(dir), newer);
    const before = await readFile(recordFile(dir));

    const store = makeStore(dataDir);
    expect(value(await store.listProjects())).toEqual([
      expect.objectContaining({ id, state: "ready", name: "B" }),
    ]);
    expect(value(await store.readProject(id)).site.name).toBe("B");
    expect(value(await store.applyTransaction(id, rename("C"))).site.name).toBe("C");
    expect(value(await makeStore(dataDir).readProject(id)).name).toBe("C");
    expect(await readFile(recordFile(dir))).toEqual(before);

    // Under its limit, a newer one is refused, and left as it is.
    const small = JSON.stringify({ ...record, format: 2 });
    await writeFile(recordFile(dir), small);
    expect(value(await makeStore(dataDir).listProjects())).toEqual([
      { id, state: "damaged", message: messages.newerProject },
    ]);
    expect(errorOf(await makeStore(dataDir).applyTransaction(id, rename("D"))).code).toBe(
      "newer-format",
    );
    expect(await readFile(recordFile(dir), "utf8")).toBe(small);
  });

  it("never writes over a description over its limit", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await writeFile(recordFile(dir), "x".repeat(2000));
    const store = makeStore(dataDir, { limits: { projectRecord: 1000 } });
    expect(value(await store.readProject(id)).name).toBe("B");
    expect(value(await store.applyTransaction(id, rename("C"))).site.name).toBe("C");
    expect(await readFile(recordFile(dir), "utf8")).toBe("x".repeat(2000));
  });

  it("writes back one that was read and found missing, not JSON, the wrong shape or another project's", async () => {
    const { id, dir, createdAt } = await projectWithTwoChanges();
    const record = JSON.parse(await readFile(recordFile(dir), "utf8")) as Record<string, unknown>;
    for (const damage of [
      undefined,
      "{ nope",
      JSON.stringify({ ...record, settings: [] }),
      JSON.stringify({ ...record, id: "proj_0000000000" }),
    ]) {
      if (damage === undefined) await rm(recordFile(dir));
      else await writeFile(recordFile(dir), damage);
      value(await makeStore(dataDir).readProject(id));
      expect(JSON.parse(await readFile(recordFile(dir), "utf8"))).toMatchObject({
        id,
        name: "B",
      });
    }
    // Rebuilt from the first change's time, not the creation's: only the log keeps a time.
    expect(
      createdAt <
        (JSON.parse(await readFile(recordFile(dir), "utf8")) as { createdAt: string }).createdAt,
    ).toBe(true);
  });

  it("rebuilds the time from the first readable line of a log the opening sets aside as damaged", async () => {
    const { id, dir } = await projectWithTwoChanges();
    const second = (await logLines(dir))[1] as Transaction;
    await rm(recordFile(dir));
    await damageFirstLine(dir);
    const view = value(await makeStore(dataDir).readProject(id));
    expect(view).toMatchObject({ createdAt: second.at, notices: [notices.historyReset] });
    expect(JSON.parse(await readFile(recordFile(dir), "utf8"))).toMatchObject({
      createdAt: second.at,
    });
  });

  it("brings a stale name in the description in line when the project is opened", async () => {
    const { id, dir } = await projectWithTwoChanges();
    const record = JSON.parse(await readFile(recordFile(dir), "utf8")) as Record<string, unknown>;
    await writeFile(recordFile(dir), JSON.stringify({ ...record, name: "Old name" }));
    expect(value(await makeStore(dataDir).readProject(id)).name).toBe("B");
    expect(JSON.parse(await readFile(recordFile(dir), "utf8"))).toStrictEqual({
      ...record,
      name: "B",
    });
  });
});

// ---------------------------------------------------------------------------

describe("anything that is not a regular file is refused without waiting (point 13)", () => {
  it("a pipe in place of the description: the list and the site are served at once, and the pipe is left", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await rm(path.join(dir, "project.json"));
    await makeFifo(path.join(dir, "project.json"));
    const store = makeStore(dataDir);
    expect(value(await withinTime(store.listProjects()))).toEqual([
      expect.objectContaining({ id, state: "ready", name: "B" }),
    ]);
    expect(value(await withinTime(makeStore(dataDir).readProject(id))).site.name).toBe("B");
    expect(value(await withinTime(store.applyTransaction(id, rename("C")))).site.name).toBe("C");
    expect((await lstat(path.join(dir, "project.json"))).isFIFO()).toBe(true);
  });

  it("a pipe in place of the site or the log: the list says so at once, and the others are listed", async () => {
    const other = await projectWithTwoChanges();
    for (const name of ["site.json", "history.jsonl"]) {
      const { id, dir } = await projectWithTwoChanges();
      await rm(path.join(dir, "project.json"));
      await rm(path.join(dir, name));
      await makeFifo(path.join(dir, name));
      const listed = value(await withinTime(makeStore(dataDir).listProjects()));
      expect(listed).toContainEqual({ id, state: "damaged", message: messages.damagedProject });
      expect(listed).toContainEqual(expect.objectContaining({ id: other.id, state: "ready" }));
      const error = errorOf(await withinTime(makeStore(dataDir).readProject(id)));
      expect(error).toMatchObject({ code: "storage-failed", message: messages.damagedProject });
      expect(error.detail).toMatch(/not a regular file$/u);
      await rm(projectPath(id), { recursive: true });
    }
  });

  it("a socket in place of the description is refused at once", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await rm(path.join(dir, "project.json"));
    const socket = await makeSocket(path.join(dir, "project.json"));
    try {
      expect(value(await withinTime(makeStore(dataDir).listProjects()))).toEqual([
        expect.objectContaining({ id, state: "ready", name: "B" }),
      ]);
    } finally {
      await socket.close();
    }
  });

  it("a pipe in place of a saved version: listed as one that couldn't be opened, at once", async () => {
    const { id, dir } = await projectWithTwoChanges();
    const store = makeStore(dataDir);
    const kept = value(await store.createVersion(id, { name: "Kept" }));
    await makeFifo(path.join(dir, "versions", "ver_pipe.json"));
    const listed = value(await withinTime(makeStore(dataDir).listVersions(id)));
    expect(listed.versions).toEqual([kept]);
    expect(listed.notices).toHaveLength(1);
    expect(errorOf(await withinTime(store.readVersion(id, "ver_pipe"))).code).toBe(
      "damaged-version",
    );
  });

  it("a pipe in place of the side file: opening a project with a torn line answers at once", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await tearLastLine(dir);
    await makeFifo(path.join(dir, "history.set-aside.jsonl"));
    expect(errorOf(await withinTime(makeStore(dataDir).readProject(id)))).toMatchObject({
      code: "storage-failed",
      message: messages.openWriteFailed,
    });
    // Nothing was cut: the torn line is still there to be set aside once the pipe is gone.
    await rm(path.join(dir, "history.set-aside.jsonl"));
    expect(value(await makeStore(dataDir).readProject(id))).toMatchObject({
      site: { name: "B" },
      notices: [notices.changeSetAside],
    });
  });
});

// ---------------------------------------------------------------------------

describe("projects stopped while being made are cleared (point 2)", () => {
  const workFolders = async () => (await readdir(path.join(dataDir, "tmp"))).sort();

  it("the next project made clears a working folder a stopped one left, and nothing else", async () => {
    const stopped = recordingFs(
      (call) => call.step === "writeNew" && call.paths.some((at) => at.endsWith("site.json")),
    );
    expect(
      (await makeStore(dataDir, { fs: stopped.fs }).createProject({ site: bakerySite })).ok,
    ).toBe(false);
    const left = await workFolders();
    expect(left).toHaveLength(1);
    await writeFile(path.join(dataDir, "tmp", "notes.txt"), "kept");

    const made = value(await makeStore(dataDir).createProject({ site: minimalSite }));
    expect(await workFolders()).toEqual(["notes.txt"]);
    expect(value(await makeStore(dataDir).listProjects()).map((summary) => summary.id)).toEqual([
      made.id,
    ]);
  });

  it("leaves the working folder of a project being made at the same moment", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let holding = true;
    const fs: StoreFs = {
      ...nodeStoreFs,
      async writeNew(at, data) {
        if (holding && at.endsWith("site.json")) {
          holding = false;
          await held;
        }
        await nodeStoreFs.writeNew(at, data);
      },
    };
    const store = makeStore(dataDir, { fs });
    const first = store.createProject({ site: bakerySite });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const second = value(await store.createProject({ site: minimalSite }));
    release();
    const made = value(await first);
    expect(
      value(await makeStore(dataDir).listProjects())
        .map((summary) => summary.id)
        .sort(),
    ).toEqual([made.id, second.id].sort());
    expect(await workFolders()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

describe("the data folder's own folders, made for the first time, are flushed (point 3)", () => {
  it("flushes the data folder after making projects/ and tmp/, and after making trash/", async () => {
    const recorded = recordingFs();
    const store = makeStore(dataDir, { fs: recorded.fs });
    const { id } = value(await store.createProject({ site: bakerySite }));
    const steps = recorded.calls.map(
      (call) => `${call.step} ${path.relative(dataDir, call.paths[0] ?? "") || "."}`,
    );
    const after = (made: string) => steps[steps.indexOf(`makeDir ${made}`) + 1];
    expect(after("tmp")).toBe("syncDir .");
    expect(after("projects")).toBe("syncDir .");

    recorded.calls.length = 0;
    value(await store.createProject({ site: minimalSite }));
    expect(recorded.calls.filter((call) => call.step === "makeDir")).toHaveLength(2);

    recorded.calls.length = 0;
    value(await store.deleteProject(id));
    const deleting = recorded.calls.map(
      (call) => `${call.step} ${path.relative(dataDir, call.paths[0] ?? "") || "."}`,
    );
    expect(deleting[deleting.indexOf("makeDir trash") + 1]).toBe("syncDir .");
  });
});

// ---------------------------------------------------------------------------

describe("a site replaced behind the store's back is read again (point 5)", () => {
  it("serves the site on disk, not the one in memory, and builds the next change on it", async () => {
    const { id, dir } = await projectWithTwoChanges();
    const store = makeStore(dataDir);
    expect(value(await store.readProject(id)).site.name).toBe("B");
    const record = JSON.parse(await readFile(path.join(dir, "site.json"), "utf8")) as {
      site: Record<string, unknown>;
    };
    await writeFile(
      path.join(dir, "site.json"),
      JSON.stringify({ ...record, site: { ...record.site, name: "From a backup" } }),
    );
    expect(value(await store.readProject(id)).site.name).toBe("From a backup");
    const changed = value(await store.applyTransaction(id, rename("C")));
    expect(changed.transaction.inverse).toEqual([{ type: "setSiteName", name: "From a backup" }]);
  });
});

// ---------------------------------------------------------------------------

describe("messages for what doesn't pass with time (point 8)", () => {
  it("say what to do when trying again keeps failing, true to what the builder knows of the cause", () => {
    for (const message of [messages.projectUnreadable, messages.openWriteFailed]) {
      expect(message).toContain("If it keeps happening, restart the builder.");
      // A version is offered only if one was saved; none is assumed.
      expect(message).toContain("if you saved a version of this site, you can carry on from that");
      expect(message).not.toContain("a version you saved");
    }
    // A write failed: the place may refuse changes, and a new site from a version is written there too.
    expect(messages.openWriteFailed).toContain(
      "If that doesn't help, the place it keeps your sites may be damaged or locked against changes; once that's put right, if you saved a version of this site, you can carry on from that.",
    );
    // A read failed: this site's own files, or the place. The version comes first, the repair only if that fails too.
    expect(messages.projectUnreadable).toContain(
      "If that doesn't help, and if you saved a version of this site, you can carry on from that; if that doesn't work either, the place it keeps your sites may be damaged or locked, and needs putting right first.",
    );
    expect(messages.projectUnreadable).not.toContain("once that's put right");
    // Only this site's files are damaged: no repair to wait for, and no retrying what can't pass.
    expect(messages.damagedProject).toContain(
      "If you saved a version of it, you can carry on from that.",
    );
    expect(messages.damagedProject).not.toMatch(/put right|try again/iu);
  });

  it("a read that fails while listing can't tell this site's files from the place, and says so in the list", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await rm(path.join(dir, "project.json"));
    const store = makeStore(dataDir, { fs: failingFs("readLimited", "site.json") });
    expect(value(await store.listProjects())).toEqual([
      { id, state: "damaged", message: messages.projectUnreadable },
    ]);
  });

  it("a recovery that can't be written on a disk that refuses writes says so in the list, with that next step", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await rm(path.join(dir, "project.json"));
    await tearLastLine(dir);
    const refuse = () => Promise.reject(ioError("EROFS"));
    const readOnly: StoreFs = {
      ...nodeStoreFs,
      append: refuse,
      writeNew: refuse,
      rename: refuse,
      truncate: refuse,
      makeDir: refuse,
      removeFile: refuse,
    };
    expect(value(await makeStore(dataDir, { fs: readOnly }).listProjects())).toEqual([
      { id, state: "damaged", message: messages.openWriteFailed },
    ]);
  });
});

// ---------------------------------------------------------------------------

describe("a folder that can't be flushed after a rename never reports a change that stands as failed (point 9)", () => {
  const noFlush = (only?: string): StoreFs => ({
    ...nodeStoreFs,
    syncDir: (at) =>
      only === undefined || path.basename(at) === only
        ? Promise.reject(ioError("EIO"))
        : nodeStoreFs.syncDir(at),
  });

  it.each([["every folder"], ["projects"]])(
    "a new site is reported as made, and made once (%s)",
    async (which) => {
      const fs = noFlush(which === "every folder" ? undefined : which);
      if (which === "every folder") {
        // Flushing the working folder comes before the rename, so a failure there is a failed creation.
        expect(
          errorOf(await makeStore(dataDir, { fs }).createProject({ site: bakerySite })).code,
        ).toBe("storage-failed");
        expect(value(await makeStore(dataDir).listProjects())).toEqual([]);
        return;
      }
      const made = value(await makeStore(dataDir, { fs }).createProject({ site: bakerySite }));
      expect(value(await makeStore(dataDir).listProjects()).map((summary) => summary.id)).toEqual([
        made.id,
      ]);
    },
  );

  it.each([["every folder"], ["projects"], ["trash"]])(
    "a delete is reported as done, and the site is in the trash (%s)",
    async (which) => {
      const { id } = await projectWithTwoChanges();
      const fs = noFlush(which === "every folder" ? undefined : which);
      expect(value(await makeStore(dataDir, { fs }).deleteProject(id))).toEqual({ id });
      expect(errorOf(await makeStore(dataDir).readProject(id)).code).toBe("unknown-project");
      expect(
        (await readdir(path.join(dataDir, "trash"))).some((name) => name.startsWith(`${id}.`)),
      ).toBe(true);
    },
  );
});

// ---------------------------------------------------------------------------

describe("tests for what the reviews' mutations showed untested (point 10)", () => {
  it("a listing that opens a project waits for a change being appended to it", async () => {
    const { id, dir } = await projectWithTwoChanges();
    // A description that can never be read, so that the listing opens the project.
    await rm(path.join(dir, "project.json"));
    await mkdir(path.join(dir, "project.json"));
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let holding = false;
    const order: string[] = [];
    const fs: StoreFs = {
      ...nodeStoreFs,
      async append(at, data) {
        if (holding && at.endsWith("history.jsonl")) {
          holding = false;
          // Half the line is on disk while the rest waits.
          const half = Math.floor(data.byteLength / 2);
          await nodeStoreFs.append(at, data.subarray(0, half));
          order.push("half appended");
          await held;
          await nodeStoreFs.append(at, data.subarray(half));
          order.push("appended");
          return;
        }
        await nodeStoreFs.append(at, data);
      },
    };
    const store = makeStore(dataDir, { fs });
    value(await store.readProject(id));
    holding = true;
    const change = store.applyTransaction(id, rename("C"));
    await new Promise((resolve) => setTimeout(resolve, 30));
    const listing = store.listProjects().then((result) => {
      order.push("listed");
      return result;
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    release();
    expect(value(await change).site.name).toBe("C");
    expect(value(await listing)).toEqual([expect.objectContaining({ id, name: "C" })]);
    expect(order).toEqual(["half appended", "appended", "listed"]);
    expect(await readdir(dir)).not.toContain("history.set-aside.jsonl");
    const lines = (await logLines(dir)) as Transaction[];
    expect(lines).toHaveLength(3);
    expect(value(await makeStore(dataDir).readProject(id))).toMatchObject({
      site: { name: "C" },
      notices: [],
    });
  });

  it("a history reset that can't be written says so in words true for opening", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await damageFirstLine(dir);
    const error = errorOf(
      await makeStore(dataDir, { fs: failingFs("rename", "history.jsonl") }).readProject(id),
    );
    expect(error).toMatchObject({ code: "storage-failed", message: messages.openWriteFailed });
    expect(value(await makeStore(dataDir).readProject(id))).toMatchObject({
      site: { name: "B" },
      notices: [notices.historyReset],
    });
  });

  it("a site that can't be rewritten after bringing it forward says so in words true for opening", async () => {
    const { id, dir } = await projectWithTwoChanges();
    const stopped = recordingFs(
      (call) => call.step === "writeNew" && call.paths.some((at) => at.includes(".site.json.")),
    );
    expect(
      (await makeStore(dataDir, { fs: stopped.fs }).applyTransaction(id, rename("C"))).ok,
    ).toBe(false);
    const error = errorOf(
      await makeStore(dataDir, { fs: failingFs("writeNew", ".tmp") }).readProject(id),
    );
    expect(error).toMatchObject({ code: "storage-failed", message: messages.openWriteFailed });
    expect(value(await makeStore(dataDir).readProject(id)).site.name).toBe("C");
    expect(await logLines(dir)).toHaveLength(3);
  });

  it("a stray temporary file that can't be removed says so in words true for opening", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await writeFile(path.join(dir, ".site.json.leftover.tmp"), "{}");
    const error = errorOf(
      await makeStore(dataDir, { fs: failingFs("removeFile", ".tmp") }).readProject(id),
    );
    expect(error).toMatchObject({ code: "storage-failed", message: messages.openWriteFailed });
    expect(value(await makeStore(dataDir).readProject(id)).site.name).toBe("B");
    expect(await readdir(dir)).not.toContain(".site.json.leftover.tmp");
  });
});

// ---------------------------------------------------------------------------

describe("a description that can't be written back (point 12)", () => {
  async function folderForRecord(dir: string): Promise<void> {
    await rm(path.join(dir, "project.json"));
    await mkdir(path.join(dir, "project.json"));
  }

  it("serves and lists the site's new name after a rename", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await folderForRecord(dir);
    const store = makeStore(dataDir);
    expect(value(await store.applyTransaction(id, rename("C"))).site.name).toBe("C");
    expect(value(await store.readProject(id)).name).toBe("C");
    expect(value(await store.listProjects())).toEqual([expect.objectContaining({ id, name: "C" })]);
  });

  it("is opened again by listings once more of them than are kept in memory are listed (documented)", async () => {
    const ids: string[] = [];
    for (let made = 0; made <= maxCachedProjects; made += 1) {
      const view = value(await makeStore(dataDir).createProject({ site: bakerySite }));
      await folderForRecord(projectPath(view.id));
      ids.push(view.id);
    }
    let logReads = 0;
    const fs: StoreFs = {
      ...nodeStoreFs,
      async readLimited(at, limit) {
        if (at.endsWith("history.jsonl")) logReads += 1;
        return nodeStoreFs.readLimited(at, limit);
      },
    };
    const store = makeStore(dataDir, { fs, memory: createStoreMemory() });
    expect(value(await store.listProjects())).toHaveLength(ids.length);
    logReads = 0;
    value(await store.listProjects());
    // What docs/architecture.md says a data folder like this costs.
    expect(logReads).toBe(ids.length);
  });
});

// ---------------------------------------------------------------------------

describe("what M1-T14's review left (M1-T12)", () => {
  it.each([
    ["a change set aside", tearLastLine, "history.set-aside.untold", notices.changeSetAside],
    ["a history reset", damageFirstLine, "history.reset.untold", notices.historyReset],
  ] as const)(
    "%s: a marker that can't be written stops the opening, and the next opening tells (point 1)",
    async (_, damage, marker, notice) => {
      const { id, dir } = await projectWithTwoChanges();
      await damage(dir);
      const failing = makeStore(dataDir, { fs: failingFs("append", marker, { once: true }) });
      expect(errorOf(await failing.readProject(id))).toMatchObject({
        code: "storage-failed",
        message: messages.openWriteFailed,
      });
      // The step the marker stands for didn't happen either.
      expect(await markers(dir)).toEqual([]);
      expect((await readdir(dir)).filter((name) => name.startsWith("history.damaged-"))).toEqual(
        [],
      );
      expect(await readdir(dir)).not.toContain("history.set-aside.jsonl");

      expect(value(await makeStore(dataDir).readProject(id))).toMatchObject({
        site: { name: "B" },
        notices: [notice],
      });
      expect(value(await makeStore(dataDir).readProject(id)).notices).toEqual([]);
    },
  );

  it("a reset whose flush of the project's folder fails stops the opening, and the next opening tells (point 3)", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await damageFirstLine(dir);
    const failing = makeStore(dataDir, { fs: failingFs("syncDir", id) });
    expect(errorOf(await failing.readProject(id))).toMatchObject({
      code: "storage-failed",
      message: messages.openWriteFailed,
    });
    expect(value(await makeStore(dataDir).readProject(id))).toMatchObject({
      site: { name: "B" },
      cursor: {},
      notices: [notices.historyReset],
    });
  });

  it("completes the process's memory left by an earlier version of the store (point 5)", async () => {
    const key = Symbol.for("@builder/app/project-store-memory");
    const holder = globalThis as unknown as Record<symbol, Map<string, unknown> | undefined>;
    const all = (holder[key] ??= new Map<string, unknown>());
    // As M1-T04 made it: no set of projects being made.
    const old = { queues: new Map(), projects: new Map(), versions: new Map() };
    all.set(path.resolve(dataDir), old);
    try {
      // No memory given: the process's own for the folder.
      const store = createFileProjectStore({
        dataDir,
        registry: testRegistry,
        now: steppingClock(),
        random: seededRandom(41),
      });
      const made = value(await store.createProject({ site: minimalSite }));
      expect(value(await store.readProject(made.id)).site).toEqual(minimalSite);
      // The memory found is the one used, completed: the projects read are in it.
      expect((old as unknown as StoreMemory).creating).toBeInstanceOf(Set);
      expect(old.projects.has(made.id)).toBe(true);
    } finally {
      all.delete(path.resolve(dataDir));
    }
  });

  it("rebuilds a description read again and found wrong with the time the opening gave it (point 7)", async () => {
    const { id, dir } = await projectWithTwoChanges();
    const second = (await logLines(dir))[1] as Transaction;
    await damageFirstLine(dir);
    await rm(path.join(dir, "project.json"));
    // The first read fails (unread: served rebuilt, not written); the next finds it missing (wrong).
    const store = makeStore(dataDir, {
      fs: failingFs("readLimited", "project.json", { once: true }),
    });
    const opened = value(await store.readProject(id));
    expect(opened).toMatchObject({ createdAt: second.at, notices: [notices.historyReset] });
    expect(await readdir(dir)).not.toContain("project.json");

    const again = value(await store.readProject(id));
    expect(again.createdAt).toBe(second.at);
    expect(JSON.parse(await readFile(path.join(dir, "project.json"), "utf8"))).toMatchObject({
      createdAt: second.at,
    });
  });
});
