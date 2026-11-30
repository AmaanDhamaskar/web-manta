// @vitest-environment node
//
// The builder listens on this machine only. v0 has no sign-in, so the project
// API answers whoever can reach the port; the same-origin check (`origin.ts`)
// keeps other websites in the person's own browser out, but any client on the
// network can forge the headers it reads. What keeps other machines out is the
// server's own address: both scripts that start it must bind to loopback.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const manifest = JSON.parse(
  readFileSync(path.join(import.meta.dirname, "..", "..", "package.json"), "utf8"),
) as { scripts?: Record<string, string> };

const loopback = new Set(["127.0.0.1", "::1", "[::1]", "localhost"]);

/** The hostnames a `next dev` or `next start` command line names, in order. */
function hostnamesOf(command: string): string[] {
  const words = command.split(/\s+/u);
  const found: string[] = [];
  words.forEach((word, index) => {
    if (word === "--hostname" || word === "-H") found.push(words[index + 1] ?? "");
    const joined = /^(?:--hostname|-H)=(.*)$/u.exec(word);
    if (joined) found.push(joined[1] ?? "");
  });
  return found;
}

describe("where the builder listens", () => {
  it.each(["dev", "start"])("the %s script binds to loopback, and only to loopback", (name) => {
    const command = manifest.scripts?.[name] ?? "";
    expect(command).toMatch(/^next (?:dev|start)\b/u);
    const hostnames = hostnamesOf(command);
    expect(hostnames, command).toEqual(["127.0.0.1"]);
    expect(hostnames.every((hostname) => loopback.has(hostname))).toBe(true);
  });

  it("reads a hostname however it is written", () => {
    expect(hostnamesOf("next start --port 3000")).toEqual([]);
    expect(hostnamesOf("next start -H 0.0.0.0 --port 3000")).toEqual(["0.0.0.0"]);
    expect(hostnamesOf("next dev --hostname=127.0.0.1")).toEqual(["127.0.0.1"]);
  });
});
