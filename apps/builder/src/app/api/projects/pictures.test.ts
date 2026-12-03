// @vitest-environment node
//
// The picture routes (M1-T13): an upload is the raw body, its name in the
// query, limited to the store's own size before and while it is read; a picture
// is served by `<hash>.<ext>` with its stored type, cached for good by its hash.
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import path from "node:path";

import type { PictureAdded, ProjectView, VersionSummary } from "@builder/site-model";
import { makeBakeryBrief } from "@builder/site-model/fixtures";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { routeMessages } from "@/server/http/messages";
import { call, dropTempStore, errorOf, jsonOf, useTempStore } from "@/server/http/test-support";
import { makeJpeg, makePng } from "@/server/images/samples";
import { storeLimits } from "@/server/store/file-store";
import { messages as storeMessages, pictureTooBig } from "@/server/store/messages";
import { snapshot } from "@/server/store/test-support";

import * as serve from "./[projectId]/pictures/[file]/route";
import * as upload from "./[projectId]/pictures/route";
import * as newProject from "./[projectId]/versions/[versionId]/new-project/route";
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

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

const send = (
  bytes: BodyInit | Uint8Array,
  options: {
    name?: string;
    type?: string;
    headers?: Record<string, string>;
    projectId?: string;
  } = {},
) =>
  call(upload.POST, {
    method: "POST",
    path: `/api/projects/${id}/pictures${options.name === undefined ? "" : `?name=${encodeURIComponent(options.name)}`}`,
    params: { projectId: options.projectId ?? id },
    body: bytes,
    headers: { "content-type": options.type ?? "image/png", ...options.headers },
  });

const fetchPicture = (file: string, headers: Record<string, string> = {}, projectId = id) =>
  call(serve.GET, {
    path: `/api/projects/${projectId}/pictures/${file}`,
    params: { projectId, file },
    headers,
  });

/** A body as a stream that records how much of it was pulled. */
function countedStream(size: number, chunk = 1024 * 1024) {
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= size) {
        controller.close();
        return;
      }
      const next = Math.min(chunk, size - sent);
      sent += next;
      controller.enqueue(new Uint8Array(next));
    },
  });
  return { stream, sent: () => sent };
}

describe("uploading a picture", () => {
  it("adds it from the raw body, its name from the query, and reads it back byte for byte", async () => {
    const data = makePng(3, 2);
    const added = await jsonOf<PictureAdded>(await send(data, { name: "shop front.png" }), 201);
    expect(added.asset).toMatchObject({
      hash: sha256(data),
      type: "image/png",
      width: 3,
      height: 2,
      bytes: data.byteLength,
      name: "shop front.png",
    });
    expect(added.transaction).toMatchObject({ actor: "owner", label: "Added a picture" });
    expect(added.notices).toEqual([]);

    const response = await fetchPicture(`${added.asset.hash}.png`);
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(data);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "image/png",
      "content-length": String(data.byteLength),
      etag: `"${added.asset.hash}"`,
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    });
    expect(response.headers.has("content-disposition")).toBe(false);
  });

  it("names a picture sent without a name “Picture”, and takes application/octet-stream", async () => {
    const added = await jsonOf<PictureAdded>(
      await send(makeJpeg(8, 8), { type: "application/octet-stream" }),
      201,
    );
    expect(added.asset).toMatchObject({ name: "Picture", type: "image/jpeg" });
  });

  it("answers a browser that has the picture with 304 and no body", async () => {
    const data = makePng(3, 2);
    const { asset } = await jsonOf<PictureAdded>(await send(data), 201);
    for (const given of [`"${asset.hash}"`, `W/"${asset.hash}"`, `"other", "${asset.hash}"`, "*"]) {
      const response = await fetchPicture(`${asset.hash}.png`, { "if-none-match": given });
      expect(response.status, given).toBe(304);
      expect(await response.text()).toBe("");
      expect(response.headers.get("etag")).toBe(`"${asset.hash}"`);
    }
    expect((await fetchPicture(`${asset.hash}.png`, { "if-none-match": '"other"' })).status).toBe(
      200,
    );
  });

  it("refuses something that isn't a picture, with a clear message, writing nothing", async () => {
    const before = await snapshot(dataDir);
    const error = await errorOf(
      await send(new TextEncoder().encode("<!doctype html><script>alert(1)</script>"), {
        name: "photo.png",
      }),
      415,
      "unsupported-picture",
      [id],
    );
    expect(error.message).toBe(storeMessages.notAPicture);
    expect(await snapshot(dataDir)).toEqual(before);
  });

  it("refuses a picture over the size limit before reading it, though it would be a picture if read", async () => {
    // A real PNG padded past the limit: the store would take it at the limit.
    const big = new Uint8Array(storeLimits.pictureBytes + 1);
    big.set(makePng(3, 2));
    const before = await snapshot(dataDir);
    const declared = countedStream(big.byteLength);
    const error = await errorOf(
      await call(upload.POST, {
        method: "POST",
        path: `/api/projects/${id}/pictures?name=big.png`,
        params: { projectId: id },
        body: declared.stream,
        headers: { "content-type": "image/png", "content-length": String(big.byteLength) },
      }),
      413,
      "too-large",
      [id],
    );
    expect(error.message).toBe(pictureTooBig(storeLimits.pictureBytes));
    expect(declared.sent()).toBeLessThanOrEqual(1024 * 1024);
    // With no declared length, it is counted and cut off at the limit.
    const undeclared = countedStream(storeLimits.pictureBytes * 3);
    await errorOf(
      await call(upload.POST, {
        method: "POST",
        path: `/api/projects/${id}/pictures`,
        params: { projectId: id },
        body: undeclared.stream,
        headers: { "content-type": "image/png" },
      }),
      413,
      "too-large",
      [id],
    );
    expect(undeclared.sent()).toBeLessThanOrEqual(storeLimits.pictureBytes + 2 * 1024 * 1024);
    expect(await snapshot(dataDir)).toEqual(before);
    // At the limit, it is taken.
    const added = await jsonOf<PictureAdded>(
      await send(big.subarray(0, storeLimits.pictureBytes), { name: "ok.png" }),
      201,
    );
    expect(added.asset.bytes).toBe(storeLimits.pictureBytes);
  });

  it("refuses what a web form sends, and a body of no type", async () => {
    for (const type of [
      "multipart/form-data; boundary=x",
      "application/x-www-form-urlencoded",
      "text/plain",
      "",
    ]) {
      await errorOf(await send(makePng(3, 2), { type }), 415, "unsupported-content", [id]);
    }
  });

  it("refuses a name too long to be a file's, or given twice", async () => {
    const tooLong = await errorOf(
      await send(makePng(3, 2), { name: "a".repeat(1001) }),
      400,
      "invalid-request",
      [id],
    );
    expect(tooLong.message).toBe(
      "“File name” is too long. Shorten it to 1000 characters or fewer.",
    );
    const twice = await call(upload.POST, {
      method: "POST",
      path: `/api/projects/${id}/pictures?name=a.png&name=b.png`,
      params: { projectId: id },
      body: makePng(3, 2),
      headers: { "content-type": "image/png" },
    });
    await errorOf(twice, 400, "invalid-request", [id]);
  });

  it("refuses an upload from another site, writing nothing", async () => {
    const before = await snapshot(dataDir);
    const error = await errorOf(
      await send(makePng(3, 2), { headers: { origin: "https://example.com" } }),
      403,
      "other-origin",
    );
    expect(error.message).toBe(routeMessages.otherOrigin);
    expect(await snapshot(dataDir)).toEqual(before);
  });
});

describe("serving a picture", () => {
  it("refuses an address whose extension isn't the stored type, as not found", async () => {
    const { asset } = await jsonOf<PictureAdded>(await send(makePng(3, 2)), 201);
    for (const extension of ["jpg", "gif", "webp"]) {
      const error = await errorOf(
        await fetchPicture(`${asset.hash}.${extension}`),
        404,
        "unknown-picture",
        [id],
      );
      expect(error.message).toBe(storeMessages.unknownPicture);
    }
  });

  it.each([
    "../../project.json",
    "..%2F..%2Fsite.json",
    "site.json",
    "x.png",
    `${"a".repeat(64)}`,
    `${"a".repeat(64)}.svg`,
    `${"A".repeat(64)}.png`,
    `${"a".repeat(63)}.png`,
    `${"a".repeat(64)}.png/..`,
  ])(
    "refuses a picture address that isn't one, or tries to leave the pictures folder: %s",
    async (file) => {
      const error = await errorOf(await fetchPicture(file), 404, "unknown-picture", [id]);
      expect(error.message).toBe(storeMessages.unknownPicture);
    },
  );

  it("refuses a query on a picture's address in words about the address", async () => {
    const { asset } = await jsonOf<PictureAdded>(await send(makePng(3, 2)), 201);
    const error = await errorOf(
      await call(serve.GET, {
        path: `/api/projects/${id}/pictures/${asset.hash}.png?x=1`,
        params: { projectId: id, file: `${asset.hash}.png` },
      }),
      400,
      "invalid-request",
      [id],
    );
    expect(error.message).toBe(routeMessages.addressExtra);
    expect(error.message).not.toMatch(/\bthis (?:change|site)\b/u);
  });

  it("refuses a hash the site doesn't have, and a site it doesn't know", async () => {
    await errorOf(await fetchPicture(`${"b".repeat(64)}.png`), 404, "unknown-picture", [id]);
    await errorOf(
      await fetchPicture(`${"b".repeat(64)}.png`, {}, "proj_0000000000"),
      404,
      "unknown-project",
      ["proj_0000000000"],
    );
    await errorOf(await fetchPicture(`${"b".repeat(64)}.png`, {}, "../.."), 404, "unknown-project");
  });

  it("refuses a picture asked for from another site's page", async () => {
    const { asset } = await jsonOf<PictureAdded>(await send(makePng(3, 2)), 201);
    await errorOf(
      await fetchPicture(`${asset.hash}.png`, { origin: "", "sec-fetch-site": "cross-site" }),
      403,
      "other-origin",
    );
    expect(
      (await fetchPicture(`${asset.hash}.png`, { origin: "", "sec-fetch-site": "same-origin" }))
        .status,
    ).toBe(200);
  });

  it("answers a wrong method with 405", async () => {
    const response = await serve.POST(new Request("http://localhost:3000/x", { method: "POST" }));
    expect(response.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
    await errorOf(response, 405, "method-not-allowed");
    const uploadGet = await upload.GET(new Request("http://localhost:3000/x"));
    expect(uploadGet.headers.get("allow")).toBe("POST, OPTIONS");
    await errorOf(uploadGet, 405, "method-not-allowed");
  });
});

describe("a new site from a saved version", () => {
  it("brings the version's pictures across, readable in the new site", async () => {
    const data = makeJpeg(16, 16);
    const { asset } = await jsonOf<PictureAdded>(await send(data, { type: "image/jpeg" }), 201);
    const saved = await jsonOf<VersionSummary>(
      await call(versions.POST, {
        path: `/api/projects/${id}/versions`,
        params: { projectId: id },
        json: { name: "With the picture" },
      }),
      201,
    );
    const made = await jsonOf<ProjectView>(
      await call(newProject.POST, {
        method: "POST",
        path: `/api/projects/${id}/versions/${saved.id}/new-project`,
        params: { projectId: id, versionId: saved.id },
      }),
      201,
    );
    expect(Object.values(made.site.assets)).toEqual([asset]);
    expect(await readdir(path.join(dataDir, "projects", made.id, "assets"))).toEqual([
      `${asset.hash}.jpg`,
    ]);
    const response = await fetchPicture(`${asset.hash}.jpg`, {}, made.id);
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(data);
  });
});
