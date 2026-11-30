// @vitest-environment node
import { describe, expect, it } from "vitest";

import { checkOrigin } from "./origin";

const check = (headers: Record<string, string>, url = "http://localhost:3000/api/projects") =>
  checkOrigin(new Headers(headers), url);

describe("the same-origin check", () => {
  it.each([
    [
      "the builder's page on localhost",
      { host: "localhost:3000", origin: "http://localhost:3000" },
    ],
    [
      "the builder's page on 127.0.0.1",
      { host: "127.0.0.1:3100", origin: "http://127.0.0.1:3100" },
    ],
    ["the builder's page on [::1]", { host: "[::1]:3000", origin: "http://[::1]:3000" }],
    ["a page on the default port", { host: "localhost", origin: "http://localhost" }],
    ["the default port written out", { host: "localhost:80", origin: "http://localhost" }],
    ["a host in capitals", { host: "LOCALHOST:3000", origin: "http://localhost:3000" }],
    ["curl: no Origin, no Sec-Fetch-Site", { host: "localhost:3000" }],
    [
      "a picture on the builder's own page",
      { host: "localhost:3000", "sec-fetch-site": "same-origin" },
    ],
    ["an address typed in", { host: "localhost:3000", "sec-fetch-site": "none" }],
  ])("answers %s", (_, headers) => {
    expect(check(headers)).toEqual({ ok: true });
  });

  it.each([
    ["another website", { host: "localhost:3000", origin: "https://example.com" }],
    ["another port on this machine", { host: "localhost:3000", origin: "http://localhost:3001" }],
    [
      "127.0.0.1 posting to localhost (another origin to a browser)",
      { host: "localhost:3000", origin: "http://127.0.0.1:3000" },
    ],
    ["a sandboxed frame or a file", { host: "localhost:3000", origin: "null" }],
    ["an Origin that isn't an address", { host: "localhost:3000", origin: "not an origin" }],
    ["an Origin that isn't http", { host: "localhost:3000", origin: "file://localhost:3000" }],
    [
      "a website that points its own name at this machine (DNS rebinding)",
      { host: "evil.example:3000", origin: "http://evil.example:3000" },
    ],
    ["a rebinding page's picture or link", { host: "evil.example:3000" }],
    ["another machine on the network", { host: "192.168.1.20:3000" }],
    [
      "a forwarded host, which is never trusted",
      {
        host: "builder.example",
        "x-forwarded-host": "localhost:3000",
        origin: "http://localhost:3000",
      },
    ],
    [
      "a picture on another site's page",
      { host: "localhost:3000", "sec-fetch-site": "cross-site" },
    ],
    ["a page on another port", { host: "localhost:3000", "sec-fetch-site": "same-site" }],
    ["a Host with a path in it", { host: "localhost:3000/x" }],
    ["a Host with a name and password", { host: "user:pass@localhost:3000" }],
  ])("refuses %s", (_, headers) => {
    const result = check(headers);
    expect(result.ok).toBe(false);
  });

  it("uses the request's own address only when there is no Host header", () => {
    expect(check({}, "http://localhost:3000/api/projects")).toEqual({ ok: true });
    expect(check({}, "http://example.com/api/projects").ok).toBe(false);
  });
});
