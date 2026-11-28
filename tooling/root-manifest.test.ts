// Checks on the root package.json:
//   - the code files at the repository root import only packages the root
//     declares, so they do not resolve only because npm hoisted a workspace's
//     dependency;
//   - a root script that hands over to a workspace passes extra arguments
//     through: `npm run e2e -- --trace off` reaches Playwright as "--trace off".

import { spawn } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { codeFile, repoRoot } from "./boundaries/source-files";

interface Manifest {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const readManifest = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Manifest;
const rootManifest = readManifest(path.join(repoRoot, "package.json"));

/** The package a bare module specifier names: "@scope/name" or "name". */
const packageOf = (specifier: string) =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

const isBuiltin = (specifier: string) =>
  specifier.startsWith("node:") || builtinModules.includes(packageOf(specifier));

describe("the root code files", () => {
  const rootFiles = readdirSync(repoRoot, { withFileTypes: true })
    .filter((entry) => entry.isFile() && codeFile.test(entry.name))
    .map((entry) => entry.name)
    .sort();

  it("include the shared test setup", () => {
    expect(rootFiles).toContain("vitest.dom-setup.ts");
  });

  it.each(rootFiles)("%s imports only packages the root package.json declares", (file) => {
    const declared = new Set([
      ...Object.keys(rootManifest.dependencies ?? {}),
      ...Object.keys(rootManifest.devDependencies ?? {}),
    ]);
    const { importedFiles } = ts.preProcessFile(
      readFileSync(path.join(repoRoot, file), "utf8"),
      true,
      true,
    );
    const undeclared = importedFiles
      .map((imported) => imported.fileName)
      .filter((specifier) => !specifier.startsWith(".") && !isBuiltin(specifier))
      .map(packageOf)
      .filter((name) => !declared.has(name));

    expect(undeclared, `Declare these in the root package.json, or stop importing them`).toEqual(
      [],
    );
  });
});

describe("root scripts that hand over to a workspace", () => {
  const handOver = /^npm run (\S+) (?:--workspace|-w)[ =](\S+)/u;
  const scripts = Object.entries(rootManifest.scripts ?? {}).filter(([, command]) =>
    handOver.test(command),
  );

  /** The script `name` of the workspace whose package name is `workspace`. */
  function workspaceScript(workspace: string, name: string): string {
    for (const parent of ["apps", "packages"]) {
      for (const child of readdirSync(path.join(repoRoot, parent))) {
        const manifestPath = path.join(repoRoot, parent, child, "package.json");
        let manifest: Manifest;
        try {
          manifest = readManifest(manifestPath);
        } catch {
          continue;
        }
        const script = manifest.name === workspace ? manifest.scripts?.[name] : undefined;
        if (script !== undefined) return script;
      }
    }
    throw new Error(`No workspace named ${workspace} has a "${name}" script.`);
  }

  it("include dev, build and e2e", () => {
    expect(scripts.map(([name]) => name)).toEqual(expect.arrayContaining(["dev", "build", "e2e"]));
  });

  /**
   * Runs npm with the stand-in shell and returns what it printed. npm runs in a
   * process group of its own, and the whole group is killed if it has not
   * finished in time, so nothing it started is left running.
   */
  function runNpm(args: string[], shell: string, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn("npm", args, {
        cwd: repoRoot,
        // The nested npm reads the stand-in shell from the environment too, so it
        // never falls back to the real shell (and the real command, a server for dev).
        env: { ...process.env, npm_config_script_shell: shell },
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => (stdout += String(chunk)));
      child.stderr.on("data", (chunk: Buffer) => (stderr += String(chunk)));
      const timer = setTimeout(() => {
        if (child.pid !== undefined) {
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            // The group has already exited.
          }
        }
        reject(
          new Error(
            `"npm ${args.join(" ")}" did not finish in ${timeoutMs / 1000} seconds: npm probably ran the real command instead of the stand-in shell. It was stopped.`,
          ),
        );
      }, timeoutMs);
      child.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(stdout);
        else reject(new Error(`"npm ${args.join(" ")}" exited with ${String(code)}: ${stderr}`));
      });
    });
  }

  // npm runs each script through the shell named by --script-shell, and passes
  // that setting on to the npm it starts. The stand-in shell runs the nested
  // `npm run` and prints the workspace command instead of running it. It is
  // written under node_modules/.cache: ignored by git and the linters, and
  // allowed to hold executables wherever npm scripts run (npm runs
  // node_modules/.bin from there), unlike a system temp folder mounted noexec.
  it.each(scripts)(
    "%s passes extra arguments to the workspace's command",
    async (name, command) => {
      const [, script, workspace] = handOver.exec(command) ?? [];
      // npm quotes the argument with a space for the shell, so it arrives whole.
      const expected = `${workspaceScript(workspace ?? "", script ?? "")} --probe-flag 'probe value'`;
      const cache = path.join(repoRoot, "node_modules", ".cache");
      mkdirSync(cache, { recursive: true });
      const dir = mkdtempSync(path.join(cache, "root-scripts-"));
      try {
        const shell = path.join(dir, "shell.sh");
        writeFileSync(
          shell,
          [
            "#!/bin/sh",
            'case "$2" in',
            '  npm\\ *) exec /bin/sh -c "$2" ;;',
            "  *) printf 'COMMAND: %s\\n' \"$2\" ;;",
            "esac",
            "",
          ].join("\n"),
        );
        chmodSync(shell, 0o755);
        const output = await runNpm(
          ["run", name, "--silent", `--script-shell=${shell}`, "--", "--probe-flag", "probe value"],
          shell,
          30_000,
        );
        // Only the workspace command matters; pre and post scripts may print lines too.
        expect(output.trim().split("\n")).toContain(`COMMAND: ${expected}`);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    60_000,
  );
});
