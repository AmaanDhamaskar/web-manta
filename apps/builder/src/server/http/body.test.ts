// @vitest-environment node
import * as z from "zod";
import { describe, expect, it } from "vitest";

import { bodyLimits, readBody, readJsonBody, saysJson } from "./body";

/** A body as a stream that records how much of it was pulled. */
function countedStream(chunks: Uint8Array[]): {
  stream: ReadableStream<Uint8Array>;
  pulled: () => number;
} {
  let index = 0;
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[index];
      index += 1;
      if (chunk === undefined) {
        controller.close();
        return;
      }
      pulled += chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  return { stream, pulled: () => pulled };
}

const post = (body: BodyInit | null, headers: Record<string, string> = {}) =>
  new Request("http://localhost:3000/x", {
    method: "POST",
    headers,
    body,
    ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
  });

describe("reading a body with a limit", () => {
  it("refuses a declared length over the limit without reading a byte", async () => {
    const counted = countedStream([new Uint8Array(10), new Uint8Array(10)]);
    const read = await readBody(post(counted.stream, { "content-length": "101" }), 100);
    expect(read).toEqual({ ok: false, reason: "too-large" });
    expect(counted.pulled()).toBe(0);
  });

  it("counts a body with no declared length as it arrives, and stops at the limit", async () => {
    const chunks = Array.from({ length: 50 }, () => new Uint8Array(30).fill(7));
    const counted = countedStream(chunks);
    const read = await readBody(post(counted.stream), 100);
    expect(read).toEqual({ ok: false, reason: "too-large" });
    // It stopped at the chunk that took it past 100 bytes, not at the end.
    expect(counted.pulled()).toBeLessThanOrEqual(150);
  });

  it("counts a body that declares less than it sends, and stops at the limit", async () => {
    const counted = countedStream(Array.from({ length: 50 }, () => new Uint8Array(30)));
    const read = await readBody(post(counted.stream, { "content-length": "10" }), 100);
    expect(read).toEqual({ ok: false, reason: "too-large" });
    expect(counted.pulled()).toBeLessThanOrEqual(150);
  });

  it("takes a body of exactly the limit, whole, in chunks or not", async () => {
    const bytes = Uint8Array.from({ length: 100 }, (_, index) => index);
    const chunked = countedStream([
      bytes.subarray(0, 33),
      bytes.subarray(33, 70),
      bytes.subarray(70),
    ]);
    expect(await readBody(post(chunked.stream), 100)).toEqual({ ok: true, bytes });
    expect(await readBody(post(bytes, { "content-length": "100" }), 100)).toEqual({
      ok: true,
      bytes,
    });
    expect(await readBody(post(null), 100)).toEqual({ ok: true, bytes: new Uint8Array(0) });
  });

  it("refuses a declared length that isn't a number", async () => {
    for (const length of ["-1", "ten", "1e3", "99999999999999999"]) {
      expect(await readBody(post("{}", { "content-length": length }), 100)).toEqual({
        ok: false,
        reason: "unreadable",
      });
    }
  });

  it("says a body was unreadable when its stream fails", async () => {
    const failing = new ReadableStream<Uint8Array>({
      pull() {
        throw new Error("connection reset");
      },
    });
    expect(await readBody(post(failing), 100)).toEqual({ ok: false, reason: "unreadable" });
  });

  it("has limits sized to what the store saves", () => {
    expect(bodyLimits.change).toBe(8 * 1024 * 1024);
    expect(bodyLimits.small).toBe(64 * 1024);
  });
});

describe("a JSON body", () => {
  const schema = z.strictObject({ name: z.string().max(5) });
  const options = { limit: 100, tooLarge: "Too big.", subject: "change" } as const;

  it("knows JSON from its type", () => {
    for (const type of [
      "application/json",
      "Application/JSON",
      "application/json; charset=utf-8",
      'application/json;charset="UTF-8"',
    ]) {
      expect(saysJson(new Headers({ "content-type": type })), type).toBe(true);
    }
    for (const type of [
      "text/plain",
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "application/json; charset=latin1",
      "application/jsonx",
    ]) {
      expect(saysJson(new Headers({ "content-type": type })), type).toBe(false);
    }
    expect(saysJson(new Headers())).toBe(false);
  });

  it("refuses what a web form can send, before reading it", async () => {
    for (const type of [
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "text/plain",
    ]) {
      const counted = countedStream([new TextEncoder().encode('{"name":"a"}')]);
      const read = await readJsonBody(
        post(counted.stream, { "content-type": type }),
        schema,
        options,
      );
      expect(read).toMatchObject({ ok: false, error: { code: "unsupported-content" } });
      expect(counted.pulled()).toBe(0);
    }
    const untyped = await readJsonBody(post(new Uint8Array([0x7b, 0x7d])), schema, options);
    expect(untyped).toMatchObject({ ok: false, error: { code: "unsupported-content" } });
  });

  it("refuses a body over the limit with the route's words, though it would be valid if read", async () => {
    const valid = JSON.stringify({ name: "a" }).padEnd(101, " ");
    expect(JSON.parse(valid)).toEqual({ name: "a" });
    const read = await readJsonBody(
      post(valid, { "content-type": "application/json" }),
      schema,
      options,
    );
    expect(read).toEqual({ ok: false, error: { code: "too-large", message: "Too big." } });
  });

  it("refuses text that isn't JSON or isn't UTF-8", async () => {
    for (const body of ['{"name":', new Uint8Array([0x22, 0xff, 0x22])]) {
      const read = await readJsonBody(
        post(body, { "content-type": "application/json" }),
        schema,
        options,
      );
      expect(read).toMatchObject({ ok: false, error: { code: "unreadable-request" } });
    }
  });

  it("names what is wrong, in the person's words", async () => {
    const read = await readJsonBody(
      post(JSON.stringify({ name: "far too long", extra: 1 }), {
        "content-type": "application/json",
      }),
      schema,
      options,
    );
    expect(read).toMatchObject({ ok: false, error: { code: "invalid-request", moreProblems: 0 } });
    if (read.ok) return;
    expect(read.error.problems?.map((problem) => problem.path)).toEqual([["name"], ["extra"]]);
  });

  it("takes an empty body without a type where the body may be left out, and nothing else", async () => {
    const optional = { ...options, optional: true };
    expect(await readJsonBody(post(null), z.strictObject({}), optional)).toEqual({
      ok: true,
      value: {},
    });
    expect(await readJsonBody(post(""), z.strictObject({}), optional)).toMatchObject({
      ok: false,
      error: { code: "unsupported-content" },
    });
    // Bytes with no type at all (a typeless Blob, a stream) are never read as JSON.
    const typeless = new Blob(['{"final":true}']);
    expect(typeless.type).toBe("");
    const schema = z.strictObject({ final: z.literal(true).optional() });
    for (const body of [
      typeless,
      countedStream([new TextEncoder().encode('{"final":true}')]).stream,
    ]) {
      const request = post(body);
      expect(request.headers.get("content-type")).toBeNull();
      expect(await readJsonBody(request, schema, optional)).toMatchObject({
        ok: false,
        error: { code: "unsupported-content" },
      });
    }
    expect(
      await readJsonBody(
        post("{}", { "content-type": "application/json" }),
        z.strictObject({}),
        optional,
      ),
    ).toEqual({ ok: true, value: {} });
    expect(
      await readJsonBody(
        post('{"x":1}', { "content-type": "application/json" }),
        z.strictObject({}),
        optional,
      ),
    ).toMatchObject({ ok: false, error: { code: "invalid-request" } });
  });
});
