// Every Tailwind class the interface parts and the gallery name for colour,
// radius, shadow, easing and the like resolves to a rule in the builder's own
// theme. The theme clears Tailwind's defaults (theme.css), so a default class
// such as `ease-out` or `bg-red-500` silently produces nothing; this test
// catches it.
//
// It reads only the places class names live, found with the TypeScript
// parser: the value of a `className` attribute or property, the arguments of
// `cx` (the helper in classes.ts that joins class names), and the constants
// and lookup tables those name (`variantClasses`, `focusRing`). Other strings
// (a caption that says "to-do", a style value such as "border-box") are not
// class names and are not read.
//
// It loads the theme through Tailwind's design-system loader
// (`__unstable__loadDesignSystem`, the API Tailwind's editor tooling uses), so
// it may need adjusting when Tailwind is upgraded. The loader below reads
// `@import`ed stylesheets only; anything else in globals.css (a `@plugin` or
// `@config` line, a package stylesheet) fails with a message saying what to
// extend here.

import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { __unstable__loadDesignSystem } from "tailwindcss";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";

const appRoot = path.resolve(import.meta.dirname, "..", "..");
const scannedDirectories = ["src/ui", "src/app/dev/ui"];
const globalsFile = path.join(appRoot, "src/app/globals.css");
const require = createRequire(import.meta.url);
const testName = "src/ui/tailwind-classes.test.ts";

type DesignSystem = Awaited<ReturnType<typeof __unstable__loadDesignSystem>>;

/** Loads the builder's theme the way Tailwind builds it, from the text of globals.css. */
async function loadTheme(css: string): Promise<DesignSystem> {
  return __unstable__loadDesignSystem(css, {
    base: path.dirname(globalsFile),
    loadStylesheet: (id, base) => {
      const isRelative = id.startsWith("./") || id.startsWith("../");
      if (id !== "tailwindcss" && !isRelative) {
        return Promise.reject(
          new Error(
            `${testName} cannot load the stylesheet "${id}" imported in globals.css: it reads only "tailwindcss" and relative files. Extend loadStylesheet in that test to resolve it.`,
          ),
        );
      }
      const file =
        id === "tailwindcss" ? require.resolve("tailwindcss/index.css") : path.resolve(base, id);
      return Promise.resolve({
        path: file,
        base: path.dirname(file),
        content: readFileSync(file, "utf8"),
      });
    },
    loadModule: (id, _base, resourceHint) =>
      Promise.reject(
        new Error(
          `${testName} cannot load the ${resourceHint} "${id}" named in globals.css (an @${resourceHint} line). Extend loadModule in that test to import it, so the classes it adds are checked too.`,
        ),
      ),
  });
}

let designSystem: DesignSystem;

beforeAll(async () => {
  designSystem = await loadTheme(readFileSync(globalsFile, "utf8"));
});

/** Utilities whose values come from the theme: the ones a cleared namespace can break. */
const themed =
  /^-?(?:bg|text|border(?:-[trblxyse])?|divide|outline|ring|inset-ring|rounded(?:-[a-z]{1,2})?|shadow|inset-shadow|drop-shadow|ease|fill|stroke|caret|accent|decoration|placeholder|font|animate|from|via|to)(?:-|$)/u;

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

/** The text of every string literal under a node, and the fixed parts of template literals. */
function stringsUnder(node: ts.Node): string[] {
  const found: string[] = [];
  const visit = (current: ts.Node): void => {
    if (ts.isStringLiteral(current) || ts.isNoSubstitutionTemplateLiteral(current)) {
      found.push(current.text);
      return;
    }
    if (ts.isTemplateExpression(current)) {
      found.push(current.head.text);
      for (const span of current.templateSpans) {
        visit(span.expression);
        found.push(span.literal.text);
      }
      return;
    }
    ts.forEachChild(current, visit);
  };
  visit(node);
  return found;
}

/** The identifiers named under a node (`focusRing`, `variantClasses` in `variantClasses[variant]`). */
function identifiersUnder(node: ts.Node): string[] {
  const found: string[] = [];
  const visit = (current: ts.Node): void => {
    if (ts.isIdentifier(current)) found.push(current.text);
    ts.forEachChild(current, visit);
  };
  visit(node);
  return found;
}

/** The expressions that hold class names in one parsed file: `className` values and `cx(...)` arguments. */
function classContexts(source: ts.SourceFile): ts.Node[] {
  const contexts: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxAttribute(node) && node.name.getText(source) === "className" && node.initializer) {
      contexts.push(node.initializer);
    } else if (
      ts.isPropertyAssignment(node) &&
      node.name.getText(source).replace(/["']/gu, "") === "className"
    ) {
      contexts.push(node.initializer);
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "cx"
    ) {
      contexts.push(...node.arguments);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return contexts;
}

/** Every variable declaration in the files, by name. */
function declarations(sources: readonly ts.SourceFile[]): Map<string, ts.Expression[]> {
  const byName = new Map<string, ts.Expression[]>();
  for (const source of sources) {
    const visit = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
        byName.set(node.name.text, [...(byName.get(node.name.text) ?? []), node.initializer]);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return byName;
}

/**
 * The themed class names in a set of source files: words in the class
 * contexts, and in the constants and tables those contexts name (followed
 * from one constant to the next, across the files).
 */
function classesIn(files: ReadonlyArray<{ name: string; text: string }>): string[] {
  const sources = files.map((file) =>
    ts.createSourceFile(file.name, file.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX),
  );
  const declared = declarations(sources);
  const pending = sources.flatMap(classContexts);
  const seenNames = new Set<string>();
  const strings: string[] = [];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!node) break;
    strings.push(...stringsUnder(node));
    for (const name of identifiersUnder(node)) {
      if (seenNames.has(name)) continue;
      seenNames.add(name);
      pending.push(...(declared.get(name) ?? []));
    }
  }
  return [
    ...new Set(
      strings
        .flatMap((text) => text.split(/\s+/u))
        .filter((word) => /^[a-z-:[\]()0-9_.*/%,=]+$/u.test(word) && word.includes("-"))
        .filter((word) => themed.test(utilityOf(word))),
    ),
  ].sort();
}

/** The class names among `candidates` that the theme turns into no CSS at all. */
function unresolved(candidates: readonly string[]): string[] {
  const css = designSystem.candidatesToCss([...candidates]);
  return candidates.filter((_candidate, index) => css[index] === null);
}

function sourceFiles(directory: string): string[] {
  return readdirSync(path.join(appRoot, directory), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/u.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !/\.test\.tsx?$/u.test(file));
}

describe("Tailwind classes against the builder's theme", () => {
  const files = scannedDirectories
    .flatMap(sourceFiles)
    .map((file) => ({ name: file, text: readFileSync(file, "utf8") }));
  const candidates = classesIn(files);

  it("finds the classes to check, in components, constants and lookup tables", () => {
    expect(candidates).toEqual(
      expect.arrayContaining([
        "bg-surface",
        "rounded-md",
        "ease-travel",
        "shadow-thumb",
        // From the constants in classes.ts, named by components in other files
        "focus-visible:outline-focus",
        "data-highlighted:bg-accent",
        // From a lookup table (Button's variantClasses)
        "bg-danger",
        // From M0-T07's parts
        "bg-scrim",
        "shadow-window",
      ]),
    );
    expect(candidates.length).toBeGreaterThan(80);
  });

  it("resolves every themed class in src/ui and the gallery", () => {
    expect(unresolved(candidates)).toEqual([]);
  });

  it("does not resolve a class the cleared theme removed (a check on the check)", () => {
    expect(
      designSystem.candidatesToCss(["ease-out", "bg-red-500", "rounded-xl", "shadow-lg"]),
    ).toEqual([null, null, null, null]);
    expect(designSystem.candidatesToCss(["ease-arrive"])[0]).toContain("var(--ui-ease-arrive)");
  });

  it("reads hyphenated words in ordinary text as words, not class names", () => {
    const gallery = files.find((file) =>
      file.name.endsWith(path.join("dev", "ui", "ui-gallery.tsx")),
    );
    expect(gallery?.text, "the gallery has a caption with the word to-do").toMatch(
      /caption="[^"]*\bto-do\b/u,
    );
    expect(
      classesIn([
        {
          name: "planted.tsx",
          text: [
            'const caption = "Holds a short to-do list";',
            'export const Example = () => <GalleryExample caption="A to-do list, ticked off">',
            '  <div style={{ boxSizing: "border-box" }} title="text-only and border-box words" />',
            "</GalleryExample>;",
          ].join("\n"),
        },
      ]),
    ).toEqual([]);
  });

  it.each([
    ["a className attribute", '<p className="text-fg to-do">x</p>', "to-do"],
    ["a cx argument", 'const a = cx("bg-surface", open && "bg-not-a-token");', "bg-not-a-token"],
    ["a className property", 'const props = { className: "rounded-huge" };', "rounded-huge"],
    [
      "a lookup table named in a className",
      'const tones = { quiet: "text-quiet-gray" };\nconst X = () => <b className={tones.quiet} />;',
      "text-quiet-gray",
    ],
    [
      "a constant named by a constant named in cx",
      'const inner = "shadow-huge";\nconst outer = cx(inner, "p-2");\nconst X = () => <b className={outer} />;',
      "shadow-huge",
    ],
    [
      "a template literal",
      'const X = () => <b className={`p-2 ${big ? "ease-bouncy" : ""}`} />;',
      "ease-bouncy",
    ],
  ])("still catches a class that resolves to nothing, in %s", (_where, text, bad) => {
    const found = classesIn([{ name: "planted.tsx", text }]);
    expect(found).toContain(bad);
    expect(unresolved(found)).toEqual([bad]);
  });

  it("names this test and what to extend when globals.css loads something it cannot read", async () => {
    const globals = readFileSync(globalsFile, "utf8");
    await expect(loadTheme(`${globals}\n@plugin "@tailwindcss/typography";\n`)).rejects.toThrow(
      /tailwind-classes\.test\.ts cannot load the plugin "@tailwindcss\/typography".*Extend loadModule/u,
    );
    await expect(loadTheme(`@import "some-package/styles.css";\n${globals}`)).rejects.toThrow(
      /tailwind-classes\.test\.ts cannot load the stylesheet "some-package\/styles\.css".*Extend loadStylesheet/u,
    );
  });
});
