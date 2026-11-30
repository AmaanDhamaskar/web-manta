// @vitest-environment node
//
// Stopping a write half-way, at each step, and opening the project as a
// restarted server would: it opens in a state docs/site-model.md names ("What
// M1-T04 stores, and in what order"), and nothing the person was told had
// succeeded is lost.
import { appendFile, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  historyCursor,
  type ChangeInput,
  type ProjectStore,
  type Transaction,
} from "@builder/site-model";
import { bakerySite } from "@builder/site-model/fixtures";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { nodeStoreFs, type StoreFs } from "./fs-seam";
import { messages, notices } from "./messages";
import {
  errorOf,
  listFiles,
  logLines,
  makeStore,
  makeTempDir,
  recordingFs,
  removeDir,
  value,
  type FsCall,
} from "./test-support";

let dataDir: string;

beforeEach(async () => {
  dataDir = await makeTempDir();
});

afterEach(async () => {
  await removeDir(dataDir);
});

const rename = (name: string): ChangeInput => ({
  actor: "owner",
  label: `Renamed to ${name}`,
  ops: [{ type: "setSiteName", name }],
});

const projectPath = (id: string) => path.join(dataDir, "projects", id);

/** A project with two confirmed changes, "A" then "B". */
async function projectWithTwoChanges(): Promise<{ id: string; dir: string; told: Transaction[] }> {
  const store = makeStore(dataDir);
  const { id } = value(await store.createProject({ site: bakerySite }));
  const a = value(await store.applyTransaction(id, rename("A"))).transaction;
  const b = value(await store.applyTransaction(id, rename("B"))).transaction;
  return { id, dir: projectPath(id), told: [a, b] };
}

const siteRecord = async (dir: string) =>
  JSON.parse(await readFile(path.join(dir, "site.json"), "utf8")) as {
    after: string | null;
    site: { name: string };
  };

/** A store whose file system stops for good at the first call `at` matches. */
function stoppingStore(
  at: (call: FsCall) => boolean,
  partial?: (call: FsCall, args: unknown[]) => Promise<void>,
) {
  const recorded = recordingFs(at, partial);
  return { store: makeStore(dataDir, { fs: recorded.fs }), recorded };
}

const isSiteWrite = (call: FsCall) =>
  call.step === "writeNew" && call.paths.some((file) => file.includes(".site.json."));

/** Everything confirmed is still there, in order, and undo walks back through it. */
async function expectToldKept(store: ProjectStore, id: string, told: Transaction[]): Promise<void> {
  const lines = (await logLines(projectPath(id))) as Transaction[];
  expect(lines.slice(0, told.length).map((line) => line.id)).toEqual(told.map((line) => line.id));
  expect(historyCursor(lines).ok).toBe(true);
  expect(value(await store.historyCursor(id)).undo).toBeDefined();
}

describe("a write stopped half-way", () => {
  it("log line appended, site not written: the site is brought forward along the log", async () => {
    const { id, dir, told } = await projectWithTwoChanges();
    const { store: stopping, recorded } = stoppingStore(isSiteWrite);
    const answer = await stopping.applyTransaction(id, rename("C"));
    expect(recorded.crashed()).toBe(true);
    expect(answer.ok).toBe(false);
    expect((await siteRecord(dir)).site.name).toBe("B");
    const lines = (await logLines(dir)) as Transaction[];
    expect(lines).toHaveLength(3);

    const restarted = makeStore(dataDir);
    const view = value(await restarted.readProject(id));
    expect(view.site.name).toBe("C");
    expect(view.notices).toEqual([]);
    expect(view.cursor.undo?.transactionId).toBe(lines[2]?.id);
    expect(await siteRecord(dir)).toMatchObject({ after: lines[2]?.id, site: { name: "C" } });
    await expectToldKept(restarted, id, told);
    expect(value(await restarted.undo(id)).site.name).toBe("B");
  });

  it("temporary site file written, not renamed: the same, and the temporary file is cleared away", async () => {
    const { id, dir, told } = await projectWithTwoChanges();
    const { store: stopping } = stoppingStore(
      (call) => call.step === "rename" && call.paths.some((file) => file.endsWith("site.json")),
    );
    expect((await stopping.applyTransaction(id, rename("C"))).ok).toBe(false);
    expect((await readdir(dir)).some((name) => /^\.site\.json\..+\.tmp$/u.test(name))).toBe(true);

    const restarted = makeStore(dataDir);
    expect(value(await restarted.readProject(id)).site.name).toBe("C");
    expect(await listFiles(dir)).toEqual([
      "history.jsonl",
      "project.json",
      "site.json",
      "versions/",
    ]);
    await expectToldKept(restarted, id, told);
  });

  it("half a line appended: the torn line is set aside, kept, and the site is as it was", async () => {
    const { id, dir, told } = await projectWithTwoChanges();
    const logBefore = await readFile(path.join(dir, "history.jsonl"));
    let torn = Buffer.alloc(0);
    const { store: stopping } = stoppingStore(
      (call) => call.step === "append" && call.paths.some((file) => file.endsWith("history.jsonl")),
      async (call, args) => {
        const data = args[1] as Uint8Array;
        torn = Buffer.from(data.subarray(0, Math.floor(data.byteLength / 2)));
        await appendFile(call.paths[0] ?? "", torn);
      },
    );
    expect((await stopping.applyTransaction(id, rename("C"))).ok).toBe(false);

    const restarted = makeStore(dataDir);
    const view = value(await restarted.readProject(id));
    expect(view.site.name).toBe("B");
    expect(view.notices).toEqual([notices.changeSetAside]);
    expect(await readFile(path.join(dir, "history.jsonl"))).toEqual(logBefore);
    expect(await readFile(path.join(dir, "history.set-aside.jsonl"))).toEqual(
      Buffer.concat([torn, Buffer.from("\n")]),
    );
    // Told once.
    expect(value(await restarted.readProject(id)).notices).toEqual([]);
    expect(value(await makeStore(dataDir).readProject(id)).notices).toEqual([]);
    await expectToldKept(restarted, id, told);
    expect(value(await restarted.applyTransaction(id, rename("D"))).site.name).toBe("D");
    expect(historyCursor((await logLines(dir)) as Transaction[]).ok).toBe(true);
  });

  it("a write that fails without stopping cuts the line back, so the change does not come back later", async () => {
    const { id, dir, told } = await projectWithTwoChanges();
    let failOnce = true;
    const fs: StoreFs = {
      ...nodeStoreFs,
      async writeNew(file, data) {
        if (failOnce && file.includes(".site.json.")) {
          failOnce = false;
          throw Object.assign(new Error("ENOSPC: no space left"), { code: "ENOSPC" });
        }
        await nodeStoreFs.writeNew(file, data);
      },
    };
    const store = makeStore(dataDir, { fs });
    value(await store.readProject(id));
    const error = errorOf(await store.applyTransaction(id, rename("C")));
    expect(error).toEqual({
      code: "storage-failed",
      message: messages.writeFailed,
      detail: "commit: ENOSPC",
    });
    expect(await logLines(dir)).toHaveLength(2);
    expect(value(await store.readProject(id)).site.name).toBe("B");
    expect(value(await makeStore(dataDir).readProject(id))).toMatchObject({
      site: { name: "B" },
      notices: [],
    });
    await expectToldKept(store, id, told);
  });

  it("a project stopped while being made does not appear", async () => {
    const { store: stopping } = stoppingStore(
      (call) =>
        call.step === "rename" &&
        call.paths.some((file) => file.includes(`${path.sep}tmp${path.sep}`)),
    );
    expect((await stopping.createProject({ site: bakerySite })).ok).toBe(false);
    expect(value(await makeStore(dataDir).listProjects())).toEqual([]);
  });

  it("a version stopped before its rename is not listed, and its temporary file is cleared away", async () => {
    const { id, dir } = await projectWithTwoChanges();
    const { store: stopping } = stoppingStore(
      (call) =>
        call.step === "rename" &&
        call.paths.some((file) => file.includes(`${path.sep}versions${path.sep}`)),
    );
    expect((await stopping.createVersion(id, { name: "Half" })).ok).toBe(false);
    expect((await readdir(path.join(dir, "versions"))).length).toBe(1);
    const restarted = makeStore(dataDir);
    expect(value(await restarted.readProject(id)).site.name).toBe("B");
    expect(value(await restarted.listVersions(id))).toEqual({ versions: [], notices: [] });
    expect(await readdir(path.join(dir, "versions"))).toEqual([]);
  });

  it("stopping while setting a line aside is safe: it is set aside again on the next opening", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await appendFile(path.join(dir, "history.jsonl"), '{"half":');
    const { store: stopping } = stoppingStore((call) => call.step === "truncate");
    expect((await stopping.readProject(id)).ok).toBe(false);
    const view = value(await makeStore(dataDir).readProject(id));
    expect(view).toMatchObject({ site: { name: "B" }, notices: [notices.changeSetAside] });
    expect(await readFile(path.join(dir, "history.set-aside.jsonl"), "utf8")).toBe(
      '{"half":\n{"half":\n',
    );
    expect(await logLines(dir)).toHaveLength(2);
  });
});

describe("steps that fail without stopping", () => {
  it("a folder that can't be flushed after the site is renamed does not undo a change that was made", async () => {
    const { id, dir, told } = await projectWithTwoChanges();
    const fs: StoreFs = {
      ...nodeStoreFs,
      syncDir: () => Promise.reject(Object.assign(new Error("EIO"), { code: "EIO" })),
    };
    const store = makeStore(dataDir, { fs });
    const changed = value(await store.applyTransaction(id, rename("C")));
    expect(await logLines(dir)).toHaveLength(3);
    expect(await siteRecord(dir)).toMatchObject({
      after: changed.transaction.id,
      site: { name: "C" },
    });
    const reopened = value(await makeStore(dataDir).readProject(id));
    expect(reopened).toMatchObject({ site: { name: "C" }, notices: [] });
    expect(reopened.cursor.undo?.transactionId).toBe(changed.transaction.id);
    await expectToldKept(makeStore(dataDir), id, told);
  });

  it("a project made, whose last look at its files fails, is reported as made and made once", async () => {
    const fs: StoreFs = {
      ...nodeStoreFs,
      async stat(at) {
        if (at.endsWith("history.jsonl")) throw Object.assign(new Error("EIO"), { code: "EIO" });
        return nodeStoreFs.stat(at);
      },
    };
    const made = value(await makeStore(dataDir, { fs }).createProject({ site: bakerySite }));
    const listed = value(await makeStore(dataDir).listProjects());
    expect(listed.map((summary) => summary.id)).toEqual([made.id]);
    expect(value(await makeStore(dataDir).readProject(made.id)).site).toStrictEqual(bakerySite);
  });

  it("a tidying write that fails while a site is opened says so in words true for opening", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await appendFile(path.join(dir, "history.jsonl"), '{"half":');
    const fs: StoreFs = {
      ...nodeStoreFs,
      truncate: () => Promise.reject(Object.assign(new Error("EIO"), { code: "EIO" })),
    };
    const error = errorOf(await makeStore(dataDir, { fs }).readProject(id));
    expect(error).toMatchObject({ code: "storage-failed", message: messages.openWriteFailed });
    expect(value(await makeStore(dataDir).readProject(id))).toMatchObject({
      site: { name: "B" },
      notices: [notices.changeSetAside],
    });
  });

  it("a delete that fails says the site wasn't deleted", async () => {
    const { id } = await projectWithTwoChanges();
    const fs: StoreFs = {
      ...nodeStoreFs,
      rename: () => Promise.reject(Object.assign(new Error("EACCES"), { code: "EACCES" })),
    };
    const error = errorOf(await makeStore(dataDir, { fs }).deleteProject(id));
    expect(error).toMatchObject({ code: "storage-failed", message: messages.deleteFailed });
    expect(value(await makeStore(dataDir).readProject(id)).site.name).toBe("B");
  });
});

describe("lines after the saved site that cannot be brought forward", () => {
  async function appendLine(dir: string, line: string): Promise<void> {
    await appendFile(path.join(dir, "history.jsonl"), line);
  }

  /** A well-formed transaction whose operation no longer applies: the page is not there. */
  function unreplayable(told: Transaction[]): string {
    const transaction = {
      ...told[1],
      id: "tx_neverconfirm",
      label: "Removed a page",
      ops: [{ type: "removePage", pageId: "pg_nothere" }],
      inverse: [{ type: "setSiteName", name: "B" }],
    };
    return `${JSON.stringify(transaction)}\n`;
  }

  it.each([
    ["an operation that no longer applies", (told: Transaction[]) => unreplayable(told)],
    ["a line that is JSON but not a transaction", () => '{"kind":"change"}\n'],
    ["a line that is not JSON", () => "not json at all\n"],
    [
      "a line repeating a transaction already in the log",
      (told: Transaction[]) => `${JSON.stringify(told[0])}\n`,
    ],
    ["a line that is not UTF-8", () => Buffer.from([0xff, 0xfe, 0x0a]).toString("latin1")],
  ])("%s is moved to the side file and the project works", async (_, line) => {
    const { id, dir, told } = await projectWithTwoChanges();
    const text = line(told);
    await appendFile(path.join(dir, "history.jsonl"), Buffer.from(text, "latin1"));

    const store = makeStore(dataDir);
    const view = value(await store.readProject(id));
    expect(view.site.name).toBe("B");
    expect(view.notices).toEqual([notices.changeSetAside]);
    expect(await readFile(path.join(dir, "history.set-aside.jsonl"))).toEqual(
      Buffer.from(text, "latin1"),
    );
    expect(await logLines(dir)).toHaveLength(2);
    expect(value(await store.applyTransaction(id, rename("C"))).site.name).toBe("C");
    expect(value(await store.undo(id)).site.name).toBe("B");
    expect(value(await store.undo(id)).site.name).toBe("A");
    expect(value(await makeStore(dataDir).readProject(id)).notices).toEqual([]);
  });

  it("a whole transaction missing only its newline is set aside, not taken as written", async () => {
    const { id, dir, told } = await projectWithTwoChanges();
    const whole = JSON.stringify({
      ...told[1],
      id: "tx_nonewline",
      ops: [{ type: "setSiteName", name: "C" }],
      inverse: [{ type: "setSiteName", name: "B" }],
    });
    await appendLine(dir, whole);
    const view = value(await makeStore(dataDir).readProject(id));
    expect(view).toMatchObject({ site: { name: "B" }, notices: [notices.changeSetAside] });
    expect(await readFile(path.join(dir, "history.set-aside.jsonl"), "utf8")).toBe(`${whole}\n`);
    expect(await logLines(dir)).toHaveLength(2);
  });

  it("after a line is set aside the log's size is the cut one, so the next change is measured from it", async () => {
    const { id, dir } = await projectWithTwoChanges();
    const cut = (await readFile(path.join(dir, "history.jsonl"))).byteLength;
    await appendLine(dir, `${"x".repeat(3000)}\n`);
    // "Nearly full" from 1,000 bytes past the cut: only said if the 3,000 bytes
    // set aside were still counted.
    const store = makeStore(dataDir, { limits: { historyNotice: cut + 1000 } });
    expect(value(await store.readProject(id)).notices).toEqual([notices.changeSetAside]);
    const changed = value(await store.applyTransaction(id, rename("C")));
    expect(changed.notices).toEqual([]);
    const reopened = value(await makeStore(dataDir).readProject(id));
    expect(reopened).toMatchObject({ site: { name: "C" }, notices: [] });
    expect(await logLines(dir)).toHaveLength(3);
  });

  it("a line over the line limit is set aside without being read", async () => {
    const { id, dir } = await projectWithTwoChanges();
    await appendLine(dir, `${"x".repeat(500)}\n`);
    const view = value(await makeStore(dataDir, { limits: { historyLine: 400 } }).readProject(id));
    expect(view).toMatchObject({ site: { name: "B" }, notices: [notices.changeSetAside] });
  });

  it("brings forward the lines that replay and sets aside the first that does not", async () => {
    const { id, dir, told } = await projectWithTwoChanges();
    const store = makeStore(dataDir);
    // C is appended and its site write stopped; then an unreplayable line follows it.
    const { store: stopping } = stoppingStore(isSiteWrite);
    expect((await stopping.applyTransaction(id, rename("C"))).ok).toBe(false);
    await appendLine(dir, unreplayable(told));
    const view = value(await store.readProject(id));
    expect(view.site.name).toBe("C");
    expect(view.notices).toEqual([notices.changeSetAside]);
    expect(await logLines(dir)).toHaveLength(3);
  });
});

describe("a damaged history", () => {
  async function expectReset(
    id: string,
    dir: string,
    damagedBytes: Buffer,
    name: string,
  ): Promise<void> {
    const store = makeStore(dataDir);
    const view = value(await store.readProject(id));
    expect(view.site.name).toBe(name);
    expect(view.cursor).toEqual({});
    expect(view.notices).toEqual([notices.historyReset]);
    const names = await readdir(dir);
    const setAside = names.filter((file) => /^history\.damaged-.+\.jsonl$/u.test(file));
    expect(setAside).toHaveLength(1);
    expect(await readFile(path.join(dir, setAside[0] ?? ""))).toEqual(damagedBytes);
    expect(names).not.toContain("history.jsonl");
    expect(await siteRecord(dir)).toMatchObject({ after: null, site: { name } });

    // The person carries on: a change, its undo, and nothing further back.
    expectRefusedNothing(errorOf(await store.undo(id)));
    expect(value(await store.applyTransaction(id, rename("Next"))).site.name).toBe("Next");
    expect(value(await store.undo(id)).site.name).toBe(name);
    expectRefusedNothing(errorOf(await store.undo(id)));
    const restarted = makeStore(dataDir);
    expect(value(await restarted.readProject(id))).toMatchObject({ site: { name }, notices: [] });
    expect(value(await restarted.listVersions(id)).versions).toHaveLength(1);
  }

  function expectRefusedNothing(error: { code: string; transaction?: { code: string } }): void {
    expect(error.code).toBe("refused");
    expect(error.transaction?.code).toBe("nothing-to-undo");
  }

  async function withVersion(): Promise<{ id: string; dir: string }> {
    const project = await projectWithTwoChanges();
    const store = makeStore(dataDir);
    value(await store.applyTransaction(project.id, rename("C")));
    value(await store.createVersion(project.id, { name: "Saved" }));
    return project;
  }

  it("a damaged line in the middle: the site is kept, the log is set aside whole, and work carries on", async () => {
    const { id, dir } = await withVersion();
    const file = path.join(dir, "history.jsonl");
    const lines = (await readFile(file, "utf8")).split("\n");
    lines[1] = `${lines[1]?.slice(0, 40) ?? ""}#damaged`;
    await writeFile(file, lines.join("\n"));
    await expectReset(id, dir, await readFile(file), "C");
  });

  it("a site naming a transaction the log doesn't hold", async () => {
    const { id, dir } = await withVersion();
    const record = await siteRecord(dir);
    await writeFile(
      path.join(dir, "site.json"),
      JSON.stringify({ ...record, format: 1, after: "tx_notinthelog" }),
    );
    await expectReset(id, dir, await readFile(path.join(dir, "history.jsonl")), "C");
  });

  it("a log that does not fit together", async () => {
    const { id, dir } = await withVersion();
    const store = makeStore(dataDir);
    value(await store.undo(id));
    const file = path.join(dir, "history.jsonl");
    const lines = (await readFile(file, "utf8"))
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line) as Transaction);
    // The undo now names the first change, which was not the last in effect.
    const undoLine = lines.at(-1) as Transaction & { undoes: string };
    undoLine.undoes = lines[0]?.id ?? "";
    await writeFile(file, `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
    await expectReset(id, dir, await readFile(file), "B");
  });

  it("stopping while the damaged log is set aside never lets the old log meet a site that follows nothing", async () => {
    const { id, dir } = await withVersion();
    const file = path.join(dir, "history.jsonl");
    const lines = (await readFile(file, "utf8")).split("\n");
    lines[1] = "#damaged";
    await writeFile(file, lines.join("\n"));
    const damaged = await readFile(file);
    // Stopped as the damaged log is moved aside: the first write of the reset.
    const { store: stopping } = stoppingStore(
      (call) => call.step === "rename" && call.paths[0]?.endsWith("history.jsonl") === true,
    );
    expect((await stopping.readProject(id)).ok).toBe(false);
    await expectReset(id, dir, damaged, "C");
  });

  it("a missing log under a site that follows a transaction", async () => {
    const { id, dir } = await withVersion();
    await writeFile(path.join(dir, "history.jsonl"), "");
    const store = makeStore(dataDir);
    const view = value(await store.readProject(id));
    expect(view).toMatchObject({
      site: { name: "C" },
      cursor: {},
      notices: [notices.historyReset],
    });
    expect(await siteRecord(dir)).toMatchObject({ after: null });
  });
});
