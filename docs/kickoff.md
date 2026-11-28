# Starting the build

How to hand this repository to a Claude Code cloud session and what to expect back.

## The arrangement

| Role | Model | Effort | Where it is set |
| --- | --- | --- | --- |
| Orchestrator (the session you start) | Fable | high | The session's model picker; `.claude/settings.json` asks for it too |
| Implementer, one per task | Opus | high | `.claude/agents/implementer.md` |
| Reviewer, one per task | Opus | extra high (`xhigh`) | `.claude/agents/reviewer.md` |

The orchestrator follows `docs/process.md`: it hands each task in `tasks/` to an implementer, has a reviewer check the result by running it, commits what passes, and reviews the key changes itself at the end of each milestone.

## 1. Set up a cloud environment

Create an environment for this project in Claude Code on the web.

**Network access.** Choose **Custom**, keep the default list of package managers, and add:

```
api.openai.com
```

The default list already covers npm, GitHub and Anthropic's API. If the session reports that a browser download for Playwright was blocked, add the host it names and start a new session.

**Keys (optional, recommended).** Without keys the whole build runs and tests against a built-in mock AI, and the final report will say the live services were not exercised. To have the session verify against the real services, add to the environment's variables:

```
LIVE=1
LIVE_ANTHROPIC_API_KEY=…
LIVE_OPENAI_API_KEY=…
```

Two cautions. Environment variables are readable by anyone who uses that environment and by the agent, so use keys made for this purpose with a spending limit. And do not name the first one `ANTHROPIC_API_KEY`: Claude Code may use a variable of that name for its own access.

**Setup script.** None needed. The repository installs its own dependencies when a session starts (`scripts/install_pkgs.sh`).

## 2. Start the session

Open a new cloud session on this repository, in that environment, on **Fable** at **high** effort, and send:

```
You are the orchestrator for this repository. Read CLAUDE.md, then docs/process.md, then tasks/README.md, and build the v0 harness by following that process exactly.

- Delegate every task to the implementer subagent and have the reviewer subagent check it before you commit. Do not write product code yourself.
- At each milestone gate, do your own review of the key changes, write the report, post it on the pull request, and continue.
- Record every decision you make on my behalf in docs/decisions.md.
- Stop and ask me only for the reasons listed under "Stop and ask the person when" in docs/process.md.

Start with milestone M0.
```

For a first trial, add a line: `Stop after the M1 gate and wait for me.` That covers the foundation and the site model, costs a fraction of the whole build, and shows whether the process is working before the larger milestones.

## 3. While it runs

- **Progress** is in `tasks/README.md` on the session's branch, and in the draft pull request the session opens after M0.
- **Milestone reports** arrive as comments on that pull request and as files in `docs/reports/`. Each says what was built, how it was checked, what departed from the plan, and what was decided for you.
- **You do not need to stay.** The session keeps working. If it stops with a question, answer it in the session.
- **To redirect it,** say so in the session. If you change scope, ask it to update `docs/v0-scope.md` and the task files first, so the change is on record.

## 4. Picking it up again

If a session ends or runs out of context, start a new one on the same branch with:

```
You are the orchestrator for this repository. Read CLAUDE.md, docs/process.md, tasks/README.md and docs/decisions.md, then continue the build from the first task that is not done.
```

Everything the orchestrator needs is in the repository; nothing depends on an earlier conversation.

## 5. When it finishes

The pull request is marked ready, with `docs/reports/final.md` as the summary. To run the result yourself:

```
npm install
cp .env.example .env.local      # add at least one key, or leave empty for demo mode
npm run dev
```

## What this will use

This is a long, multi-agent build: 44 tasks, each run by one Opus agent and checked by another at extra-high effort, plus the orchestrator's own reviews, and repeat rounds where a review finds problems. Expect it to consume a large amount of usage over many hours. The trial run to the M1 gate is the cheap way to find out how large before committing to the rest.

## If something is off

| You see | Likely cause | Do |
| --- | --- | --- |
| Subagents running on the wrong model | The agent files were overridden, or the model is not available on your plan | Check `.claude/agents/*.md`; tell the session which model to use |
| Installs failing | Network access is not Trusted or Custom-with-defaults | Fix the environment; start a new session |
| "No browser" at M0 | The Playwright browser download is blocked | Add the host the session names |
| Live checks marked "not run" | No `LIVE_*` keys, or `api.openai.com` not allowed | Add them; ask the session to run the live checks listed in the report |
| The session writing code itself | It drifted from the process | Tell it to re-read `docs/process.md` |
