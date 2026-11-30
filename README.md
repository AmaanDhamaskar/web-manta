# AI-Native Website Builder

Describe a website in plain language and watch it take shape on a canvas. Edit the words and the layout in place, keep it on brand, check it works on phones and for everyone, and download it as clean React or plain HTML that you own.

Built for people who have never made a website.

> **Status: being built.** The foundation (milestone M0) is in place: the workspace, its checks, and the interface's building blocks. The app does not build websites yet; progress is in [`tasks/README.md`](tasks/README.md) and the milestone reports in [`docs/reports/`](docs/reports/).

## What is being built first

The **v0 harness**: the core loop for one person on one machine.

| | |
| --- | --- |
| Brief | Describe the business; answer a few optional questions; approve the plan |
| Build | The site appears on the canvas, section by section |
| Edit | Click to change text, swap layouts, reorder sections, ask the AI to change what you have selected, undo anything |
| Check | Problems found and explained in plain language, with fixes |
| Export | A React project or a static HTML site, as a .zip |

It runs on Next.js and works with an Anthropic or an OpenAI API key, through one model-agnostic harness. Sign-in, hosting, payments and collaboration come in later stages.

## Where things are

| Path | What |
| --- | --- |
| [`docs/product-spec.md`](docs/product-spec.md) | The full product spec and market review |
| [`docs/v0-scope.md`](docs/v0-scope.md) | Exactly what v0 includes, excludes, and must pass |
| [`docs/architecture.md`](docs/architecture.md) | How it is put together |
| [`docs/site-model.md`](docs/site-model.md) | The typed site model every feature goes through |
| [`docs/harness.md`](docs/harness.md) | The model-agnostic AI harness |
| [`docs/ui-guidelines.md`](docs/ui-guidelines.md) | How the builder looks, moves and speaks, following [Stageshow](https://benji.org/stageshow) |
| [`docs/process.md`](docs/process.md) | How the agent team works |
| [`docs/kickoff.md`](docs/kickoff.md) | **How to start the build** |
| [`tasks/`](tasks/README.md) | The build plan: eight milestones, 44 tasks, and the status board |
| [`CLAUDE.md`](CLAUDE.md) | Rules every agent follows |
| [`.claude/agents/`](.claude/agents) | The implementer and reviewer agents |

## How it gets built

One Claude Code cloud session orchestrates the build (Fable, high effort). For each task it briefs an implementer (Opus, high effort), then a separate reviewer (Opus, extra-high effort) checks the result by running it. Reviewed work is committed one task at a time. At the end of each milestone the orchestrator reviews the key changes itself and writes a report.

To start it, follow [`docs/kickoff.md`](docs/kickoff.md).

## Running the app

Once M0 has landed:

```
npm install
cp .env.example .env.local      # add a key, or leave empty for demo mode
npm run dev
```

The builder listens on this computer only. Don't start it with `-H 0.0.0.0` or any other hostname: there is no sign-in, so anyone on the same network could read, change and delete your sites.
