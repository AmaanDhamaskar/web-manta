// @vitest-environment node
//
// The builder listens on this computer only. v0 has no sign-in, so the project
// API answers whoever can reach the port; the same-origin check (`origin.ts`)
// keeps other websites in the person's own browser out, but any client on the
// network can forge the headers it reads. What keeps other machines out is the
// server's own address: everything in the repository that starts the builder
// must bind it to 127.0.0.1.
//
// What this guards against is accident: a person or an agent, in the ordinary
// course of work, adding or changing a script, a workspace or the browser
// tests' server so that the builder's server listens beyond this computer
// without anyone noticing. It is not a defence against someone set on getting
// round it, who can edit this test, start a server from code, or hide a command
// in a file the test doesn't read.
//
// What protects the builder is that nothing changes without an edit to the list
// below. Every script of every `package.json` the walk finds (every folder but
// `node_modules`, `.git` and `.next`, and the data folder `.data` at the root;
// a linked folder fails instead of being followed), the root's `workspaces`
// value, and every server in `apps/builder/playwright.config.ts` are written in
// `listed`, character for character, with a label saying what each does. One
// that isn't listed, a listed one whose text differs, and a listed one that no
// longer exists each fail. No rule decides which scripts matter: reading shell
// and npm forms to decide that was tried twice, and each review found forms that
// got past it. A task that adds or changes a script edits this list.
//
// The checks on the listed text (`textProblems`) are a second line: they hold a
// label to what the text says, as far as text can show it. What this test can't
// see: a server started from code in any language a script runs (a custom server
// file, `node x.mjs`, `sh x.sh`, `make`, an inline `node -e`, an encoded pipe);
// values filled in from outside the list (`config`, the environment, `.npmrc`
// settings such as `script-shell` or `node-options`); Playwright configuration
// files other than `apps/builder/playwright.config.ts`, and a `webServer`
// command that depends on the environment (it is read in this test's own);
// Next.js's standalone server, which reads `HOSTNAME`, not `--hostname`; the
// debugger's `--inspect` address; and a line listed with the wrong label beyond
// what the checks catch.
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
  type Dirent,
} from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import playwrightConfig from "../../playwright.config";

const appDir = path.join(import.meta.dirname, "..", "..");
const repoRoot = path.join(appDir, "..", "..");

/** A command the repository runs: a manifest's script, or a server the browser tests start. */
interface Command {
  /** Where it is written, from the repository root ("apps/builder/package.json"). */
  file: string;
  /** The script's name, "webServer" for the browser tests' server, or {@link workspacesName}. */
  name: string;
  text: string;
}

/** What a listed command does, as whoever listed it says. */
type Label = "starts the server" | "runs a script that starts it" | "starts no server";

type Entry = readonly [file: string, name: string, text: string, label: Label];

const starts: Label = "starts the server";
const runs: Label = "runs a script that starts it";
const none: Label = "starts no server";

/**
 * Every script of every manifest the walk finds (all but those inside
 * `node_modules`, `.git`, `.next` and the root's `.data`), the root's
 * `workspaces` value, and every server in `apps/builder/playwright.config.ts`,
 * exactly as written. Adding or changing a script costs one line here. The
 * builder has no sign-in: a line labelled as starting the server must end on
 * `--hostname 127.0.0.1`, and a script that starts any other kind of server (a
 * static preview, say) should bind 127.0.0.1 too.
 */
// prettier-ignore
const listed: readonly Entry[] = [
  ["package.json", '(the "workspaces" field)', '["apps/*","packages/*"]', none],
  ["package.json", "dev", "npm run dev --workspace @builder/app --", runs],
  ["package.json", "build", "npm run build --workspace @builder/app --", none],
  ["package.json", "typecheck", "npm run typecheck --workspaces && tsc --noEmit -p tooling/tsconfig.json", none],
  ["package.json", "lint", "eslint --max-warnings 0 . && prettier --check .", none],
  ["package.json", "format", "prettier --write .", none],
  ["package.json", "test", "vitest run", none],
  ["package.json", "e2e", "npm run e2e --workspace @builder/app --", none],
  ["package.json", "verify", "npm run lint && npm run typecheck && npm run test && npm run build", none],
  ["package.json", "eval", "node scripts/eval.mjs", none],

  ["apps/builder/package.json", "dev", "next dev --port 3000 --hostname 127.0.0.1", starts],
  ["apps/builder/package.json", "build", "next build", none],
  ["apps/builder/package.json", "start", "next start --port 3000 --hostname 127.0.0.1", starts],
  ["apps/builder/package.json", "typecheck", "next typegen && tsc --noEmit -p tsconfig.json", none],
  ["apps/builder/package.json", "test", "vitest run --config ../../vitest.config.mts --project builder", none],
  ["apps/builder/package.json", "e2e", "playwright test", none],
  ["apps/builder/playwright.config.ts", "webServer", "next build && next start --port 3100 --hostname 127.0.0.1", starts],

  ["packages/blocks/package.json", "typecheck", "tsc --noEmit -p tsconfig.json", none],
  ["packages/blocks/package.json", "test", "vitest run --config ../../vitest.config.mts --project blocks", none],
  ["packages/checks/package.json", "typecheck", "tsc --noEmit -p tsconfig.json", none],
  ["packages/checks/package.json", "test", "vitest run --config ../../vitest.config.mts --project checks", none],
  ["packages/exporter/package.json", "typecheck", "tsc --noEmit -p tsconfig.json", none],
  ["packages/exporter/package.json", "test", "vitest run --config ../../vitest.config.mts --project exporter", none],
  ["packages/harness/package.json", "typecheck", "tsc --noEmit -p tsconfig.json", none],
  ["packages/harness/package.json", "test", "vitest run --config ../../vitest.config.mts --project harness", none],
  ["packages/site-model/package.json", "typecheck", "tsc --noEmit -p tsconfig.json", none],
  ["packages/site-model/package.json", "test", "vitest run --config ../../vitest.config.mts --project site-model", none],

  // The Stageshow skill as installed (data, not this product's scripts; listed all the same).
  [".claude/skills/stageshow/package.json", "dev", "node scripts/dev.mjs", none],
  [".claude/skills/stageshow/package.json", "typecheck", "tsc --noEmit -p playground", none],
  [".claude/skills/stageshow/package.json", "build", "vite build playground --config playground/vite.config.ts", none],
  [".claude/skills/stageshow/package.json", "check:css", "node scripts/class-clash.mjs --bundle teaching --bundle examples/looks examples teaching", none],
];

// --- finding the commands --------------------------------------------------

/** Folders never searched: installed packages, version control, Next.js's build output. */
const skippedAnywhere = new Set(["node_modules", ".git", ".next"]);
/** The default data folder, where sites are kept, at the root only. */
const skippedAtRoot = new Set([".data"]);

/** The name under which the root manifest's `workspaces` value is listed. */
const workspacesName = '(the "workspaces" field)';

/**
 * Every `package.json` under `root` (in any case, `Package.json` too), as paths
 * from it, found by walking every folder but those above, a folder named
 * `package.json` included: a manifest npm would run is never hidden by a rule.
 * A `package.json` that links to a file is read. A linked folder is a problem,
 * not followed: npm follows a linked workspace, and this test can't vouch for
 * what it points to. A folder that can't be read is a problem; one that vanished
 * while walking is passed over.
 */
function findManifests(root: string, from = ""): { files: string[]; problems: string[] } {
  const files: string[] = [];
  const problems: string[] = [];
  let entries: Dirent[];
  try {
    entries = readdirSync(path.join(root, from), { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { files, problems };
    problems.push(
      `The folder ${from === "" ? "at the root" : from} can't be read, so the scripts in it can't be checked. Make it readable, or remove it.`,
    );
    return { files, problems };
  }
  for (const entry of entries) {
    const at = from === "" ? entry.name : `${from}/${entry.name}`;
    const isManifest = entry.name.toLowerCase() === "package.json";
    if (entry.isDirectory()) {
      if (skippedAnywhere.has(entry.name) || (from === "" && skippedAtRoot.has(entry.name))) {
        continue;
      }
      const inner = findManifests(root, at);
      files.push(...inner.files);
      problems.push(...inner.problems);
    } else if (entry.isSymbolicLink()) {
      let target: "folder" | "file" | "missing";
      try {
        target = statSync(path.join(root, at)).isDirectory() ? "folder" : "file";
      } catch {
        target = "missing";
      }
      if (target === "folder") {
        problems.push(
          `${at} is a linked folder. npm follows a linked workspace folder, but this test can't vouch for what it points to, so the repository may hold none (outside node_modules, .git, .next and the root .data). Replace it with a real folder.`,
        );
      } else if (isManifest) {
        // A link is read whatever it points to: one that isn't a file fails to read, and says so.
        files.push(at);
      }
    } else if (entry.isFile() && isManifest) {
      files.push(at);
    }
  }
  return { files: files.sort(), problems };
}

/**
 * The scripts of these manifests, the root's `workspaces` value as one more
 * command, and a problem for each manifest that can't be read and each other
 * manifest that names workspaces.
 */
function readScripts(
  root: string,
  files: readonly string[],
): { commands: Command[]; problems: string[] } {
  const commands: Command[] = [];
  const problems: string[] = [];
  for (const file of files) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(path.join(root, file), "utf8").replace(/^\uFEFF/u, ""));
    } catch {
      problems.push(
        `${file} can't be read as JSON, so its scripts can't be checked. Fix the file.`,
      );
      continue;
    }
    const record = typeof parsed === "object" && parsed !== null ? parsed : {};
    if ("workspaces" in record) {
      if (file === "package.json") {
        commands.push({ file, name: workspacesName, text: JSON.stringify(record.workspaces) });
      } else {
        problems.push(
          `${file} has a "workspaces" field. Only the root's package.json may name workspaces, so that the list in this test sees every folder npm runs scripts in. Take it out, or name the folder in the root's workspaces.`,
        );
      }
    }
    const scripts = "scripts" in record ? record.scripts : undefined;
    if (typeof scripts !== "object" || scripts === null) continue;
    for (const [name, text] of Object.entries(scripts)) {
      commands.push({ file, name, text: String(text) });
    }
  }
  return { commands, problems };
}

// --- the checks --------------------------------------------------------------

/**
 * The Next.js commands that start no server, from the installed CLI's own list
 * (`node_modules/next/dist/bin/next`, 16.4.6: analyze, build, dev,
 * experimental-request-insights, experimental-test, export, info, internal,
 * start, telemetry, typegen, upgrade). Left out: `dev` and `start`; `analyze`
 * (serves a web page); `experimental-test` (starts the app for its tests);
 * `export`, `upgrade`, `internal` and `experimental-request-insights`, which a
 * script here has no use for. There is no `next lint` any more: `dev` is the
 * default command, so `next lint` would start a server on a folder named lint.
 */
const noServerCommands = ["build", "typegen", "info", "telemetry"];

/** The text with quotes, backslashes and carets taken out, in lower case: `ne""xt`, `ne\xt` and `NEXT` all read `next`. */
const cleaned = (text: string): string => text.replace(/["'\\^]/gu, "").toLowerCase();

/** The words of a cleaned command line; `=` splits too, so `--hostname=x` and `-H=x` read as two words. */
const wordsOf = (text: string): string[] =>
  text.split(/[\s;&|()<>=]+/u).filter((word) => word !== "");

/** The parts of a command line, run one after another or side by side: split at `&&`, `||`, `;`, `|`, `&` and line ends. */
const partsOf = (text: string): string[] => text.split(/&&|\|\||[;|&\n]/u);

/** Programs that run packages: after one, `next` is always read as Next.js. */
const runners = new Set(["npx", "pnpx", "bunx", "npm", "pnpm", "yarn", "bun", "corepack"]);

/**
 * Where a cleaned part names Next.js as a command: the word `next`, a path
 * ending in `/next`, or `next@<version>`; not `.next`, `next-sitemap` or
 * `@next/codemod`. A bare `next` right after an option (`--suite next`) is read
 * as that option's value, unless the part runs a package tool.
 */
function nextAt(words: readonly string[]): number[] {
  const runsPackages = words.some((word) => runners.has(word));
  return words.flatMap((word, index) => {
    const isNext = word === "next" || word.endsWith("/next") || word.startsWith("next@");
    if (!isNext) return [];
    const previous = words[index - 1] ?? "";
    const optionValue = word === "next" && previous.startsWith("-") && previous !== "--";
    return optionValue && !runsPackages ? [] : [index];
  });
}

/** The Next.js command in a cleaned part that starts a server, or undefined when each names a command that starts none (with no `dev` or `start` after it). */
function serverCommandIn(part: string): string | undefined {
  const words = wordsOf(part);
  for (const index of nextAt(words)) {
    const rest = words.slice(index);
    const runsNone =
      noServerCommands.includes(rest[1] ?? "") &&
      !rest.slice(2).some((word) => word === "dev" || word === "start");
    if (!runsNone) return rest.join(" ");
  }
  return undefined;
}

/** Text the shell or npm fills in when the script runs. */
const expanded = /[$`*?[{%]/gu;

/** The way out for a line that trips a check but truly starts no server of Next.js's. */
const widen =
  "If the line truly starts no Next.js server, widen this check in apps/builder/src/server/listen.test.ts and record why in docs/decisions.md.";

/** What the text of a listed command says against its label: one line each, empty when nothing does. */
function textProblems([file, name, text, label]: Entry): string[] {
  const where = `${file} “${name}”: ${text}\n  `;
  const clean = cleaned(text);
  const words = wordsOf(clean);
  const problems: string[] = [];
  for (const word of words.filter((each) => each.startsWith("-h"))) {
    problems.push(
      `${where}It has a -H option (“${word}”). The builder's server must be given --hostname 127.0.0.1, and nothing else. ${widen}`,
    );
  }
  words.forEach((word, index) => {
    const value = words[index + 1];
    if (word === "--hostname" && value !== "127.0.0.1") {
      problems.push(
        `${where}It gives --hostname the value “${value ?? ""}”, not 127.0.0.1. The builder's server must listen on this computer only. ${widen}`,
      );
    }
  });
  for (const part of partsOf(clean)) {
    const server = serverCommandIn(part);
    if (server === undefined) continue;
    if (label === starts) {
      if (wordsOf(part).slice(-2).join(" ") !== "--hostname 127.0.0.1") {
        problems.push(
          `${where}Its part “${part.trim()}” starts Next.js (“${server}”) without ending its options on --hostname 127.0.0.1. ${widen}`,
        );
      }
    } else {
      problems.push(
        `${where}It is labelled “${label}” but runs Next.js as “${server}”, which may start a server; only ${noServerCommands.map((word) => `next ${word}`).join(", ")} start none. If it starts the server, label it “${starts}” and end it on --hostname 127.0.0.1. ${widen}`,
      );
    }
  }
  const filled = [...new Set(text.match(expanded) ?? [])];
  if (filled.length > 0 && (/dev|start|host/u.test(clean) || nextAt(words).length > 0)) {
    problems.push(
      `${where}It uses text the shell or npm fills in when it runs (${filled.join(" ")}) beside a word about the server. A script that may start the server must be written out in full. ${widen}`,
    );
  }
  return problems;
}

/** What to do about a script that isn't listed as it is. */
const listAdvice =
  "Every script is listed in apps/builder/src/server/listen.test.ts so that no way of starting the builder's server appears unnoticed. The builder has no sign-in, so its server must listen on this computer only (--hostname 127.0.0.1). Add or correct its line in `listed`, with the label that fits (“starts the server”, “runs a script that starts it” or “starts no server”). A script that starts another kind of server (a static preview, for example) should bind 127.0.0.1 too.";

/** Everything wrong with these commands against the list: one line each, empty when nothing is. */
function problemsWith(commands: readonly Command[], list: readonly Entry[]): string[] {
  const problems: string[] = [];
  for (const command of commands) {
    const entry = list.find(([file, name]) => file === command.file && name === command.name);
    if (entry === undefined) {
      problems.push(
        `${command.file} “${command.name}” isn't listed: ${command.text}\n  ${listAdvice}`,
      );
    } else if (entry[2] !== command.text) {
      problems.push(
        `${command.file} “${command.name}” has changed: it is now ${command.text}\n  ${listAdvice}`,
      );
    }
  }
  for (const entry of list) {
    const [file, name] = entry;
    if (!commands.some((command) => command.file === file && command.name === name)) {
      problems.push(
        `${file} “${name}” is listed but no longer exists: take its line out of \`listed\`.`,
      );
    }
    problems.push(...textProblems(entry));
  }
  return problems;
}

/** The browser tests' servers, from a Playwright config's `webServer` value: each one, the first named "webServer". */
function webServersOf(webServer: typeof playwrightConfig.webServer): Command[] {
  return [webServer ?? []].flat().map((server, index) => ({
    file: "apps/builder/playwright.config.ts",
    name: index === 0 ? "webServer" : `webServer ${index + 1}`,
    text: server.command,
  }));
}

/** The repository's commands: every manifest's scripts, the root's workspaces and the browser tests' servers, with anything that can't be read. */
function repository(root = repoRoot): { commands: Command[]; problems: string[] } {
  const found = findManifests(root);
  const read = readScripts(root, found.files);
  return {
    commands: [...read.commands, ...webServersOf(playwrightConfig.webServer)],
    problems: [...found.problems, ...read.problems],
  };
}

// --- the tests ---------------------------------------------------------------

describe("where the builder listens", () => {
  it("every script, workspace and server in the repository is listed as it is, and its text keeps to its label", () => {
    const { commands, problems } = repository();
    expect([...problems, ...problemsWith(commands, listed)]).toEqual([]);
    expect(commands.length).toBe(listed.length);
  });

  describe("the list", () => {
    const real = (): Command[] => listed.map(([file, name, text]) => ({ file, name, text }));
    const app = "apps/builder/package.json";
    const changedTo = (name: string, text: string): Command[] =>
      real().map((command) =>
        command.file === app && command.name === name ? { ...command, text } : command,
      );

    it("refuses a script that isn't listed, with what to do", () => {
      for (const command of [
        { file: app, name: "dev2", text: "next" },
        { file: app, name: "dev2", text: 'ne""xt -p 3431' },
        { file: app, name: "dev2", text: "npx next@16.4.6 -p 3432" },
        { file: app, name: "dev2", text: "node -e \"require('next/dist/cli/next-dev')\"" },
        {
          file: "package.json",
          name: "serve",
          text: 'npm run st""art -w @builder/app -- --host""name 0.0.0.0',
        },
        { file: "tools/a/b/package.json", name: "start", text: "next start" },
        { file: "package.json", name: "pw", text: "npx playwright install chromium" },
      ]) {
        expect(problemsWith([...real(), command], listed)).toEqual([
          `${command.file} “${command.name}” isn't listed: ${command.text}\n  ${listAdvice}`,
        ]);
      }
    });

    it("refuses a listed script whose text has changed, by a single character, and a listed one that is gone", () => {
      for (const [name, text] of [
        ["start", "next start --port 3000 --hostname 127.0.0.1 -H0.0.0.0"],
        // A trailing space; a change of case; quotes only; a doubled space.
        ["build", "next build "],
        ["build", "Next build"],
        ["build", '"next" build'],
        ["build", "next  build"],
        // A Cyrillic letter that looks like the Latin “e”.
        ["build", "n\u0435xt build"],
        // A full-width “n”, which Unicode normalisation (NFKC) turns into “n”.
        ["build", "\uFF4Eext build"],
      ] as const) {
        expect(problemsWith(changedTo(name, text), listed), JSON.stringify(text)).toEqual([
          `${app} “${name}” has changed: it is now ${text}\n  ${listAdvice}`,
        ]);
      }
      const gone = real().filter((command) => command.name !== "eval");
      expect(problemsWith(gone, listed)).toEqual([
        "package.json “eval” is listed but no longer exists: take its line out of `listed`.",
      ]);
    });

    it("reads every server the browser tests start, not only the first", () => {
      const two = webServersOf([
        { command: "next build && next start --port 3100 --hostname 127.0.0.1" },
        { command: "next start --port 3300 --hostname 127.0.0.1" },
      ]);
      const commands = [...real().filter((command) => command.name !== "webServer"), ...two];
      expect(problemsWith(commands, listed)).toEqual([
        `apps/builder/playwright.config.ts “webServer 2” isn't listed: next start --port 3300 --hostname 127.0.0.1\n  ${listAdvice}`,
      ]);
    });
  });

  describe("the checks on listed text, which catch what a wrong line would let through", () => {
    /** The problems of one command listed with `label`: only the text checks can find any. */
    const listedAs = (text: string, label: Label): string[] => {
      const entry: Entry = ["package.json", "x", text, label];
      return problemsWith([{ file: "package.json", name: "x", text }], [entry]);
    };

    it("pass every line as listed today", () => {
      expect(listed.flatMap(textProblems)).toEqual([]);
    });

    it("refuse -H in any spelling, and a --hostname other than 127.0.0.1, whatever the label", () => {
      for (const text of [
        "npm run dev --workspace @builder/app -- -H 0.0.0.0",
        "npm run dev --workspace @builder/app -- -H0.0.0.0",
        "npm run dev --workspace @builder/app -- -H=0.0.0.0",
      ]) {
        expect(listedAs(text, runs).join("\n"), text).toMatch(/It has a -H option \(“-h/u);
      }
      for (const text of [
        "npm run dev --workspace @builder/app -- --hostname 0.0.0.0",
        "npm run dev --workspace @builder/app -- --hostname=0.0.0.0",
        "npm run dev --workspace @builder/app -- --HOSTNAME 0.0.0.0",
        'npm run dev --workspace @builder/app -- --host""name 0.0.0.0',
      ]) {
        expect(listedAs(text, runs).join("\n"), text).toMatch(/the value “0\.0\.0\.0”, not 127/u);
      }
      expect(listedAs("next start --hostname", starts).join("\n")).toMatch(/the value “”/u);
    });

    it("refuse a part of a server line that starts Next.js without ending on --hostname 127.0.0.1", () => {
      const problems = (text: string) => listedAs(text, starts).join("\n");
      expect(
        problems("next build && next start --port 3100 --hostname 127.0.0.1 && next dev -p 3300"),
      ).toMatch(/Its part “next dev -p 3300” starts Next.js/u);
      expect(problems("next start --port 3000 && echo --hostname 127.0.0.1")).toMatch(
        /Its part “next start --port 3000” starts Next.js/u,
      );
      expect(problems("next build dev --hostname 127.0.0.1 ; next build start")).toMatch(
        /“next build start”/u,
      );
      // A single & runs the next part beside it, and a line end after it.
      expect(problems("next start --hostname 127.0.0.1 & next dev")).toMatch(/“next dev”/u);
      expect(problems("next start --hostname 127.0.0.1\nnext dev")).toMatch(/“next dev”/u);
      expect(problems("next start --port 3000 --hostname 127.0.0.1 | tee log")).toBe("");
    });

    it("refuse Next.js starting a server in a line labelled as not starting one, however it is spelled", () => {
      for (const [text, label] of [
        ["next start -p 3001", none],
        ["next start -H 0.0.0.0", runs],
        ['ne""xt start', none],
        ["ne\\xt start", none],
        ["ne^xt start", none],
        ["NEXT start", none],
        ["next", none],
        ["next lint", none],
        ["next build && next analyze", none],
        ["node node_modules/next/dist/bin/next", none],
        ["npx next@16.4.6", none],
        ["npx --yes next", none],
        ["cross-env PORT=3001 next start", none],
      ] as const) {
        expect(listedAs(text, label).join("\n"), text).toMatch(
          /but runs Next\.js as “.*”, which may start a server/u,
        );
      }
      for (const text of [
        "next build",
        "ANALYZE=true next build",
        "next typegen && tsc",
        "next info",
        // Not Next.js as a command: its build folder, other packages, an option's value.
        "rm -rf .next",
        "next-sitemap",
        "npx @next/codemod@16.4.6 upgrade .",
        "eslint . --ignore-pattern .next",
        "node scripts/eval.mjs --suite next",
        "prettier --check '.next/**'",
      ]) {
        expect(listedAs(text, none), text).toEqual([]);
      }
      // Each part is read on its own: a later script's name is not Next.js's.
      expect(listedAs("next build && npm run dev --workspace @builder/app --", runs)).toEqual([]);
    });

    it("say what tripped them, and the way out for a line that truly starts no server", () => {
      const [message] = listedAs("next lint", none);
      expect(message).toBe(
        `package.json “x”: next lint\n  It is labelled “starts no server” but runs Next.js as “next lint”, which may start a server; only next build, next typegen, next info, next telemetry start none. If it starts the server, label it “starts the server” and end it on --hostname 127.0.0.1. ${widen}`,
      );
      for (const text of ["next -H 1", "next start --hostname 1", "npm run dev$x"]) {
        for (const problem of listedAs(text, starts)) expect(problem, text).toContain(widen);
      }
    });

    it("refuse text the shell or npm fills in beside a word about the server", () => {
      expect(
        listedAs("npm run dev --workspace @builder/app -- $npm_package_config_h", runs).join("\n"),
      ).toMatch(/fills in when it runs \(\$\) beside a word about the server/u);
      for (const text of [
        "npm run start%SUFFIX%",
        "npm run {dev,start}",
        "npm run `echo dev`",
        "npm run dev?",
        "node ./*.mjs --host",
        "next build$x",
      ]) {
        expect(listedAs(text, none).join("\n"), text).toMatch(/must be written out in full/u);
      }
      expect(listedAs("prettier --check '**/*.md'", none)).toEqual([]);
    });
  });

  describe("finding every manifest", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "listen-walk-"));
    afterAll(() => rmSync(root, { recursive: true, force: true }));
    const write = (file: string, content: string) => {
      mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
      writeFileSync(path.join(root, file), content);
    };
    const manifest = (scripts: Record<string, string>) => JSON.stringify({ scripts });

    it("walks every folder but installed packages, version control, build output and the data folder", () => {
      write("package.json", manifest({}));
      write("packages/build/package.json", manifest({ start: "next start" }));
      // A folder named package.json is a folder npm's "packages/*" takes as a workspace.
      write("packages/package.json/package.json", manifest({ dev: "next dev" }));
      write("tools/Package.json", manifest({}));
      write("dist/x/package.json", manifest({}));
      write(".claude/skills/a/package.json", manifest({}));
      write("tooling/boundaries/fixtures/a/package.json", manifest({}));
      write("node_modules/next/package.json", manifest({}));
      write("apps/x/node_modules/y/package.json", manifest({}));
      write("apps/x/.next/package.json", manifest({}));
      write(".git/package.json", manifest({}));
      write(".data/package.json", manifest({}));
      write("apps/x/.data/package.json", manifest({}));
      // A manifest that links to a file is read.
      write("shared/linked.json", manifest({ dev: "next dev" }));
      mkdirSync(path.join(root, "linked"));
      symlinkSync(
        path.join(root, "shared", "linked.json"),
        path.join(root, "linked", "package.json"),
      );
      expect(findManifests(root)).toEqual({
        files: [
          ".claude/skills/a/package.json",
          "apps/x/.data/package.json",
          "dist/x/package.json",
          "linked/package.json",
          "package.json",
          "packages/build/package.json",
          "packages/package.json/package.json",
          "tooling/boundaries/fixtures/a/package.json",
          "tools/Package.json",
        ],
        problems: [],
      });
      const { commands } = readScripts(root, findManifests(root).files);
      expect(problemsWith(commands, [])).toEqual([
        `linked/package.json “dev” isn't listed: next dev\n  ${listAdvice}`,
        `packages/build/package.json “start” isn't listed: next start\n  ${listAdvice}`,
        `packages/package.json/package.json “dev” isn't listed: next dev\n  ${listAdvice}`,
      ]);
    });

    it("refuses a linked folder, naming it, and skips none of what is inside the ones it never enters", () => {
      const linkRoot = mkdtempSync(path.join(os.tmpdir(), "listen-link-"));
      try {
        mkdirSync(path.join(linkRoot, "elsewhere"));
        mkdirSync(path.join(linkRoot, "packages"));
        mkdirSync(path.join(linkRoot, "node_modules"));
        symlinkSync(path.join(linkRoot, "elsewhere"), path.join(linkRoot, "packages", "x"), "dir");
        // Inside the folders the walk never enters, links are npm's own business.
        symlinkSync(
          path.join(linkRoot, "elsewhere"),
          path.join(linkRoot, "node_modules", "y"),
          "dir",
        );
        expect(findManifests(linkRoot).problems).toEqual([
          "packages/x is a linked folder. npm follows a linked workspace folder, but this test can't vouch for what it points to, so the repository may hold none (outside node_modules, .git, .next and the root .data). Replace it with a real folder.",
        ]);
      } finally {
        rmSync(linkRoot, { recursive: true, force: true });
      }
    });

    it("names a folder it can't read, and passes over one that vanished while walking", () => {
      // Reading a file as a folder fails as an unreadable folder does (running as
      // root, a folder without permissions reads all the same).
      write("not-a-folder", "");
      expect(findManifests(root, "not-a-folder").problems).toEqual([
        "The folder not-a-folder can't be read, so the scripts in it can't be checked. Make it readable, or remove it.",
      ]);
      expect(findManifests(root, "gone")).toEqual({ files: [], problems: [] });
    });

    it("names a manifest that isn't valid JSON, and reads one that starts with a byte-order mark", () => {
      write("broken/package.json", "{ not json");
      expect(readScripts(root, ["broken/package.json"]).problems).toEqual([
        "broken/package.json can't be read as JSON, so its scripts can't be checked. Fix the file.",
      ]);
      write("marked/package.json", `\uFEFF${manifest({ dev: "next dev" })}`);
      expect(readScripts(root, ["marked/package.json"])).toEqual({
        commands: [{ file: "marked/package.json", name: "dev", text: "next dev" }],
        problems: [],
      });
    });

    it("lists the root's workspaces as written, and refuses workspaces anywhere else", () => {
      write("ws/package.json", JSON.stringify({ workspaces: ["apps/*", "packages/*"] }));
      write("ws/apps/a/package.json", JSON.stringify({ workspaces: ["x"], scripts: {} }));
      const read = readScripts(path.join(root, "ws"), ["package.json", "apps/a/package.json"]);
      expect(read.commands).toEqual([
        { file: "package.json", name: workspacesName, text: '["apps/*","packages/*"]' },
      ]);
      expect(read.problems).toEqual([
        "apps/a/package.json has a \"workspaces\" field. Only the root's package.json may name workspaces, so that the list in this test sees every folder npm runs scripts in. Take it out, or name the folder in the root's workspaces.",
      ]);
      const real = listed.map(([file, name, text]) => ({ file, name, text }));
      const widened = real.map((command) =>
        command.name === workspacesName
          ? { ...command, text: '["apps/*","packages/*",".next/*"]' }
          : command,
      );
      expect(problemsWith(widened, listed)).toEqual([
        `package.json “${workspacesName}” has changed: it is now ["apps/*","packages/*",".next/*"]\n  ${listAdvice}`,
      ]);
    });
  });
});
