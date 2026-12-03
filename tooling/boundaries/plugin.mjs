// @ts-check
// The `boundaries` ESLint plugin: three rules that enforce the package dependency
// rules in docs/architecture.md ("Dependency rules"). The table of what each
// location may and may not import lives in eslint.config.mjs; this file only
// knows how to find the imports in a file and compare them with the options it
// is given.
//
// Every rule checks the same import forms:
//   import … from "x"            import type … from "x"       import "x"
//   export … from "x"            export * from "x"            import("x")
//   require("x")                 import x = require("x")      typeof import("x")
// `restricted-modules` also treats JSX as an import of React's JSX runtime,
// because that is the import the compiler adds for it.
//
// Not caught, because the module cannot be read from the source or the form is
// not an import statement; code review covers them, and none has a use in this
// codebase that an ordinary import would not serve:
//   import(variable), require(variable)   the specifier is computed at run time
//   (0, require)("x"), globalThis.require("x"), const r = require; r("x")
//                                         indirect calls: only a call of the bare
//                                         name `require` is read as an import
//   createRequire(import.meta.url)("x")   a require function made at run time
//   module.require("x")                   CommonJS only; the packages are ES modules
//   require.resolve("x")                  resolves a path, loads nothing
//   import "#internal"                    subpath imports through a manifest's
//                                         "imports" field; no workspace declares one
//
// Relative imports are resolved on disk where a rule needs the real target. For
// tests, the setting `boundaries.assumeFilesExist` (repository paths) adds files
// that are treated as present; the repository's own config never sets it.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** @typedef {import("@typescript-eslint/utils").TSESTree.Node} Node */
/** @typedef {import("@typescript-eslint/utils").TSESLint.RuleListener} RuleListener */
/**
 * @template {string} MessageIds
 * @template {readonly unknown[]} Options
 * @typedef {import("@typescript-eslint/utils").TSESLint.RuleModule<MessageIds, Options>} RuleModule
 */
/** @typedef {{ dir: string, name: string, entries: string[], dependencies: string[], devDependencies: string[] }} Workspace */
/**
 * @typedef {object} ModuleGroup
 * @property {string} label
 * @property {string} pattern
 * @property {boolean} [jsx]  JSX counts as importing this group (React's JSX runtime)
 * @property {"test files" | "none"} [testAllowance]
 *   narrows the test allowance for this group: "test files" relaxes it for *.test.*
 *   files but not for shared test helpers; "none" relaxes it for no file. Without
 *   it, both are relaxed.
 */
/**
 * @typedef {object} RestrictedOptions
 * @property {string} scope         who the row is about, as it reads in a message
 * @property {string} rule          the sentence of the architecture the row enforces
 * @property {ModuleGroup[]} forbid module groups the files must not import
 * @property {{ label: string, pattern: string }} [allowOnly]
 *   when present, a bare module specifier must match this pattern
 * @property {{ label: string, pattern: string, module: string }} [forbidRelative]
 *   relative imports whose resolved repository path matches `pattern` are forbidden;
 *   test files that may import `module` are exempt
 */
/**
 * @typedef {object} WorkspaceOptions
 * @property {string} scope       who the row is about, as it reads in a message
 * @property {string} rule        the sentence of the architecture the row enforces
 * @property {string[]} mayImport workspace entry points the files may import
 * @property {string[]} [testsMayImport]
 *   entry points that only the row's test files and shared test helpers may
 *   import (the same files the test allowance names), such as the block samples
 */
/** @typedef {{ settings: Readonly<Record<string, unknown>> }} WithSettings */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** The builder app's `@/` alias (apps/builder/tsconfig.json "paths"). */
const appAlias = { prefix: "@/", workspace: "apps/builder", target: "apps/builder/src/" };

/** Test files: they may also import vitest and their package's dependencies and devDependencies. */
const testFilePattern = /\.test\.[cm]?[jt]sx?$/u;

/**
 * Shared test helpers (repository paths): every file under a workspace's
 * src/testing/. They get the same allowance as test files, except for module
 * groups whose `testAllowance` is "test files".
 */
const testHelperPattern = /^(?:apps|packages)\/[^/]+\/src\/testing\//u;

/**
 * Whether a file is a test file or a shared test helper, by its path.
 *
 * @param {string} filename
 * @param {string | null} relativeFile its repository path, when it is in the repository
 * @returns {"test file" | "test helper" | null}
 */
const testKindOf = (filename, relativeFile) =>
  testFilePattern.test(filename)
    ? "test file"
    : relativeFile !== null && testHelperPattern.test(relativeFile)
      ? "test helper"
      : null;

/**
 * @param {unknown} value
 * @returns {Record<string, unknown>}
 */
const asRecord = (value) =>
  value && typeof value === "object" ? /** @type {Record<string, unknown>} */ (value) : {};

/**
 * Every workspace in the repository, read from the manifests: its directory
 * relative to the repository root, its package name, the specifiers its
 * `exports` field makes public, its dependencies and its devDependencies.
 *
 * @returns {Workspace[]}
 */
function readWorkspaces() {
  /** @type {Workspace[]} */
  const workspaces = [];
  for (const parent of ["apps", "packages"]) {
    const parentDir = path.join(repoRoot, parent);
    if (!existsSync(parentDir)) continue;
    for (const child of readdirSync(parentDir, { withFileTypes: true })) {
      if (!child.isDirectory()) continue;
      const dir = `${parent}/${child.name}`;
      const manifestPath = path.join(repoRoot, dir, "package.json");
      if (!existsSync(manifestPath)) continue;
      const manifest = asRecord(JSON.parse(readFileSync(manifestPath, "utf8")));
      const name = String(manifest.name);
      const exportsField = manifest.exports;
      /** @type {string[]} */
      let entries = [];
      if (typeof exportsField === "string") {
        entries = [name];
      } else if (exportsField && typeof exportsField === "object") {
        entries = Object.keys(exportsField).map((key) =>
          key === "." ? name : `${name}/${key.replace(/^\.\//u, "")}`,
        );
      }
      const dependencies = Object.keys(asRecord(manifest.dependencies));
      const devDependencies = Object.keys(asRecord(manifest.devDependencies));
      workspaces.push({ dir, name, entries, dependencies, devDependencies });
    }
  }
  return workspaces;
}

const diskWorkspaces = readWorkspaces();

/** Every public entry point of every package under packages/, e.g. "@builder/blocks/definitions". */
export const publicPackageEntries = diskWorkspaces
  .filter((workspace) => workspace.dir.startsWith("packages/"))
  .flatMap((workspace) => workspace.entries)
  .sort();

/**
 * The path relative to the repository root, with forward slashes, or null when
 * it is outside the repository.
 *
 * @param {string} filename
 */
function repoRelative(filename) {
  const relative = path.relative(repoRoot, path.resolve(filename)).split(path.sep).join("/");
  return relative === ".." || relative.startsWith("../") ? null : relative;
}

/**
 * @param {Workspace[]} workspaces
 * @param {string} relativePath
 */
function workspaceOf(workspaces, relativePath) {
  return workspaces.find((workspace) => relativePath.startsWith(`${workspace.dir}/`)) ?? null;
}

/**
 * Whether a resolved repository path lies inside a node_modules folder.
 *
 * @param {string} target
 */
const isInNodeModules = (target) => `/${target}/`.includes("/node_modules/");

/**
 * Files the test settings declare present (see the file header).
 *
 * @param {WithSettings} context
 * @returns {Set<string>}
 */
function assumedFiles(context) {
  const settings = asRecord(asRecord(context.settings).boundaries);
  const files = settings.assumeFilesExist;
  return new Set(Array.isArray(files) ? files.map(String) : []);
}

/**
 * @param {string} source
 * @param {string} name
 */
const isModuleOrSubpath = (source, name) => source === name || source.startsWith(`${name}/`);

/** @param {string} source */
const isPathLike = (source) =>
  source.startsWith(".") || source.startsWith("/") || source.startsWith(appAlias.prefix);

/**
 * The string value of a literal module specifier, or null when it is not a
 * plain string.
 *
 * @param {Node | null | undefined} node
 * @returns {string | null}
 */
function stringValue(node) {
  if (!node) return null;
  if (node.type === "Literal") return typeof node.value === "string" ? node.value : null;
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0]?.value.cooked ?? null;
  }
  return null;
}

/**
 * AST visitors that call `check` once for every import specifier in a file.
 *
 * @param {(node: Node, source: string) => void} check
 * @returns {RuleListener}
 */
function importVisitors(check) {
  /** @param {Node | null | undefined} node */
  const visit = (node) => {
    const source = stringValue(node);
    if (node && source !== null) check(node, source);
  };
  return {
    ImportDeclaration: (node) => visit(node.source),
    ExportNamedDeclaration: (node) => visit(node.source),
    ExportAllDeclaration: (node) => visit(node.source),
    ImportExpression: (node) => visit(node.source),
    CallExpression: (node) => {
      if (node.callee.type === "Identifier" && node.callee.name === "require") {
        visit(node.arguments[0]);
      }
    },
    TSImportEqualsDeclaration: (node) => {
      if (node.moduleReference.type === "TSExternalModuleReference") {
        visit(node.moduleReference.expression);
      }
    },
    TSImportType: (node) => visit(node.source),
  };
}

/**
 * The repository path a relative import points at: the file it resolves to when
 * there is one, otherwise the path as written. Resolution follows TypeScript's
 * "Bundler" mode: the usual extensions and index files are tried, and a written
 * JavaScript extension (".js", ".jsx", ".mjs", ".cjs") also finds the TypeScript
 * source beside it (".ts", ".tsx", ".mts", ".cts").
 *
 * @param {string} fromFile repository-relative path of the importing file
 * @param {string} source   a relative specifier
 * @param {Set<string>} assumed files to treat as present (tests only)
 */
function resolveRelative(fromFile, source, assumed) {
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), source));
  const extensions = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
  const writtenJs = /\.(?:js|jsx|mjs|cjs)$/u.exec(target);
  const typescriptSources = writtenJs
    ? [".ts", ".tsx", ".mts", ".cts"].map(
        (extension) => target.slice(0, -writtenJs[0].length) + extension,
      )
    : [];
  const candidates = [
    target,
    ...typescriptSources,
    ...extensions.map((extension) => `${target}${extension}`),
    ...extensions.map((extension) => `${target}/index${extension}`),
  ];
  for (const candidate of candidates) {
    if (assumed.has(candidate)) return candidate;
    const absolute = path.join(repoRoot, candidate);
    if (existsSync(absolute) && statSync(absolute).isFile()) return candidate;
  }
  return target;
}

/** @type {import("@typescript-eslint/utils").JSONSchema.JSONSchema4} */
const forbidSchema = {
  type: "object",
  properties: {
    scope: { type: "string" },
    rule: { type: "string" },
    forbid: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          pattern: { type: "string" },
          jsx: { type: "boolean" },
          testAllowance: { type: "string", enum: ["test files", "none"] },
        },
        required: ["label", "pattern"],
        additionalProperties: false,
      },
    },
    allowOnly: {
      type: "object",
      properties: { label: { type: "string" }, pattern: { type: "string" } },
      required: ["label", "pattern"],
      additionalProperties: false,
    },
    forbidRelative: {
      type: "object",
      properties: {
        label: { type: "string" },
        pattern: { type: "string" },
        module: { type: "string" },
      },
      required: ["label", "pattern", "module"],
      additionalProperties: false,
    },
  },
  required: ["scope", "rule", "forbid"],
  additionalProperties: false,
};

/**
 * A rule that reports imports of forbidden module groups (and, with
 * `allowOnly`, of anything outside an allow list). Used for both
 * `restricted-modules` and `provider-sdk`, so that each has its own rule id and
 * can be switched off on its own.
 *
 * With `relaxForTests`, test files and shared test helpers may also import
 * vitest and anything in their own package's dependencies or devDependencies,
 * unless the module is in a forbidden group whose `testAllowance` excludes the
 * file. `provider-sdk` is built without it, and `workspace-imports` is a separate
 * rule, so neither is relaxed by it; `workspace-imports` lets tests import,
 * besides a row's `mayImport`, the entry points it names in `testsMayImport`.
 *
 * @param {Workspace[]} workspaces
 * @param {string} description
 * @param {{ relaxForTests: boolean }} behaviour
 * @returns {RuleModule<"forbidden" | "jsx" | "notAllowed" | "relative", [RestrictedOptions]>}
 */
function forbiddenModulesRule(workspaces, description, { relaxForTests }) {
  return {
    defaultOptions: [{ scope: "", rule: "", forbid: [] }],
    meta: {
      type: "problem",
      docs: { description },
      schema: [forbidSchema],
      messages: {
        forbidden: '"{{source}}" is {{label}}, which {{scope}} must not import. {{rule}}',
        jsx: 'JSX compiles to an import of "react/jsx-runtime", which is {{label}}, and {{scope}} must not import it. {{rule}}',
        notAllowed:
          '"{{source}}" is not a module {{scope}} may import; it may import only {{label}}. {{rule}}',
        relative: '"{{source}}" is {{label}}, which {{scope}} must not import. {{rule}}',
      },
    },
    create(context) {
      const options = context.options[0];
      if (!options) return {};
      const relativeFile = repoRelative(context.filename);
      const ownWorkspace = relativeFile === null ? null : workspaceOf(workspaces, relativeFile);
      const assumed = assumedFiles(context);
      /** @type {"test file" | "test helper" | null} */
      const testKind = relaxForTests ? testKindOf(context.filename, relativeFile) : null;
      const testAllowance =
        testKind === null
          ? []
          : [
              "vitest",
              ...(ownWorkspace?.dependencies ?? []),
              ...(ownWorkspace?.devDependencies ?? []),
            ];

      const groups = options.forbid.map((group) => ({
        label: group.label,
        jsx: group.jsx === true,
        pattern: new RegExp(group.pattern, "u"),
        relaxed:
          group.testAllowance === "none"
            ? false
            : group.testAllowance === "test files"
              ? testKind === "test file"
              : testKind !== null,
      }));
      /**
       * Whether the test allowance lets this file import `source`: the module is
       * in the allowance, and no forbidden group it belongs to excludes the file.
       *
       * @param {string} source
       */
      const allowedInTests = (source) =>
        testAllowance.some((name) => isModuleOrSubpath(source, name)) &&
        groups.every((group) => group.relaxed || !group.pattern.test(source));
      const allowOnly = options.allowOnly && {
        label: options.allowOnly.label,
        pattern: new RegExp(options.allowOnly.pattern, "u"),
      };
      const forbidRelative = options.forbidRelative && {
        label: options.forbidRelative.label,
        module: options.forbidRelative.module,
        pattern: new RegExp(options.forbidRelative.pattern, "u"),
      };
      const data = { scope: options.scope, rule: options.rule };

      const listener = importVisitors((node, source) => {
        if (isPathLike(source) || source.startsWith("@builder/")) {
          // Workspace and path imports belong to `workspace-imports`, except a
          // relative import of a file this row's files must not reach.
          if (
            forbidRelative &&
            relativeFile !== null &&
            source.startsWith(".") &&
            !allowedInTests(forbidRelative.module) &&
            forbidRelative.pattern.test(resolveRelative(relativeFile, source, assumed))
          ) {
            context.report({
              node,
              messageId: "relative",
              data: { source, label: forbidRelative.label, ...data },
            });
          }
          return;
        }
        if (allowedInTests(source)) return;
        const group = groups.find((candidate) => candidate.pattern.test(source));
        if (group) {
          context.report({
            node,
            messageId: "forbidden",
            data: { source, label: group.label, ...data },
          });
        } else if (allowOnly && !allowOnly.pattern.test(source)) {
          context.report({
            node,
            messageId: "notAllowed",
            data: { source, label: allowOnly.label, ...data },
          });
        }
      });

      const jsxGroup = groups.find((group) => group.jsx);
      if (!jsxGroup || allowedInTests("react/jsx-runtime")) return listener;

      // One report per file is enough: the compiler adds one runtime import.
      let reported = false;
      /** @param {Node} node */
      const reportJsx = (node) => {
        if (reported) return;
        reported = true;
        context.report({ node, messageId: "jsx", data: { label: jsxGroup.label, ...data } });
      };
      return { ...listener, JSXElement: reportJsx, JSXFragment: reportJsx };
    },
  };
}

/**
 * @param {Workspace[]} workspaces
 * @returns {RuleModule<"notAllowed" | "testsOnly" | "appImport" | "appAlias" | "deepImport" | "selfImport" | "relativeReach" | "absolutePath" | "nodeModulesPath", [WorkspaceOptions]>}
 */
const workspaceImportsRule = (workspaces) => ({
  defaultOptions: [{ scope: "", rule: "", mayImport: [] }],
  meta: {
    type: "problem",
    docs: {
      description:
        "Workspaces import one another by package name, through public entry points, and only the packages docs/architecture.md allows.",
    },
    schema: [
      {
        type: "object",
        properties: {
          scope: { type: "string" },
          rule: { type: "string" },
          mayImport: { type: "array", items: { type: "string" } },
          testsMayImport: { type: "array", items: { type: "string" } },
        },
        required: ["scope", "rule", "mayImport"],
        additionalProperties: false,
      },
    ],
    messages: {
      notAllowed: '"{{source}}" is not a package {{scope}} may import. {{rule}}',
      testsOnly:
        '"{{source}}" is for tests: in {{scope}}, only a test file (*.test.ts, *.test.tsx) or a shared test helper (src/testing/) may import it. {{rule}}',
      appImport:
        '"{{source}}" is the builder app. Packages never depend on the app; the app depends on them (docs/architecture.md, Dependency rules).',
      appAlias:
        '"{{source}}" uses the builder app\'s "@/" alias, which only the app\'s own files may use. Nothing else depends on the app (docs/architecture.md, Dependency rules).',
      deepImport:
        '"{{source}}" reaches past the public entry points of {{name}}. Workspaces import one another by package name only, through the entry points each one exports (docs/architecture.md, Dependency rules); use {{entries}}.',
      selfImport:
        '"{{source}}" imports this package by its own name. A package imports its own files by relative path and other workspaces by package name (docs/architecture.md, Dependency rules).',
      relativeReach:
        '"{{source}}" reaches into {{target}} by path. Workspaces import one another by package name only (docs/architecture.md, Dependency rules).',
      absolutePath:
        '"{{source}}" is an absolute path, which works on one machine only. Import your own files by relative path and other workspaces by package name (docs/architecture.md, Dependency rules).',
      nodeModulesPath:
        '"{{source}}" reaches into node_modules by path. Import an installed module by its name, so its own entry points and the dependency rules apply (docs/architecture.md, Dependency rules).',
    },
  },
  create(context) {
    const options = context.options[0];
    const relativeFile = repoRelative(context.filename);
    if (!options || relativeFile === null) return {};
    const ownWorkspace = workspaceOf(workspaces, relativeFile);
    const mayImport = new Set(options.mayImport);
    const testsMayImport = new Set(options.testsMayImport ?? []);
    const inTest = testKindOf(context.filename, relativeFile) !== null;
    const data = { scope: options.scope, rule: options.rule };

    /**
     * Reports a path import whose target is inside node_modules, or leaves the
     * importing file's workspace (or, for a file outside every workspace, enters one).
     *
     * @param {Node} node
     * @param {string} source
     * @param {string} target repository-relative target path
     */
    const checkTarget = (node, source, target) => {
      if (isInNodeModules(target)) {
        context.report({ node, messageId: "nodeModulesPath", data: { source } });
        return;
      }
      const targetWorkspace = workspaceOf(workspaces, `${target}/`);
      const leavesOwn = ownWorkspace
        ? !`${target}/`.startsWith(`${ownWorkspace.dir}/`)
        : targetWorkspace !== null;
      if (!leavesOwn) return;
      context.report({
        node,
        messageId: "relativeReach",
        data: {
          source,
          target: targetWorkspace ? targetWorkspace.dir : "a path outside this workspace",
        },
      });
    };

    return importVisitors((node, source) => {
      if (source.startsWith("/")) {
        context.report({ node, messageId: "absolutePath", data: { source } });
        return;
      }

      if (source.startsWith(".")) {
        const target = path.posix.normalize(
          path.posix.join(path.posix.dirname(relativeFile), source),
        );
        checkTarget(node, source, target);
        return;
      }

      if (source.startsWith(appAlias.prefix)) {
        if (ownWorkspace?.dir !== appAlias.workspace) {
          context.report({ node, messageId: "appAlias", data: { source } });
          return;
        }
        const target = path.posix.normalize(appAlias.target + source.slice(appAlias.prefix.length));
        checkTarget(node, source, target);
        return;
      }

      const match = /^(@builder\/[^/]+)(\/.*)?$/u.exec(source);
      const name = match?.[1];
      if (name === undefined) return;
      const target = workspaces.find((workspace) => workspace.name === name);
      if (ownWorkspace && name === ownWorkspace.name) {
        context.report({ node, messageId: "selfImport", data: { source } });
      } else if (target?.dir.startsWith("apps/") && !ownWorkspace?.dir.startsWith("apps/")) {
        context.report({ node, messageId: "appImport", data: { source } });
      } else if (target && !target.entries.includes(source)) {
        const entries = target.entries.map((entry) => `"${entry}"`).join(" or ");
        context.report({
          node,
          messageId: "deepImport",
          data: { source, name, entries: entries || "nothing (it has no public entry points)" },
        });
      } else if (mayImport.has(source) || (inTest && testsMayImport.has(source))) {
        return;
      } else if (testsMayImport.has(source)) {
        context.report({ node, messageId: "testsOnly", data: { source, ...data } });
      } else {
        context.report({ node, messageId: "notAllowed", data: { source, ...data } });
      }
    });
  },
});

/**
 * The plugin, for a given set of workspaces. The repository's config uses the
 * workspaces read from disk (`boundariesPlugin`); tests can pass their own.
 *
 * @param {Workspace[]} workspaces
 * @returns {import("eslint").ESLint.Plugin}
 */
export function createBoundariesPlugin(workspaces) {
  const rules = {
    "workspace-imports": workspaceImportsRule(workspaces),
    "restricted-modules": forbiddenModulesRule(
      workspaces,
      "Modules a location must not import (React, Next.js, Node.js built-ins, or anything off its allow list), per docs/architecture.md.",
      { relaxForTests: true },
    ),
    "provider-sdk": forbiddenModulesRule(
      workspaces,
      "Provider SDKs and the AI SDK are imported only under packages/harness/src/providers/**.",
      { relaxForTests: false },
    ),
  };
  // typescript-eslint's rule type and ESLint's plugin type describe the same
  // runtime shape with different AST types, so the plugin is handed to ESLint's
  // config type through `unknown`; typescript-eslint's own plugin does the same.
  return /** @type {import("eslint").ESLint.Plugin} */ (
    /** @type {unknown} */ ({ meta: { name: "boundaries" }, rules })
  );
}

/** The workspaces as they are on disk. */
export { diskWorkspaces as workspaces };

export const boundariesPlugin = createBoundariesPlugin(diskWorkspaces);
