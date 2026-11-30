// @vitest-environment node
//
// The routes that change a site (M1-T13): a posted change, undo, redo, saved
// versions, bringing one back, and a new site from one.
import { writeFile } from "node:fs/promises";
import path from "node:path";

import type { ChangeResult, ProjectView, VersionList, VersionSummary } from "@builder/site-model";
import { bakerySite, makeBakeryBrief, makeBakerySite } from "@builder/site-model/fixtures";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { routeMessages } from "@/server/http/messages";
import {
  call,
  currentStore,
  dropTempStore,
  errorOf,
  jsonOf,
  useTempStore,
} from "@/server/http/test-support";
import { messages as storeMessages } from "@/server/store/messages";
import { logLines, plainProblems, snapshot } from "@/server/store/test-support";

import * as redo from "./[projectId]/redo/route";
import * as transactions from "./[projectId]/transactions/route";
import * as undo from "./[projectId]/undo/route";
import * as newProject from "./[projectId]/versions/[versionId]/new-project/route";
import * as restore from "./[projectId]/versions/[versionId]/restore/route";
import * as versions from "./[projectId]/versions/route";
import * as all from "./route";

vi.mock("server-only", () => ({}));
vi.mock("@/server/http/project-store", async () => ({
  projectStore: (await import("@/server/http/test-support")).currentStore,
}));

let dataDir: string;
let id: string;

beforeEach(async () => {
  // Failed requests are logged by design; the tests that read the log spy on it themselves.
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  ({ dataDir } = await useTempStore());
  const view = await jsonOf<ProjectView>(
    await call(all.POST, {
      path: "/api/projects",
      params: {},
      json: { name: "Kirkstall Crumb", brief: makeBakeryBrief() },
    }),
    201,
  );
  id = view.id;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await dropTempStore();
});

const rename = (name: string) => ({
  label: "Renamed the site",
  ops: [{ type: "setSiteName", name }],
});

const post = (json: unknown) =>
  call(transactions.POST, {
    path: `/api/projects/${id}/transactions`,
    params: { projectId: id },
    json,
  });

const projectDir = () => path.join(dataDir, "projects", id);

/**
 * A site with problems: a detail to check that points at a section it doesn't
 * have (made in the store directly, as no route takes a whole site). Confirming
 * that detail, or bringing back a whole version, can't be undone.
 */
async function projectWithGhostDetail(): Promise<string> {
  const site = makeBakerySite();
  site.unconfirmed.push({
    id: "fact_ghost" as never,
    sectionId: "sec_nothere" as never,
    path: ["heading"],
    reason: "Gone.",
  });
  const made = await currentStore().createProject({ site });
  if (!made.ok) throw new Error(made.error.message);
  return made.value.id;
}

describe("a change the owner made", () => {
  it("is applied and recorded as the owner's, and answered with the site, the transaction and the cursor", async () => {
    const result = await jsonOf<ChangeResult>(await post(rename("The Crumb")), 200);
    expect(result.site.name).toBe("The Crumb");
    expect(result.transaction).toMatchObject({
      kind: "change",
      actor: "owner",
      label: "Renamed the site",
    });
    expect(result.cursor.undo).toMatchObject({ transactionId: result.transaction.id });
    expect(result.notices).toEqual([]);
    expect(await logLines(projectDir())).toEqual([result.transaction]);
    // The stored form posted again (with actor "owner") is taken too.
    await jsonOf(await post({ ...rename("Crumb again"), actor: "owner" }), 200);
  });

  it("is undone twice and redone once, each a transaction in the history", async () => {
    for (const name of ["One", "Two", "Three"]) await jsonOf(await post(rename(name)), 200);
    const undoOnce = () =>
      call(undo.POST, {
        path: `/api/projects/${id}/undo`,
        params: { projectId: id },
        method: "POST",
      });
    expect((await jsonOf<ChangeResult>(await undoOnce(), 200)).site.name).toBe("Two");
    const second = await jsonOf<ChangeResult>(
      await call(undo.POST, {
        path: `/api/projects/${id}/undo`,
        params: { projectId: id },
        json: {},
      }),
      200,
    );
    expect(second.site.name).toBe("One");
    expect(second.transaction.kind).toBe("undo");
    const redone = await jsonOf<ChangeResult>(
      await call(redo.POST, {
        method: "POST",
        path: `/api/projects/${id}/redo`,
        params: { projectId: id },
      }),
      200,
    );
    expect(redone.site.name).toBe("Two");
    expect(redone.transaction.kind).toBe("redo");
    expect(await logLines(projectDir())).toHaveLength(6);
  });

  it("refuses a change the history refuses, with its code, the operation and the status documented, writing nothing", async () => {
    const before = await snapshot(dataDir);
    const error = await errorOf(
      await post({ label: "Removed a page", ops: [{ type: "removePage", pageId: "pg_nowhere" }] }),
      409,
      "refused",
      [id],
    );
    expect(error.refusal).toMatchObject({
      code: "op-refused",
      failed: {
        index: 0,
        error: { code: "unknown-node", node: { kind: "page", id: "pg_nowhere" } },
      },
      problems: [],
      moreProblems: 0,
    });
    expect(error.message).toBe(error.message.trim());
    expect(plainProblems(error.message)).toEqual([]);
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("refuses an undo with nothing to undo, and a redo with nothing to redo", async () => {
    for (const [handler, code] of [
      [undo.POST, "nothing-to-undo"],
      [redo.POST, "nothing-to-redo"],
    ] as const) {
      const error = await errorOf(
        await call(handler, {
          method: "POST",
          path: `/api/projects/${id}/x`,
          params: { projectId: id },
        }),
        409,
        "refused",
        [id],
      );
      expect(error.refusal?.code).toBe(code);
    }
  });

  it.each([
    ["claims to be the AI", { ...rename("X"), actor: "ai" }, routeMessages.changeOnlyOwner],
    [
      "gives its own id and time",
      { ...rename("X"), id: "tx_mine", at: "2026-11-30T09:00:00.000Z" },
      "Something in this change doesn't belong there. Remove it and try again.",
    ],
    [
      "gives an AI run's summary",
      { ...rename("X"), summary: "I did it", runId: "run1" },
      "Something in this change doesn't belong there. Remove it and try again.",
    ],
    ["has no label", { ops: [] }, "“Description” is missing. Fill it in."],
    [
      "has operations that aren't a list",
      { label: "X", ops: {} },
      "“Changes” isn't filled in correctly. Change it and try again.",
    ],
    ["says final as text", { ...rename("X"), final: "yes" }, undefined],
    [
      "adds a picture",
      { label: "Added", ops: [{ type: "addAsset", asset: {} }] },
      routeMessages.pictureNotAChange,
    ],
  ])("refuses a change that %s, before the store, writing nothing", async (_, body, message) => {
    const before = await snapshot(dataDir);
    const error = await errorOf(await post(body), 400, "invalid-request", [id, "tx_mine"]);
    if (message !== undefined) expect(error.message).toBe(message);
    expect(plainProblems(error.message)).toEqual([]);
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("passes `final` on only when the request carries it", async () => {
    const ghostId = await projectWithGhostDetail();
    const confirm = {
      label: "Confirmed",
      ops: [{ type: "confirmFact", factId: "fact_ghost" }],
    };
    const at = { path: `/api/projects/${ghostId}/transactions`, params: { projectId: ghostId } };
    // Without it, the change that can't be undone is refused, and the person can be asked.
    const refusedOne = await errorOf(
      await call(transactions.POST, { ...at, json: confirm }),
      409,
      "refused",
      [ghostId],
    );
    expect(refusedOne.refusal?.code).toBe("would-not-undo");
    const confirmed = await jsonOf<ChangeResult>(
      await call(transactions.POST, { ...at, json: { ...confirm, final: true } }),
      200,
    );
    expect(confirmed.transaction).toMatchObject({ final: true, actor: "owner" });
    // `false` is not a way of leaving it out.
    await errorOf(
      await call(transactions.POST, { ...at, json: { ...confirm, final: false } }),
      400,
      "invalid-request",
      [ghostId],
    );
  });

  it("refuses bad JSON and a form, writing nothing", async () => {
    const before = await snapshot(dataDir);
    await errorOf(
      await call(transactions.POST, {
        path: `/api/projects/${id}/transactions`,
        params: { projectId: id },
        body: "{",
        headers: { "content-type": "application/json" },
      }),
      400,
      "unreadable-request",
    );
    await errorOf(
      await call(undo.POST, {
        path: `/api/projects/${id}/undo`,
        params: { projectId: id },
        body: "x=1",
        headers: { "content-type": "application/x-www-form-urlencoded" },
      }),
      415,
      "unsupported-content",
    );
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("refuses a change over 8 MiB before parsing it, though it would be valid if read", async () => {
    const valid = JSON.stringify(rename("Big")).padEnd(8 * 1024 * 1024 + 1, " ");
    expect(JSON.parse(valid)).toEqual(rename("Big"));
    const before = await snapshot(dataDir);
    const error = await errorOf(
      await call(transactions.POST, {
        path: `/api/projects/${id}/transactions`,
        params: { projectId: id },
        body: valid,
        headers: { "content-type": "application/json" },
      }),
      413,
      "too-large",
    );
    expect(error.message).toBe(storeMessages.changeTooLarge);
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("refuses an unknown site, and an id that tries to leave the projects folder", async () => {
    for (const projectId of ["proj_0000000000", "../projects", "proj_..%2F..%2F"]) {
      await errorOf(
        await call(transactions.POST, {
          path: "/api/projects/x/transactions",
          params: { projectId },
          json: rename("X"),
        }),
        404,
        "unknown-project",
        ["proj_0000000000"],
      );
    }
  });

  it("refuses a request from another site", async () => {
    const before = await snapshot(dataDir);
    await errorOf(
      await call(transactions.POST, {
        path: `/api/projects/${id}/transactions`,
        params: { projectId: id },
        json: rename("X"),
        headers: { origin: "http://localhost:4000" },
      }),
      403,
      "other-origin",
    );
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("answers a wrong method with 405", async () => {
    const response = await transactions.GET(
      new Request(`http://localhost:3000/api/projects/${id}/transactions`),
    );
    expect(response.headers.get("allow")).toBe("POST, OPTIONS");
    await errorOf(response, 405, "method-not-allowed");
  });
});

describe("versions", () => {
  const saveVersion = async (name: string) =>
    jsonOf<VersionSummary>(
      await call(versions.POST, {
        path: `/api/projects/${id}/versions`,
        params: { projectId: id },
        json: { name },
      }),
      201,
    );

  it("saves, lists and brings back a version, as a transaction in the history", async () => {
    await jsonOf(await post(rename("Before")), 200);
    const saved = await saveVersion("Before the launch");
    expect(saved).toMatchObject({ name: "Before the launch" });
    await jsonOf(await post(rename("After")), 200);
    const list = await jsonOf<VersionList>(
      await call(versions.GET, { path: `/api/projects/${id}/versions`, params: { projectId: id } }),
      200,
    );
    expect(list).toEqual({ versions: [saved], notices: [] });
    const restored = await jsonOf<ChangeResult>(
      await call(restore.POST, {
        method: "POST",
        path: `/api/projects/${id}/versions/${saved.id}/restore`,
        params: { projectId: id, versionId: saved.id },
      }),
      200,
    );
    expect(restored.site.name).toBe("Before");
    expect(restored.transaction).toMatchObject({ kind: "restore", versionId: saved.id });
    expect(restored.transaction).not.toHaveProperty("final");
  });

  it("passes `final` on to bringing a version back only when the request carries it", async () => {
    const ghostId = await projectWithGhostDetail();
    await writeFile(
      path.join(dataDir, "projects", ghostId, "versions", "ver_clean.json"),
      JSON.stringify({
        id: "ver_clean",
        name: "Clean",
        at: "2026-11-30T08:00:00.000Z",
        site: bakerySite,
      }),
    );
    const at = {
      method: "POST",
      path: `/api/projects/${ghostId}/versions/ver_clean/restore`,
      params: { projectId: ghostId, versionId: "ver_clean" },
    };
    const refusedOne = await errorOf(await call(restore.POST, at), 409, "refused", [
      ghostId,
      "ver_clean",
    ]);
    expect(refusedOne.refusal?.code).toBe("would-not-undo");
    const restored = await jsonOf<ChangeResult>(
      await call(restore.POST, { ...at, json: { final: true } }),
      200,
    );
    expect(restored.transaction).toMatchObject({ kind: "restore", final: true });
    expect(restored.site).toStrictEqual(bakerySite);
    await errorOf(
      await call(restore.POST, { ...at, json: { final: false } }),
      400,
      "invalid-request",
      [ghostId, "ver_clean"],
    );
  });

  it("refuses a version with no name, saying so", async () => {
    const error = await errorOf(
      await call(versions.POST, {
        path: `/api/projects/${id}/versions`,
        params: { projectId: id },
        json: { name: "" },
      }),
      400,
      "invalid-request",
    );
    expect(error.message).toBe("“Version name” is empty. Write something in it.");
  });

  it.each(["ver_missing", "..", "../site", "ver_../../x", "VER_A", "ver_" + "a".repeat(100)])(
    "refuses a version id that is unknown or tries to leave the versions folder: %s",
    async (versionId) => {
      const before = await snapshot(dataDir);
      for (const handler of [restore.POST, newProject.POST]) {
        await errorOf(
          await call(handler, {
            method: "POST",
            path: `/api/projects/${id}/versions/x/y`,
            params: { projectId: id, versionId },
          }),
          404,
          "unknown-version",
          [id, "ver_missing"],
        );
      }
      expect(await snapshot(dataDir)).toEqual(before);
    },
  );

  it("starts a new site from a version, with a history of its own", async () => {
    await jsonOf(await post(rename("Saved")), 200);
    const saved = await saveVersion("Saved");
    const made = await jsonOf<ProjectView>(
      await call(newProject.POST, {
        method: "POST",
        path: `/api/projects/${id}/versions/${saved.id}/new-project`,
        params: { projectId: id, versionId: saved.id },
      }),
      201,
    );
    expect(made.id).not.toBe(id);
    expect(made.site.name).toBe("Saved");
    expect(made.cursor).toEqual({});
    const listed = await jsonOf<{ id: string }[]>(
      await call(all.GET, { path: "/api/projects", params: {} }),
      200,
    );
    expect(listed.map((summary) => summary.id).sort()).toEqual([id, made.id].sort());
  });
});
