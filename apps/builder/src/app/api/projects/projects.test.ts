// @vitest-environment node
//
// The project routes (M1-T13): list, create, read, delete, and what every route
// shares: the same-origin check, the error shape, methods, unknown addresses,
// faults and the log. Each test has its own data folder and calls the exported
// handlers with Request objects.
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { ProjectStore, ProjectSummary, ProjectView } from "@builder/site-model";
import { makeBakeryBrief, makeTestBrand } from "@builder/site-model/fixtures";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { routeMessages } from "@/server/http/messages";
import {
  call,
  dropTempStore,
  errorOf,
  jsonOf,
  replaceStore,
  useTempStore,
} from "@/server/http/test-support";
import { makePng } from "@/server/images/samples";
import { messages as storeMessages } from "@/server/store/messages";
import { makeStore, plainProblems, snapshot } from "@/server/store/test-support";

import * as catchAll from "./[projectId]/[...rest]/route";
import * as serve from "./[projectId]/pictures/[file]/route";
import * as upload from "./[projectId]/pictures/route";
import * as redo from "./[projectId]/redo/route";
import * as one from "./[projectId]/route";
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

beforeEach(async () => {
  // Failed requests are logged by design; the tests that read the log spy on it themselves.
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  ({ dataDir } = await useTempStore());
});

afterEach(async () => {
  vi.restoreAllMocks();
  await dropTempStore();
});

const noParams = {};
const brief = makeBakeryBrief();

async function createProject(body: unknown = { name: "Kirkstall Crumb", brief }) {
  return jsonOf<ProjectView>(
    await call(all.POST, { path: "/api/projects", params: noParams, json: body }),
    201,
  );
}

describe("listing and creating sites", () => {
  it("lists none, then the new site, which starts empty from the brief", async () => {
    expect(
      await jsonOf(await call(all.GET, { path: "/api/projects", params: noParams }), 200),
    ).toEqual([]);
    const view = await createProject();
    expect(view).toMatchObject({
      name: "Kirkstall Crumb",
      site: {
        name: "Kirkstall Crumb",
        language: "en-GB",
        brief,
        brand: makeTestBrand(),
        assets: {},
      },
      cursor: {},
      notices: [],
    });
    expect(view.site.pages).toHaveLength(1);
    const listed = await jsonOf<ProjectSummary[]>(
      await call(all.GET, { path: "/api/projects", params: noParams }),
      200,
    );
    expect(listed).toEqual([
      { id: view.id, state: "ready", name: "Kirkstall Crumb", createdAt: view.createdAt },
    ]);
    // The files the documents describe.
    expect((await readdir(path.join(dataDir, "projects", view.id))).sort()).toEqual([
      "history.jsonl",
      "project.json",
      "site.json",
      "versions",
    ]);
  });

  it("takes a language and a look when given", async () => {
    const brand = { ...makeTestBrand(), space: "airy" as const };
    const view = await createProject({ name: "Salon", language: "fr", brief, brand });
    expect(view.site.language).toBe("fr");
    expect(view.site.brand).toEqual(brand);
  });

  it.each([
    [
      "a missing brief",
      { name: "Kirkstall Crumb" },
      "“About your business” is missing. Fill it in.",
    ],
    ["an empty name", { name: "", brief }, "“Site name” is empty. Write something in it."],
    [
      "a whole site (which could list pictures it has no files for)",
      { name: "A", brief, site: { assets: { ast_x: {} } } },
      "Something in this site doesn't belong there. Remove it and try again.",
    ],
    [
      "a look whose fonts the builder doesn't have",
      {
        name: "A",
        brief,
        brand: {
          ...makeTestBrand(),
          type: { heading: "comic", body: "test-sans", scale: "default" },
        },
      },
      "The font chosen for headings isn't available. Choose another font.",
    ],
  ])("refuses %s, saying what is wrong, making nothing", async (_, body, message) => {
    const before = await snapshot(dataDir);
    const error = await errorOf(
      await call(all.POST, { path: "/api/projects", params: noParams, json: body }),
      400,
      "invalid-request",
    );
    expect(error.message).toBe(message);
    expect(plainProblems(error.message)).toEqual([]);
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("refuses a body that isn't JSON", async () => {
    const before = await snapshot(dataDir);
    const error = await errorOf(
      await call(all.POST, {
        path: "/api/projects",
        params: noParams,
        body: '{"name": "Crumb", ',
        headers: { "content-type": "application/json" },
      }),
      400,
      "unreadable-request",
    );
    expect(error.message).toBe(routeMessages.unreadable);
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("refuses a body over its limit before parsing it, though it would be valid if read", async () => {
    const valid = JSON.stringify({ name: "Crumb", brief }).padEnd(64 * 1024 + 1, " ");
    expect(JSON.parse(valid)).toMatchObject({ name: "Crumb" });
    const before = await snapshot(dataDir);
    for (const headers of [
      { "content-type": "application/json" },
      { "content-type": "application/json", "content-length": String(valid.length) },
    ]) {
      const error = await errorOf(
        await call(all.POST, { path: "/api/projects", params: noParams, body: valid, headers }),
        413,
        "too-large",
      );
      expect(error.message).toBe(routeMessages.requestTooLarge);
    }
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("refuses what a plain web form sends", async () => {
    await errorOf(
      await call(all.POST, {
        path: "/api/projects",
        params: noParams,
        body: "name=Crumb",
        headers: { "content-type": "application/x-www-form-urlencoded" },
      }),
      415,
      "unsupported-content",
    );
  });

  it("refuses a query the route doesn't take", async () => {
    const error = await errorOf(
      await call(all.GET, { path: "/api/projects?debug=1", params: noParams }),
      400,
      "invalid-request",
    );
    expect(error.problems?.[0]).toMatchObject({ code: "extra", path: ["debug"] });
    // Words about the address, not about "this change".
    expect(error.message).toBe(routeMessages.addressExtra);
    expect(error.problems?.[0]?.message).toBe(routeMessages.addressExtra);
  });
});

describe("reading and deleting a site", () => {
  it("reads a site, deletes it into the trash, and then can't find it", async () => {
    const { id } = await createProject();
    const read = await jsonOf<ProjectView>(
      await call(one.GET, { path: `/api/projects/${id}`, params: { projectId: id } }),
      200,
    );
    expect(read.id).toBe(id);
    expect(
      await jsonOf(
        await call(one.DELETE, {
          method: "DELETE",
          path: `/api/projects/${id}`,
          params: { projectId: id },
        }),
        200,
      ),
    ).toEqual({ id });
    const error = await errorOf(
      await call(one.GET, { path: `/api/projects/${id}`, params: { projectId: id } }),
      404,
      "unknown-project",
      [id],
    );
    expect(error.message).toBe(storeMessages.unknownProject);
    expect(await readdir(path.join(dataDir, "trash"))).toHaveLength(1);
  });

  it("refuses an unknown site", async () => {
    const id = "proj_0000000000";
    for (const handler of [one.GET, one.DELETE]) {
      await errorOf(
        await call(handler, {
          method: handler === one.GET ? "GET" : "DELETE",
          path: `/api/projects/${id}`,
          params: { projectId: id },
        }),
        404,
        "unknown-project",
        [id],
      );
    }
  });

  it.each([
    "..",
    "../../etc/passwd",
    "..%2F..%2Fprojects",
    "proj_../x",
    "/etc/passwd",
    "proj_0000000000/../proj_1111111111",
    "PROJ_0000000000",
    "proj_" + "a".repeat(200),
    "",
  ])("refuses a project id that tries to leave the projects folder: %s", async (projectId) => {
    const { id } = await createProject();
    const before = await snapshot(dataDir);
    for (const handler of [one.GET, one.DELETE]) {
      const error = await errorOf(
        await call(handler, {
          method: handler === one.GET ? "GET" : "DELETE",
          path: "/api/projects/x",
          params: { projectId },
        }),
        404,
        "unknown-project",
      );
      expect(error.message).toBe(storeMessages.unknownProject);
    }
    expect(await snapshot(dataDir)).toEqual(before);
    expect(await readdir(path.join(dataDir, "projects"))).toEqual([id]);
  });

  it("passes on what the person must be told on opening, once", async () => {
    const { id } = await createProject();
    await writeFile(path.join(dataDir, "projects", id, "history.reset.untold"), "");
    // A restarted server reads the project from disk, with its marker.
    replaceStore(makeStore(dataDir));
    const read = await jsonOf<ProjectView>(
      await call(one.GET, { path: `/api/projects/${id}`, params: { projectId: id } }),
      200,
    );
    expect(read.notices.map((notice) => notice.code)).toEqual(["history-reset"]);
    const again = await jsonOf<ProjectView>(
      await call(one.GET, { path: `/api/projects/${id}`, params: { projectId: id } }),
      200,
    );
    expect(again.notices).toEqual([]);
  });
});

describe("what every route shares", () => {
  it("refuses a request from another site, changing nothing and reading nothing", async () => {
    const { id } = await createProject();
    const before = await snapshot(dataDir);
    for (const headers of [
      { origin: "https://example.com" },
      { origin: "", "sec-fetch-site": "cross-site" },
      { host: "evil.example:3000", origin: "http://evil.example:3000" },
    ]) {
      const error = await errorOf(
        await call(all.POST, {
          path: "/api/projects",
          params: noParams,
          json: { name: "X", brief },
          headers,
        }),
        403,
        "other-origin",
      );
      expect(error.message).toBe(routeMessages.otherOrigin);
      await errorOf(
        await call(one.DELETE, {
          method: "DELETE",
          path: `/api/projects/${id}`,
          params: { projectId: id },
          headers,
        }),
        403,
        "other-origin",
      );
      await errorOf(
        await call(all.GET, { path: "/api/projects", params: noParams, headers }),
        403,
        "other-origin",
      );
    }
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("checks the ids in the address before the store is called", async () => {
    // A store that fails every call: an id that isn't one must never reach it.
    replaceStore(
      new Proxy({} as ProjectStore, {
        get: () => () => {
          throw new Error("the store was called");
        },
      }),
    );
    const good = "proj_0000000000";
    const json = { label: "X", ops: [] };
    const cases = [
      [one.GET, { projectId: "../x" }, "unknown-project"],
      [one.DELETE, { projectId: "../x" }, "unknown-project"],
      [transactions.POST, { projectId: "../x" }, "unknown-project"],
      [undo.POST, { projectId: "../x" }, "unknown-project"],
      [redo.POST, { projectId: "../x" }, "unknown-project"],
      [versions.GET, { projectId: "../x" }, "unknown-project"],
      [versions.POST, { projectId: "../x" }, "unknown-project"],
      [restore.POST, { projectId: "../x", versionId: "ver_a" }, "unknown-project"],
      [restore.POST, { projectId: good, versionId: "../ver_a" }, "unknown-version"],
      [newProject.POST, { projectId: good, versionId: "../ver_a" }, "unknown-version"],
      [upload.POST, { projectId: "../x" }, "unknown-project"],
      [serve.GET, { projectId: good, file: "../site.json" }, "unknown-picture"],
      [serve.GET, { projectId: good, file: `${"A".repeat(64)}.png` }, "unknown-picture"],
      [serve.GET, { projectId: good, file: `${"a".repeat(63)}.png` }, "unknown-picture"],
      [serve.GET, { projectId: good, file: `${"a".repeat(65)}.png` }, "unknown-picture"],
      [serve.GET, { projectId: good, file: `${"a".repeat(64)}.svg` }, "unknown-picture"],
      [serve.GET, { projectId: good, file: `${"a".repeat(64)}` }, "unknown-picture"],
      [serve.GET, { projectId: good, file: `${"g".repeat(64)}.png` }, "unknown-picture"],
      [serve.GET, { projectId: good, file: `${"a".repeat(64)}.png.png` }, "unknown-picture"],
      [serve.GET, { projectId: "../x", file: `${"a".repeat(64)}.png` }, "unknown-project"],
    ] as const;
    for (const [handler, params, code] of cases) {
      const response = await handler(
        new Request("http://localhost:3000/api/projects/x", {
          method: "POST",
          headers: { host: "localhost:3000", "content-type": "application/json" },
          body: JSON.stringify(json),
        }),
        { params: Promise.resolve(params) },
      );
      await errorOf(response, 404, code, [good, "ver_a"]);
    }
  });

  it("answers every route's unknown site, other origin, bad JSON and wrong method in the documented shape", async () => {
    type AnyHandler = (
      request: Request,
      context: { params: Promise<unknown> },
    ) => Promise<Response>;
    const unknown = "proj_0000000000";
    const routes: {
      name: string;
      module: Record<string, unknown>;
      method: string;
      params: Record<string, string>;
      json: boolean;
      allowed: string;
    }[] = [
      { name: "read", module: one, method: "GET", params: {}, json: false, allowed: "GET, DELETE" },
      {
        name: "delete",
        module: one,
        method: "DELETE",
        params: {},
        json: true,
        allowed: "GET, DELETE",
      },
      {
        name: "change",
        module: transactions,
        method: "POST",
        params: {},
        json: true,
        allowed: "POST",
      },
      { name: "undo", module: undo, method: "POST", params: {}, json: true, allowed: "POST" },
      { name: "redo", module: redo, method: "POST", params: {}, json: true, allowed: "POST" },
      {
        name: "versions",
        module: versions,
        method: "GET",
        params: {},
        json: false,
        allowed: "GET, POST",
      },
      {
        name: "save a version",
        module: versions,
        method: "POST",
        params: {},
        json: true,
        allowed: "GET, POST",
      },
      {
        name: "restore",
        module: restore,
        method: "POST",
        params: { versionId: "ver_a" },
        json: true,
        allowed: "POST",
      },
      {
        name: "new site",
        module: newProject,
        method: "POST",
        params: { versionId: "ver_a" },
        json: true,
        allowed: "POST",
      },
      { name: "upload", module: upload, method: "POST", params: {}, json: false, allowed: "POST" },
      {
        name: "picture",
        module: serve,
        method: "GET",
        params: { file: `${"a".repeat(64)}.png` },
        json: false,
        allowed: "GET",
      },
    ];
    const validBody: Record<string, unknown> = {
      change: { label: "X", ops: [{ type: "setSiteName", name: "X" }] },
      "save a version": { name: "V" },
    };
    const before = await snapshot(dataDir);
    for (const route of routes) {
      const handler = route.module[route.method] as AnyHandler;
      const params = { projectId: unknown, ...route.params };
      const request = (headers: Record<string, string>, body?: string | Uint8Array) =>
        new Request(`http://localhost:3000/api/projects/${unknown}`, {
          method: route.method,
          headers: { host: "localhost:3000", ...headers },
          // Node's Request takes any Uint8Array; the DOM types ask for one over a plain ArrayBuffer.
          ...(body === undefined ? {} : { body: body as BodyInit }),
        });
      const json = JSON.stringify(validBody[route.name] ?? {});
      const bodyFor = (text: string) => (route.method === "GET" ? undefined : text);
      const typed =
        route.name === "upload"
          ? { "content-type": "image/png" }
          : route.json
            ? { "content-type": "application/json" }
            : {};
      // An unknown site.
      await errorOf(
        await handler(request(typed, route.name === "upload" ? makePng(1, 1) : bodyFor(json)), {
          params: Promise.resolve(params),
        }),
        404,
        "unknown-project",
        [unknown, "ver_a"],
      );
      // Another site.
      await errorOf(
        await handler(request({ ...typed, origin: "https://example.com" }, bodyFor(json)), {
          params: Promise.resolve(params),
        }),
        403,
        "other-origin",
      );
      // Bad JSON, where the route takes JSON.
      if (route.json) {
        await errorOf(
          await handler(request(typed, "{"), { params: Promise.resolve(params) }),
          400,
          "unreadable-request",
        );
      }
      // A method it doesn't have.
      const wrong = ["GET", "POST", "PUT", "PATCH", "DELETE"].find(
        (method) => !route.allowed.split(", ").includes(method),
      ) as string;
      const refused = await (route.module[wrong] as (request: Request) => Promise<Response>)(
        new Request("http://localhost:3000/x", { method: wrong }),
      );
      const allow = {
        "GET, DELETE": "GET, DELETE, HEAD, OPTIONS",
        "GET, POST": "GET, POST, HEAD, OPTIONS",
        GET: "GET, HEAD, OPTIONS",
        POST: "POST, OPTIONS",
      }[route.allowed];
      expect(refused.headers.get("allow"), route.name).toBe(allow);
      await errorOf(refused, 405, "method-not-allowed");
      // OPTIONS lists the same methods: the route's own, not its 405 stubs.
      const optionsAnswer = await (route.module.OPTIONS as () => Promise<Response>)();
      expect(optionsAnswer.status).toBe(204);
      expect(optionsAnswer.headers.get("allow"), route.name).toBe(allow);
    }
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("answers curl, which sends no Origin", async () => {
    const view = await jsonOf<ProjectView>(
      await call(all.POST, {
        path: "/api/projects",
        params: noParams,
        json: { name: "Crumb", brief },
        headers: { origin: "" },
      }),
      201,
    );
    expect(view.name).toBe("Crumb");
  });

  it("answers a wrong method with 405 in the same shape, naming the methods there are", async () => {
    const response = await all.PUT(
      new Request("http://localhost:3000/api/projects", { method: "PUT" }),
    );
    expect(response.headers.get("allow")).toBe("GET, POST, HEAD, OPTIONS");
    const error = await errorOf(response, 405, "method-not-allowed");
    expect(error.message).toBe(routeMessages.methodNotAllowed);
    const forOne = await one.POST(
      new Request("http://localhost:3000/api/projects/x", { method: "POST" }),
    );
    expect(forOne.headers.get("allow")).toBe("GET, DELETE, HEAD, OPTIONS");
    const listOptions = await all.OPTIONS();
    expect(listOptions.status).toBe(204);
    expect(listOptions.headers.get("allow")).toBe("GET, POST, HEAD, OPTIONS");
    await errorOf(forOne, 405, "method-not-allowed");
  });

  it("answers an unknown address under a project with not found, in the same shape", async () => {
    const { id } = await createProject();
    for (const method of ["GET", "POST", "DELETE"] as const) {
      const error = await errorOf(
        await call(catchAll[method], {
          method,
          path: `/api/projects/${id}/nothing/here`,
          params: { projectId: id, rest: ["nothing", "here"] },
        }),
        404,
        "not-found",
        [id],
      );
      expect(error.message).toBe(routeMessages.notFound);
    }
  });

  it("answers a fault with the plain message and logs its kind, never what was sent", async () => {
    const throwing = new Proxy({} as ProjectStore, {
      get: () => () => {
        throw new TypeError("secret brief text: MY-BAKERY-SECRET");
      },
    });
    replaceStore(throwing);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = await errorOf(
      await call(all.POST, {
        path: "/api/projects",
        params: noParams,
        json: { name: "MY-BAKERY-SECRET", brief },
      }),
      500,
      "fault",
    );
    expect(error.message).toBe(storeMessages.fault);
    expect(error.message).toMatch(/^Something went wrong/u);
    const lines = logged.mock.calls.map((args) => args.join(" ")).join("\n");
    expect(lines).toContain("[api] POST /api/projects 500 fault (thrown: TypeError)");
    expect(lines).not.toContain("MY-BAKERY-SECRET");
  });

  it("logs a failed request's code and the store's detail, never its body", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await errorOf(
      await call(all.POST, {
        path: "/api/projects",
        params: noParams,
        json: { name: "MY-BAKERY-SECRET", brief, extra: "MY-BAKERY-SECRET" },
      }),
      400,
      "invalid-request",
    );
    const lines = warned.mock.calls.map((args) => args.join(" ")).join("\n");
    expect(lines).toBe("[api] POST /api/projects 400 invalid-request");
  });

  it("sends nothing that a browser or anything between may keep or sniff", async () => {
    const response = await call(all.GET, { path: "/api/projects", params: noParams });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
