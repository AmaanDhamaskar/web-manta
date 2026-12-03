import { builtinModules } from "node:module";

import js from "@eslint/js";
import nextVitals from "eslint-config-next/core-web-vitals";
import reactPlugin from "eslint-plugin-react";
import jsxA11yPlugin from "eslint-plugin-jsx-a11y";
import reactHooksPlugin from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

import { boundariesPlugin, publicPackageEntries } from "./tooling/boundaries/plugin.mjs";

const codeExtensions = "{js,jsx,mjs,cjs,ts,tsx,mts,cts}";
/** @param {string} dir */
const codeIn = (dir) => `${dir}/**/*.${codeExtensions}`;

// ---------------------------------------------------------------------------
// Package boundaries: docs/architecture.md, "Dependency rules".
//
// This table mirrors the document. Change them together.
//
// Each row is complete: it says everything its files may and may not import.
// Where rows overlap, the later row wins for the files it matches (flat config
// replaces a rule's options rather than merging them), so a narrower row comes
// after the broader one it refines. The first row catches every file no later
// row claims, and treats it strictly.
//
//   files          directories (every code file below them) or single files.
//   mayImport      the workspace entry points the files may import by name.
//                  Any other "@builder/..." import fails, as does reaching into
//                  another workspace by path or past its `exports`.
//   testsMayImport optional: entry points only the row's test files and shared
//                  test helpers (below) may import: the entries made for tests.
//   mustNotImport  module groups (below) the files must not import at all.
//                  Banning React also bans JSX, which imports React's runtime.
//   allowOnly      optional allow list: every other bare module import fails
//                  (workspace imports are governed by mayImport instead).
//   forbidRelative optional: own files (by resolved path) the files must not import.
//   rule           the sentence of the architecture the row enforces; it is
//                  printed in every lint message the row produces.
//
// Test files (*.test.ts, *.test.tsx) and shared test helpers (any file under a
// workspace's src/testing/) may also import vitest and anything in their own
// package's dependencies or devDependencies; a package in neither list stays
// refused where it was. That relaxes mustNotImport and allowOnly only,
// never the workspace rules or the provider rule, and never a module group
// whose `testAllowance` narrows it (see `modules` below). The same files, and
// no others, may import a row's `testsMayImport`.
//
// Provider SDKs and the AI SDK are handled separately, below the table: they
// are forbidden everywhere except packages/harness/src/providers/**.
// ---------------------------------------------------------------------------

/**
 * A regular expression (as a string) matching modules and their subpaths.
 *
 * @param {string[]} names
 */
const moduleAndSubpaths = (names) =>
  `^(?:${names.map((name) => name.replace(/[.*+?^${}()|[\]\\/]/gu, "\\$&")).join("|")})(?:/|$)`;

/**
 * Packages that are plainly React libraries, by name: "react" as a whole word
 * at the start of the name, after its scope or after a hyphen or slash, and
 * followed by the end, a hyphen or a slash. It matches react, react-dom,
 * react/jsx-runtime, lucide-react, motion/react, @testing-library/react,
 * @tanstack/react-query, @radix-ui/react-dialog, @react-aria/button and
 * @types/react. It does not match names where "react" is part of another word
 * (preact, reactive-streams, @reactivex/rxjs, reactor), nor React libraries
 * whose name does not say so (framer-motion, styled-components); review covers those.
 */
const reactLibrary = String.raw`(?:^|[/@-])react(?:$|[/-])`;

// Each group may narrow the test allowance (above) with `testAllowance`:
//   "test files"  only *.test.* files are relaxed, not shared test helpers, so a
//                 helper that a React-free test imports stays React-free;
//   "none"        no test file is relaxed.
// Without it, test files and shared test helpers are both relaxed.
const modules = {
  react: {
    label: "React or a React library",
    pattern: reactLibrary,
    jsx: true,
    testAllowance: /** @type {const} */ ("test files"),
  },
  next: { label: "Next.js", pattern: `^(?:next|@next/[^/]+)(?:/|$)` },
  nodeBuiltins: {
    label: "a Node.js built-in module",
    pattern: `^node:|${moduleAndSubpaths(builtinModules.filter((name) => !name.startsWith("_")))}`,
  },
  playwright: {
    label: "Playwright",
    pattern: moduleAndSubpaths(["@playwright/test", "playwright", "playwright-core"]),
    testAllowance: /** @type {const} */ ("none"),
  },
  aiSdk: {
    label: "a provider SDK or the AI SDK",
    pattern: `^(?:ai|openai|@ai-sdk/[^/]+|@anthropic-ai/[^/]+|@openai/[^/]+)(?:/|$)`,
  },
};

/**
 * @typedef {object} BoundaryRow
 * @property {string} scope
 * @property {string[]} files
 * @property {string[]} mayImport
 * @property {string[]} [testsMayImport]
 * @property {Array<{ label: string, pattern: string, jsx?: boolean, testAllowance?: "test files" | "none" }>} mustNotImport
 * @property {{ label: string, pattern: string }} [allowOnly]
 * @property {{ label: string, pattern: string, module: string }} [forbidRelative]
 * @property {string} rule
 */

/**
 * Entry points made for tests, the browser tests and the block gallery, which
 * product code must not import (docs/architecture.md, Dependency rules). The
 * harness, checks, exporter and builder app rows may import them only in test
 * files and shared test helpers (`testsMayImport`). The rows for the block
 * gallery's pages, browser test files, the Playwright config and shared browser
 * test fixture, and repository scripts and tooling may import them in any file
 * (`mayImport: publicPackageEntries`).
 */
const testEntries = ["@builder/blocks/samples"];
const productEntries = publicPackageEntries.filter((entry) => !testEntries.includes(entry));

/** @type {BoundaryRow[]} */
const boundaryTable = [
  {
    scope: "a file in no location the boundary table knows",
    files: ["**"],
    mayImport: [],
    mustNotImport: [modules.react, modules.next],
    rule: "Every location needs a row in the boundary table in eslint.config.mjs, mirroring docs/architecture.md (Dependency rules), before it may import packages, React or Next.js.",
  },
  {
    scope: "site-model",
    files: ["packages/site-model"],
    mayImport: [],
    mustNotImport: [modules.react, modules.next, modules.nodeBuiltins],
    allowOnly: { label: "zod and its own files", pattern: moduleAndSubpaths(["zod"]) },
    rule: "site-model is pure TypeScript that imports only zod: no React, no Next.js, no Node.js built-ins and no other package here (docs/architecture.md, Dependency rules).",
  },
  {
    scope: "a React-free file in blocks",
    files: ["packages/blocks"],
    mayImport: ["@builder/site-model", "@builder/site-model/fixtures"],
    mustNotImport: [modules.react, modules.next, modules.nodeBuiltins],
    allowOnly: {
      label:
        "@builder/site-model, zod and its own React-free files; a test file also vitest, its package's dependencies and devDependencies and its own React files, a shared test helper the same but React and React files",
      pattern: moduleAndSubpaths(["zod"]),
    },
    forbidRelative: {
      label: "a blocks file that may use React (a .tsx file or components.ts)",
      // Exactly the files of the React-allowed "blocks" row below.
      pattern: String.raw`^packages/blocks/(?:.+\.[jt]sx|src/components\.ts)$`,
      module: "react",
    },
    rule: "In packages/blocks/src, React and JSX belong only in .tsx files and components.ts; every other .ts file but a test is React-free and imports only site-model and zod, so the block definitions load without React. A test file (*.test.ts) may also import vitest, the package's dependencies and devDependencies, React among them, and the package's own React files; a shared test helper (src/testing/) the same but React and those files (docs/architecture.md, Dependency rules).",
  },
  {
    scope: "blocks",
    files: ["packages/blocks/**/*.{tsx,jsx}", "packages/blocks/src/components.ts"],
    mayImport: ["@builder/site-model", "@builder/site-model/fixtures"],
    mustNotImport: [modules.next, modules.nodeBuiltins],
    rule: "blocks imports only site-model and React, so the same components render in the preview, in a static render and in exports: no Next.js, no Node.js built-ins, no harness, checks, exporter or app (docs/architecture.md, Dependency rules).",
  },
  {
    scope: "harness",
    files: ["packages/harness"],
    mayImport: [
      "@builder/site-model",
      "@builder/site-model/fixtures",
      "@builder/blocks/definitions",
    ],
    testsMayImport: testEntries,
    mustNotImport: [modules.react, modules.next],
    rule: "harness imports only site-model and the block definitions (the block samples in its tests only): no React, no Next.js, no block components, checks, exporter or app (docs/architecture.md, Dependency rules).",
  },
  {
    scope: "checks",
    files: ["packages/checks"],
    mayImport: [
      "@builder/site-model",
      "@builder/site-model/fixtures",
      "@builder/blocks/definitions",
      "@builder/blocks/components",
    ],
    testsMayImport: testEntries,
    mustNotImport: [modules.next],
    rule: "checks imports only site-model and blocks (the block samples in its tests only): no harness, no Next.js, no app (docs/architecture.md, Dependency rules).",
  },
  {
    scope: "exporter",
    files: ["packages/exporter"],
    mayImport: [
      "@builder/site-model",
      "@builder/site-model/fixtures",
      "@builder/blocks/definitions",
      "@builder/blocks/components",
      "@builder/checks",
    ],
    testsMayImport: testEntries,
    mustNotImport: [modules.next],
    rule: "exporter imports only site-model, blocks and checks (the block samples in its tests only): no harness, no Next.js, no app (docs/architecture.md, Dependency rules).",
  },
  {
    scope: "the builder app",
    files: ["apps/builder"],
    mayImport: productEntries,
    testsMayImport: testEntries,
    mustNotImport: [modules.playwright],
    rule: "The app may import every package, through its public entry points; the block samples only in its tests, the block gallery's pages (src/app/dev/blocks/) and the browser tests (e2e/, playwright.config.ts) (docs/architecture.md, Dependency rules). Playwright belongs to the browser tests: only playwright.config.ts and e2e/test.ts import it (docs/architecture.md, Testing strategy).",
  },
  {
    scope: "the block gallery's pages",
    files: ["apps/builder/src/app/dev/blocks"],
    mayImport: publicPackageEntries,
    mustNotImport: [modules.playwright],
    rule: "The block gallery's pages (/dev/blocks) are for developers and may import every package, the block samples included, through its public entry points (docs/architecture.md, Dependency rules). Playwright belongs to the browser tests: only playwright.config.ts and e2e/test.ts import it (docs/architecture.md, Testing strategy).",
  },
  {
    scope: "a browser test file",
    files: ["apps/builder/e2e"],
    mayImport: publicPackageEntries,
    mustNotImport: [modules.playwright],
    rule: 'Browser tests import test, expect and Playwright\'s types from "./test", whose fixture fails a test on any console error or page error; the app is tested on the mock provider with Playwright (docs/architecture.md, Testing strategy).',
  },
  {
    scope: "the Playwright config and the shared browser test fixture",
    files: ["apps/builder/e2e/test.ts", "apps/builder/playwright.config.ts"],
    mayImport: publicPackageEntries,
    mustNotImport: [],
    rule: "playwright.config.ts configures Playwright, and e2e/test.ts wraps Playwright's test with the console and page error check; they are the only files that import Playwright (docs/architecture.md, Testing strategy).",
  },
  {
    scope: "repository scripts and tooling",
    files: ["scripts", "tooling", "*"],
    mayImport: publicPackageEntries,
    mustNotImport: [],
    rule: "Scripts and tooling use packages through their public entry points (docs/architecture.md, Dependency rules).",
  },
];

/**
 * The flat-config `files` patterns for one entry of a row's `files`.
 *
 * @param {string} entry
 */
const filesOf = (entry) => {
  if (entry === "**") return [`**/*.${codeExtensions}`];
  if (entry === "*") return [`*.${codeExtensions}`];
  if (/[*{]|\.[a-z]+$/u.test(entry)) return [entry];
  return [codeIn(entry)];
};

/** @type {import("eslint").Linter.Config[]} */
const boundaryConfigs = boundaryTable.map((row) => ({
  name: `boundaries/${row.scope}`,
  files: row.files.flatMap(filesOf),
  rules: {
    "boundaries/workspace-imports": [
      "error",
      {
        scope: row.scope,
        rule: row.rule,
        mayImport: row.mayImport,
        ...(row.testsMayImport ? { testsMayImport: row.testsMayImport } : {}),
      },
    ],
    "boundaries/restricted-modules": [
      "error",
      {
        scope: row.scope,
        rule: row.rule,
        forbid: row.mustNotImport,
        ...(row.allowOnly ? { allowOnly: row.allowOnly } : {}),
        ...(row.forbidRelative ? { forbidRelative: row.forbidRelative } : {}),
      },
    ],
  },
}));

/** @type {import("eslint").Linter.Config[]} */
const providerSdkConfigs = [
  {
    name: "boundaries/provider-sdk",
    files: [`**/*.${codeExtensions}`],
    rules: {
      "boundaries/provider-sdk": [
        "error",
        {
          scope: "any file outside packages/harness/src/providers",
          rule: "Only packages/harness/src/providers/** imports a provider SDK or the AI SDK; everything else reaches a model through @builder/harness (docs/architecture.md, Dependency rules).",
          forbid: [modules.aiSdk],
        },
      ],
    },
  },
  {
    name: "boundaries/provider-sdk: harness providers",
    files: [codeIn("packages/harness/src/providers")],
    rules: { "boundaries/provider-sdk": "off" },
  },
];

// ---------------------------------------------------------------------------
// Files that may have a default export: those Next.js or a tool's config loader
// requires to. Everything else uses named exports (CLAUDE.md, Conventions).
// ---------------------------------------------------------------------------
const nextDefaultExportFiles = [
  "page",
  "layout",
  "template",
  "default",
  "loading",
  "error",
  "global-error",
  "not-found",
  "forbidden",
  "unauthorized",
  "icon",
  "apple-icon",
  "opengraph-image",
  "twitter-image",
  "sitemap",
  "robots",
  "manifest",
];
const defaultExportAllowed = [
  `apps/builder/src/app/**/{${nextDefaultExportFiles.join(",")}}.{ts,tsx,js,jsx}`,
  "apps/builder/src/proxy.ts",
  // Declarations for third-party modules describe their real (default) exports.
  "tooling/types/**/*.d.ts",
  // Tool config files, where the tool reads a default export: at the repository
  // root and directly in the app.
  `*.config.${codeExtensions}`,
  `apps/builder/*.config.${codeExtensions}`,
];

/**
 * A config a plugin's types mark as optional, which must be there.
 *
 * @template T
 * @param {T | undefined} value
 * @param {string} name
 * @returns {T}
 */
const present = (value, name) => {
  if (value === undefined) throw new Error(`The ${name} config is missing from its plugin.`);
  return value;
};

/**
 * The same configs, applied only to `files`.
 *
 * @template {object} Config
 * @param {string[]} files
 * @param {Config[]} configs
 */
const scopeTo = (files, configs) => configs.map((config) => ({ ...config, files }));

export default defineConfig([
  globalIgnores([
    // Generated output, anchored where the tools write it, so a source folder
    // that happens to be called "build", "out" or "dist" is still linted.
    "**/node_modules/",
    "apps/*/.next/",
    "apps/*/out/",
    "apps/*/dist/",
    "packages/*/dist/",
    "coverage/",
    "apps/*/playwright-report/",
    "apps/*/test-results/",
    "apps/*/next-env.d.ts",
    ".data/",
    ".eval-results/",
    ".claude/",
    // Lint fixtures for the boundary test: each is meant to fail. The test lints them itself.
    "tooling/boundaries/fixtures/",
  ]),

  {
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },

  // Next.js, React, React Hooks and accessibility rules, for the app only.
  ...scopeTo([codeIn("apps/builder")], nextVitals),
  {
    files: [codeIn("apps/builder")],
    settings: { next: { rootDir: "apps/builder/" } },
  },

  // React, React Hooks and accessibility rules for the blocks: their markup is the
  // markup of every site people build.
  ...scopeTo(
    [`packages/blocks/**/*.{jsx,tsx,ts}`],
    [
      present(reactPlugin.configs.flat.recommended, "react recommended"),
      present(reactPlugin.configs.flat["jsx-runtime"], "react jsx-runtime"),
      reactHooksPlugin.configs.flat.recommended,
      jsxA11yPlugin.flatConfigs.recommended,
    ],
  ),
  {
    files: ["packages/blocks/**"],
    settings: { react: { version: "detect" } },
  },

  // JavaScript and TypeScript rules everywhere, with type information.
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          // Root files that no tsconfig includes, typechecked against the base settings.
          allowDefaultProject: ["vitest.config.mts", "vitest.dom-setup.ts"],
          defaultProject: "tsconfig.base.json",
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": [
        "error",
        {
          "ts-ignore": "allow-with-description",
          "ts-expect-error": "allow-with-description",
          "ts-nocheck": true,
          minimumDescriptionLength: 10,
        },
      ],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" },
      ],
      "no-restricted-exports": [
        "error",
        {
          restrictDefaultExports: {
            direct: true,
            named: true,
            defaultFrom: true,
            namedFrom: true,
            namespaceFrom: true,
          },
        },
      ],
    },
  },
  // TypeScript scripts belong to tooling/tsconfig.json. The project service looks
  // for a tsconfig.json in the file's folder and the folders above it, which
  // would miss that one, so these files name their project directly.
  {
    files: ["scripts/**/*.{ts,mts}"],
    languageOptions: {
      parserOptions: { projectService: false, project: "./tooling/tsconfig.json" },
    },
  },
  {
    files: defaultExportAllowed,
    rules: { "no-restricted-exports": "off" },
  },

  // Packages declare their ambient types in tsconfig.json ("types"); a triple-slash
  // reference would bring Node or DOM types back in behind it.
  {
    files: ["packages/**/*.{ts,tsx,mts,cts}"],
    rules: {
      "@typescript-eslint/triple-slash-reference": [
        "error",
        { types: "never", lib: "never", path: "never" },
      ],
    },
  },

  // Plain JavaScript files (configs and scripts) run in Node and have no type information.
  {
    files: [`**/*.{js,mjs,cjs}`],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      .../** @type {import("eslint").Linter.Config} */ (tseslint.configs.disableTypeChecked)
        .languageOptions,
      globals: { ...globals.node },
    },
  },

  // Package boundaries.
  { plugins: { boundaries: boundariesPlugin } },
  ...boundaryConfigs,
  ...providerSdkConfigs,
]);
