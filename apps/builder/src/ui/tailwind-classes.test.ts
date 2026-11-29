// Every Tailwind class the interface parts and the gallery name for colour,
// radius, shadow, easing and the like resolves to a rule in the builder's own
// theme. The theme clears Tailwind's defaults (theme.css), so a default class
// such as `ease-out` or `bg-red-500` silently produces nothing; this test
// catches it.
//
// It loads the theme through Tailwind's design-system loader
// (`__unstable__loadDesignSystem`, the API Tailwind's editor tooling uses), so
// it may need adjusting when Tailwind is upgraded.

import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { __unstable__loadDesignSystem } from "tailwindcss";
import { beforeAll, describe, expect, it } from "vitest";

const appRoot = path.resolve(import.meta.dirname, "..", "..");
const scannedDirectories = ["src/ui", "src/app/dev/ui"];
const require = createRequire(import.meta.url);

type DesignSystem = Awaited<ReturnType<typeof __unstable__loadDesignSystem>>;
let designSystem: DesignSystem;

beforeAll(async () => {
  const globals = path.join(appRoot, "src/app/globals.css");
  designSystem = await __unstable__loadDesignSystem(readFileSync(globals, "utf8"), {
    base: path.dirname(globals),
    loadStylesheet: async (id, base) => {
      const file =
        id === "tailwindcss" ? require.resolve("tailwindcss/index.css") : path.resolve(base, id);
      return Promise.resolve({
        path: file,
        base: path.dirname(file),
        content: readFileSync(file, "utf8"),
      });
    },
  });
});

/** Utilities whose values come from the theme: the ones a cleared namespace can break. */
const themed =
  /^-?(?:bg|text|border(?:-[trblxyse])?|outline|ring|inset-ring|rounded(?:-[a-z]{1,2})?|shadow|inset-shadow|drop-shadow|ease|fill|stroke|caret|accent|decoration|placeholder|font|animate|from|via|to)(?:-|$)/u;

/** The utility a class ends in, after its variants (`motion-safe:data-checked:bg-raised` → `bg-raised`). */
function utilityOf(candidate: string): string {
  let depth = 0;
  let start = 0;
  for (let index = 0; index < candidate.length; index += 1) {
    const character = candidate[index];
    if (character === "[" || character === "(") depth += 1;
    else if (character === "]" || character === ")") depth -= 1;
    else if (character === ":" && depth === 0) start = index + 1;
  }
  return candidate.slice(start);
}

/** The class names in the string literals of one source file. */
function classesIn(source: string): string[] {
  const literals = source.match(/"[^"\n]*"|`[^`]*`/gu) ?? [];
  return literals
    .flatMap((literal) => literal.slice(1, -1).split(/\s+/u))
    .filter((word) => /^[a-z-:[\]()0-9_.*/%,=]+$/u.test(word) && word.includes("-"))
    .filter((word) => themed.test(utilityOf(word)));
}

function sourceFiles(directory: string): string[] {
  return readdirSync(path.join(appRoot, directory), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/u.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !/\.test\.tsx?$/u.test(file));
}

describe("Tailwind classes against the builder's theme", () => {
  const candidates = [
    ...new Set(
      scannedDirectories
        .flatMap(sourceFiles)
        .flatMap((file) => classesIn(readFileSync(file, "utf8"))),
    ),
  ].sort();

  it("finds the classes to check", () => {
    expect(candidates).toEqual(
      expect.arrayContaining(["bg-surface", "rounded-md", "ease-travel", "shadow-thumb"]),
    );
    expect(candidates.length).toBeGreaterThan(60);
  });

  it("resolves every themed class in src/ui and the gallery", () => {
    const css = designSystem.candidatesToCss(candidates);
    const unresolved = candidates.filter((_candidate, index) => css[index] === null);
    expect(unresolved).toEqual([]);
  });

  it("does not resolve a class the cleared theme removed (a check on the check)", () => {
    expect(
      designSystem.candidatesToCss(["ease-out", "bg-red-500", "rounded-xl", "shadow-lg"]),
    ).toEqual([null, null, null, null]);
    expect(designSystem.candidatesToCss(["ease-arrive"])[0]).toContain("var(--ui-ease-arrive)");
  });
});
