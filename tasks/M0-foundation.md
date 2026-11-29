# M0 · Foundation

**Outcome:** a clean clone installs, lints, typechecks, tests and builds; the builder's tokens and base components exist; the agent skills this project relies on are installed.

Before T01, the orchestrator runs `check-tools` (in a cloud session), confirms Node 22 and npm, and confirms a browser can be launched by Playwright. If no browser is available and installing one is blocked, that is a stop condition: name the blocked host.

---

### M0-T01 · Workspace scaffold
Owns: `package.json`, `package-lock.json`, `.npmrc`, `tsconfig.base.json`, `.node-version`, `apps/builder/**`, `packages/*/package.json`, `packages/*/tsconfig.json`, `packages/*/src/index.ts`, `packages/blocks/src/definitions.ts`, `packages/blocks/src/components.ts`
Depends on: none
Parallel: no
Read first: `CLAUDE.md`, `docs/architecture.md`
Goal: Create the npm workspace, the Next.js app and the five empty packages, wired so they import one another by name.
Deliver:
- Root workspace with `apps/*` and `packages/*`; scripts `dev`, `build`, `typecheck`.
- `apps/builder`: the current stable Next.js (App Router, TypeScript, `src/` directory), React 19. Check the current version and its `create-next-app` flags in the Next.js documentation; run it non-interactively. Remove the starter page content.
- `packages/site-model`, `blocks`, `harness`, `checks`, `exporter`, each `@builder/<name>`, TypeScript `strict`, exporting one placeholder symbol. `blocks` declares the two entry points `./definitions` and `./components`.
- Exact versions pinned for every dependency, and `.npmrc` with `save-exact=true` so later installs stay pinned.
Accept:
- `rm -rf node_modules && npm install` succeeds with no peer-dependency errors.
- `npm run dev` serves a page at `http://localhost:3000` that imports a symbol from each package and shows it.
- `npm run build` and `npm run typecheck` pass.
- `tsconfig.base.json` has `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` on.
Not here: lint, tests, styling, any product code.

### M0-T02 · Tooling and verify
Owns: `eslint.config.*`, `.prettierrc*`, `.prettierignore`, `vitest.*`, `apps/builder/playwright.config.ts`, `apps/builder/e2e/**`, root `package.json` scripts and dev dependencies, `package-lock.json`, workspace `package.json` test scripts and dev dependencies, `packages/*/tsconfig.json`, `packages/*/src/**/*.test.ts`, `scripts/eval.*`, `CLAUDE.md` (commands table), and formatting-only changes anywhere Prettier reaches
Depends on: M0-T01
Parallel: no
Read first: `docs/architecture.md` (Dependency rules, Testing strategy)
Goal: One command proves the repository is healthy, and the package boundaries are enforced by lint.
Deliver:
- ESLint (flat config) with TypeScript rules, React and Next.js rules for the app, and **import restrictions that encode the dependency table** in `docs/architecture.md`, including: provider SDK imports allowed only under `packages/harness/src/providers/**`; nothing from `next` or `apps/` inside `packages/**`.
- Prettier, and a `format` script.
- Vitest across all workspaces; one real test per package.
- Playwright in `apps/builder` with one smoke test that loads the home page. Pin `@playwright/test` to the version whose browser build is already installed in the build environment (see `docs/decisions.md`).
- Scripts: `lint`, `test`, `e2e`, `verify` (lint + typecheck + test + build), `eval` (a stub that exits 0 with "no suites yet").
- Packages that must stay free of Node and the browser say so in their `tsconfig.json`: `site-model` loads no ambient types (`"types": []`), so `process`, `Buffer` and `require` do not typecheck there; the other packages list only the ambient types they need.
- Update the commands table in `CLAUDE.md`.
Accept:
- `npm run verify` passes.
- A test proves the boundaries: fixture files containing each forbidden import fail lint with the intended rule (run ESLint on them programmatically; the fixtures are excluded from the normal lint run).
- `npm run e2e` passes headless.
Not here: CI, product code.

### M0-T03 · Continuous integration
Owns: `.github/workflows/**`
Depends on: M0-T02
Parallel: yes
Read first: none beyond `CLAUDE.md`
Goal: Every pull request runs `verify` and the browser tests.
Deliver: one workflow on `pull_request` and on pushes to `main`: Node 22, `npm ci`, `npm run verify`, install the Playwright browser, `npm run e2e`. Cache npm. No secrets, no live model calls.
Accept:
- The workflow file passes a YAML and schema check (`actionlint` if it can be installed; otherwise parse it and check it against the documented keys).
- It sets no environment variable that would enable live tests.
Not here: deployment, release automation.

### M0-T04 · Agent skills: Stageshow and AI SDK
Owns: `.claude/skills/**`, any lock or manifest file the skills installer writes at the repository root, `apps/builder/src/stageshow/**`, `apps/builder/src/app/dev/stageshow/**`, `apps/builder/e2e/stageshow.spec.ts`, `apps/builder/package.json` (dependencies the kit needs), `package-lock.json`, `docs/decisions.md` (one entry)
Depends on: M0-T01
Parallel: yes
Read first: `docs/ui-guidelines.md`, https://benji.org/stageshow
Goal: Install the two agent skills the build depends on, and prove the Stageshow kit runs in this app.
Deliver:
- `npx skills add benjitaylor/skills --skill stageshow` and `npx skills add vercel/ai`, run non-interactively for Claude Code at project scope (read `npx skills add --help` for the flags). The installed files are committed. If the installer writes somewhere other than `.claude/skills/`, keep what it writes and note the path in `docs/decisions.md` and `docs/ui-guidelines.md`.
- Read the installed `stageshow/SKILL.md` and `references/craft.md` in full.
- Copy the kit into `apps/builder/src/stageshow/kit` as the skill instructs. **Leave out** the skill's third-party artwork: `assets/app-icons.ts` and the `kit/brands` marks. Keep the skill's `LICENSE` and `NOTICE.md` beside the copied kit.
- A page at `/dev/stageshow` showing one `Stage` with a `Window`, mapped to the builder's tokens.
Accept:
- Both skills' `SKILL.md` files exist in the repository.
- `/dev/stageshow` renders under React 19 with no console errors or warnings; screenshot attached to the report and looked at.
- `grep` finds no file from the skill's `assets/` or `kit/brands/` under `apps/`.
- `npm run verify` passes with the kit included (fix type or lint problems in the copied kit forward; it is MIT-licensed and meant to be copied).
Not here: building the home-screen demo (that is M7-T01).

### M0-T05 · UI tokens, Tailwind and form controls
Owns: `apps/builder/src/ui/**`, `apps/builder/src/app/globals.css`, `apps/builder/src/app/layout.tsx`, `apps/builder/src/app/dev/ui/**`, `apps/builder/src/app/dev/stageshow/**` (moving it onto the shared tokens), Tailwind and PostCSS configuration, `apps/builder/package.json` (dependencies), `package-lock.json`, `apps/builder/e2e/ui.spec.ts`, `apps/builder/e2e/test.ts` (an accessibility-scan helper only), `docs/decisions.md` (entries)
Depends on: M0-T02, M0-T04, M0-T06
Parallel: no
Read first: `docs/ui-guidelines.md` in full; the installed Stageshow `references/craft.md` and `references/looks.md`; `apps/builder/src/stageshow/README.md`; the `docs/decisions.md` entry "Agent skills installed"
Goal: The builder's visual foundation: the tokens, Tailwind bound to them, and the controls every screen uses.
Deliver:
- The `--ui-*` tokens from the guidelines as CSS variables, light theme, with the mapping to `--ss-*` in one file. Tailwind bound to those variables (no raw colour or radius values in components). `/dev/stageshow` uses the shared tokens; its provisional `tokens.css` and the page's `body:has()` rule are gone.
- Choose one headless primitives library and one accent colour; record both, with reasons, in `docs/decisions.md`.
- Components: `Button` (primary, quiet, danger; with icon; loading), `IconButton` (with tooltip), `Tooltip`, `Field`, `TextArea`, `Select`, `Switch`, `Segmented`, `Tabs`, `Badge`, and `Progress` (a line of words that changes with the work; there is no bare spinner). Each with focus styles and reduced-motion behaviour.
- `/dev/ui`: a gallery of every component in this task, in every state.
- An accessibility-scan helper for browser tests, exported from `apps/builder/e2e/test.ts`, so specs can scan a page without importing Playwright or the scanner themselves.
Accept:
- Screenshots of `/dev/ui` at 1440 and 390 wide, in the report, reviewed against sections 2 to 6 of the guidelines.
- An automated accessibility scan of `/dev/ui` reports no violations; every component is operable by keyboard (a Playwright test tabs through the gallery and activates each).
- No component file contains a hex colour, an `rgb(` value or a pixel radius outside the token file (a test greps for them; the copied Stageshow kit is outside its scope).
- With reduced motion emulated, no element animates position.
- Every text and control colour meets WCAG AA against its real background (the scan covers it; the report lists the token pairs and their ratios).
- `/dev/stageshow` still renders with no console errors or warnings, on the shared tokens.
Not here: `Panel`, `Dialog`, `Menu`, `Popover`, `Toast` and the workspace shell (M0-T07); the editor, the canvas, any data.

### M0-T07 · Overlays and the workspace shell
Owns: `apps/builder/src/ui/**`, `apps/builder/src/app/dev/ui/**`, `apps/builder/package.json` (dependencies), `package-lock.json`, `apps/builder/e2e/ui.spec.ts`, `apps/builder/e2e/shell.spec.ts`, `docs/decisions.md` (entries)
Depends on: M0-T05
Parallel: no
Read first: `docs/ui-guidelines.md` in full (sections 6, 7 and 10 especially); `apps/builder/src/ui/` as M0-T05 left it (tokens, `classes.ts`, the components and their tests); the five `docs/decisions.md` entries M0-T05 added, above all "Conventions in `src/ui`"
Goal: The layered components and the empty three-panel workspace, on the foundation M0-T05 laid.
Deliver:
- Components: `Panel`, `Dialog`, `Menu`, `Popover`, `Toast`. Each with focus styles and reduced-motion behaviour, built on Base UI and the tokens, following the conventions M0-T05 recorded (shared class strings from `classes.ts`, including `highlightedItem` for the item the keyboard points at in a `Menu`). Dialogs trap focus and return it.
- `WorkspaceShell`: top bar, chat column, canvas area, inspector column, with placeholder content, collapsing panels. The canvas never drops below 60% of the width on a laptop.
- `/dev/ui` completed: every component from both tasks in every state, and the shell.
- Two faults M0-T05's reviews left in shared code, fixed here because this task would otherwise trip over them: `tailwind-classes.test.ts` treats any hyphenated word in any string (a caption saying "to-do", the value "border-box") as a class name and fails, and it breaks with an unhelpful message if `globals.css` gains a `@plugin` line; and the tab panel's focus ring is drawn outside its box, so a scrolling container (the inspector) clips it.
Accept:
- Screenshots of `/dev/ui` and of the shell at 1440 and 390 wide, in the report, reviewed against sections 2 to 7 of the guidelines.
- The accessibility scans of `/dev/ui` report no violations: the hydrated page with each overlay open in turn, and the page before any script runs (the test M0-T05 added). Every new control is named in the server-rendered HTML.
- Every component is operable by keyboard (a Playwright test tabs through the gallery and activates each, checks that a dialog traps focus and returns it to the control that opened it, that a menu and a popover close on Escape and return focus, and that a toast is announced and can be dismissed).
- Every state and focus indicator the new components draw (the item pointed at in a menu, an open or selected state, focus rings on overlays) is a measured pair in `contrast.test.ts` at 3:1 or more; text pairs at 4.5:1. An automated scan does not cover these.
- No component file contains a hex colour, an `rgb(` value or a pixel radius outside the token file (the tests from M0-T05 cover the new files).
- With reduced motion emulated, no element animates position.
- At 1440 wide with both side panels open, the canvas area is at least 60% of the window's width; at 390 wide nothing overflows sideways and every panel can be reached.
- The browser tests are stable: `ui.spec.ts` and `shell.spec.ts` pass 20 repeated runs with one worker and 20 with two, with no failure in any test. Before a key is pressed inside a popup, a test waits for focus to be on the item, not for an attribute or visibility.
- A caption containing the word "to-do" in the gallery does not fail `tailwind-classes.test.ts`; a focused tab panel inside a short scrolling container shows its whole focus ring.
Not here: the editor, the canvas, any data; changes to M0-T05's components beyond the two faults above and fixes this task needs, each stated in the report. The other points M0-T05's reviews raised are listed in `docs/decisions.md` ("Left from the M0-T05 reviews") and belong to M7-T03.

### M0-T06 · Boundary guard hardening
Owns: `eslint.config.*`, `tooling/**`, `vitest.*`, root `package.json` scripts, root and workspace `package.json` dev dependencies, `package-lock.json`, `docs/architecture.md` (Repository layout only)
Depends on: M0-T02
Parallel: yes
Read first: `docs/architecture.md` (Dependency rules), `eslint.config.mjs`, `tooling/boundaries/**`, the entry "M0-T02 split after three review rounds" in `docs/decisions.md`
Goal: Close the gaps the third review of M0-T02 left open in the lint boundaries and their guard tests. The rules are a guard-rail against accidental violations and well-meant shortcuts by the agents building this project; review covers deliberate evasion. Fix what is listed, pin each fix with a test that fails without it, and stop there.
Deliver:
- **The disable-comment guard agrees with ESLint.** `tooling/boundaries/no-rule-switches.test.ts` must fail for every directive form ESLint itself honours. Lint the real source files through ESLint's API and fail on any suppressed message whose rule id starts with `boundaries/`, so the guard no longer depends on parsing comments its own way; keep a check for disable directives with no rule list and for inline `eslint`/`eslint-env` configuration.
- The guard and the "rules are on" check cover every file `eslint .` lints, found by walking the repository root rather than a fixed list of folders, and neither can fail by timing out as the repository grows.
- No code file under `apps/*/src`, `apps/builder/e2e` or `packages/*/src` is ignored by ESLint (a test asserts it).
- The app's row forbids importing Playwright; `apps/builder/playwright.config.ts` and `apps/builder/e2e/test.ts` are the only files that may.
- React-free files stay React-free through React-based libraries too: the React-free row for `packages/blocks` becomes an allow list (`@builder/site-model`, `zod`, its own React-free files), and rows that ban React also refuse packages that are plainly React libraries (for example `lucide-react`, `motion/react`).
- Shared test helpers get the test-file allowance: files under `src/testing/**` in any package are treated as test files by the boundary rules (the cross-workspace and provider rules still apply to them).
- `scripts/**/*.{ts,mts,mjs}` belongs to a TypeScript project, so a TypeScript script lints and typechecks.
- `tooling/ignore-lists.test.ts` does not depend on the machine's global git ignore file, and says so clearly when it is run outside a git work tree.
- The root `vitest.dom-setup.ts` imports only packages the root declares.
- Root scripts that hand over to a workspace pass extra arguments through: `npm run e2e -- --trace off` and `npm run dev -- --port 3001` reach the underlying command (today the flag is swallowed and the command receives a stray `off`).
- Wording: the plugin header's list of uncaught import forms includes indirect calls such as `(0, require)("x")`; the guard's header matches what it enforces.
- `docs/architecture.md`, Repository layout: add `tooling/` and `scripts/` with one line each.
Accept:
- `npm run verify` and `npm run e2e` pass.
- A probe file under `packages/harness/src` that imports `ai`, `react` and `@builder/blocks/components` makes the guard fail when it begins with each of: `/* eslint-disable --- generated file */`; `// eslint-disable-next-line "boundaries/provider-sdk" -- needed` above the import; `/* eslint-disable 'boundaries/restricted-modules', "boundaries/workspace-imports" */`. The same forms are table cases or fixtures in the test suite.
- A spec that gets `test` from an app source file re-exporting Playwright's fails lint.
- `import { Star } from "lucide-react"` fails lint in `packages/blocks/src/blocks/hero/definition.ts` and in `packages/harness/src/run.ts`, and passes in `packages/blocks/src/blocks/hero/Component.tsx`.
- `packages/site-model/src/testing/arbitraries.ts` may import a package listed in site-model's `devDependencies` and may not import `@builder/harness`.
- An ESLint ignore entry added over `packages/harness/src/legacy/` makes a tooling test fail.
- `npm run e2e -- --trace off` runs the browser tests with traces off and exits 0.
- Each fix has a test or fixture that the implementer has seen fail with the fix removed.
Not here: new rules beyond this list; changes to product code; the copied Stageshow kit (M0-T04).

---

## Gate M0

**Read yourself:** the root `package.json` and workspace wiring; the ESLint boundary rules and their test; the token file and `Button`, `Dialog` and `WorkspaceShell`.

**Run:** from a fresh clone in a temporary directory: `npm ci && npm run verify && npm run e2e`.

**Demo:** open `/dev/ui` and `/dev/stageshow`; look at both at 1440 and 390 wide.

**Check:** `docs/decisions.md` records the pinned versions of Next.js, React, the AI SDK and Tailwind, the headless library, the accent colour, and where the skills were installed. `CLAUDE.md`'s commands table is accurate.

Then open the draft pull request and post the M0 report.
