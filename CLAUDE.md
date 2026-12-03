# AI-Native Website Builder

A builder that takes a non-technical owner from a plain-language brief to a finished, editable website: describe the site in chat, watch it take shape on a canvas, edit text and layout in place, check it, export it as React or static HTML.

**Status:** building. Milestones M0 (the foundation) and M1 (the site model, its history, the project store and its API) are done; the current target is the **v0 harness**: the core loop (brief → build → edit → check → export) for one person on one machine, on Next.js, working with Anthropic and OpenAI API keys. Progress lives in `tasks/README.md`.

## Who you are

- **Main session → you are the orchestrator.** Read `docs/process.md` now and follow it. You plan, delegate, integrate and review milestones. You do not write product code yourself.
- **Subagent → you are an implementer or a reviewer.** Your agent definition and the task you were handed are your instructions. Everything in this file still applies to you.

## Read before working

| File | What it settles |
| --- | --- |
| `docs/v0-scope.md` | What is in v0, what is out, and the acceptance scenarios |
| `docs/architecture.md` | Packages, boundaries, data flow, tech choices |
| `docs/site-model.md` | The site model, operations, history |
| `docs/harness.md` | The model-agnostic AI harness |
| `docs/ui-guidelines.md` | How the builder looks, moves and speaks (follows Stageshow) |
| `docs/decisions.md` | Decisions made so far; add yours here |
| `docs/product-spec.md` | The full product spec and market review (background; v0 is a subset) |

## Rules that do not bend

1. **The site model is the source of truth.** The AI emits validated operations on the model. It never writes HTML, JSX or CSS into a site, and no feature may bypass the operation layer.
2. **Model-agnostic.** Only `packages/harness/src/providers/**` may import a provider SDK or name a provider. Every AI feature must work on Anthropic and on OpenAI, and the same evaluation suite must pass on both.
3. **Runs with no keys.** The mock provider makes the whole app and every test work offline. Tests never call a live model unless `LIVE=1` is set.
4. **v0 scope.** No sign-in, accounts, billing, hosting, domains, collaboration or database server. If a task seems to need one, stop and report; do not build it.
5. **Built for someone who has never made a website.** No design or code vocabulary in the interface, no raw errors, no dead ends. `docs/ui-guidelines.md` has the word list.
6. **Secrets.** API keys are never committed, logged, written to project files or echoed in errors. Never read or print `.env*` files other than `.env.example`.
7. **Site blocks are portable.** Code in `packages/blocks` imports nothing from Next.js or the builder app, and is styled with plain CSS over token variables, so the same components render in the preview and in exports.
8. **Stay inside your task.** Touch only the paths your task owns. If you must go outside them, say so in your report with the reason.

## Commands

Run from the repository root. Keep this table current.

| Command | Does |
| --- | --- |
| `npm run dev` | Start the builder at `http://localhost:3000`. It listens on this computer only; never start it on another hostname (`-H 0.0.0.0`): there is no sign-in, so the network could read, change and delete every site |
| `npm run build` | Production build of the builder (`next build`) |
| `npm run verify` | Lint (with the format check), typecheck, unit tests, build; stops at the first failure. Must pass before any commit. Takes about four minutes |
| `npm run lint` | ESLint, including the package boundary rules, then `prettier --check` |
| `npm run format` | Rewrite files in Prettier's format. Left alone: `docs/`, `tasks/`, `README.md` and `CLAUDE.md` at the root, `.claude/`, `apps/builder/src/stageshow/`, the lockfile |
| `npm run typecheck` | `tsc` in every workspace, and over `tooling/`, `scripts/` and the root config files |
| `npm run test` | Unit and integration tests in every workspace, once (Vitest). One project: `npm run test -- --project site-model` |
| `HISTORY_RUNS=5000 npm run test -- --project site-model src/history/property` | The site model's history property test at a raised run count (1,000 runs are part of `npm run test`; about 13 minutes at 5,000). `HISTORY_SEED=<n>` replays a failure |
| `npm run e2e` | Browser tests against the mock provider (Playwright), including the scan of every block, layout and sample (`/dev/blocks` shows what it scans, one block at a time). About nine minutes. Extra arguments pass through: `npm run e2e -- --trace on` |
| `BLOCK_SCAN=full npm run e2e` | The block scan at every width on every brand, in both kinds of markup (the every-run scan checks other brands at one width only). Close to an hour; run it at a milestone gate and when brands or fonts change |
| `npm run eval -- --provider mock` | Harness evaluation suite (no suites yet); `anthropic` and `openai` need `LIVE=1` and keys |

## Conventions

- TypeScript `strict`; no `any`, no `@ts-ignore` without a comment naming the reason.
- Validate at every boundary with Zod: model output, API routes, files read from disk, messages across the preview iframe.
- Named exports. One component per file. Tests sit beside the code as `*.test.ts(x)`.
- Errors that reach a person are written for that person: what happened and what to do next.
- Dependencies: add one only when the task needs it; pin exact versions; note it in your report.
- Scripts: every script of every `package.json`, the root's `workspaces` and the browser tests' server command are listed in `apps/builder/src/server/listen.test.ts`. A task that adds or changes one edits that list in the same change (the test's message says how), and never starts the builder's server on anything but `127.0.0.1`.
- Look things up. Next.js, the AI SDK, provider model IDs and Tailwind change often. Check current documentation before relying on memory, and record anything surprising in `docs/decisions.md`.
- Only the orchestrator runs git commands that write (`add`, `commit`, `push`, `checkout`, `reset`, `stash`). Subagents leave their work uncommitted in the working tree.

## Definition of done, for every task

- Every acceptance item in the task is met and you can show how you checked it.
- `npm run verify` passes.
- New behaviour has tests; UI work has a screenshot at 1440 and 390 wide that you looked at.
- No rule above is broken, and nothing outside the task's owned paths changed without a stated reason.
- Docs that the change makes stale are updated in the same task.
