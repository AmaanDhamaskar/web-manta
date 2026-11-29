# Build process

How this project is built by a team of agents. The main session reads this; subagents do not need to.

## The team

| Role | Runs as | Model and effort | Does | Does not |
| --- | --- | --- | --- | --- |
| Orchestrator | The main session | Fable, high | Plans, briefs, integrates, commits, reviews key changes at each milestone, keeps the records | Write product code |
| Implementer | `implementer` subagent, one per task | Opus, high | Builds exactly one task and reports | Commit, review its own work, spawn agents |
| Reviewer | `reviewer` subagent, one per task | Opus, extra high (`xhigh`) | Checks one finished task by running it, returns a verdict | Edit files, spawn agents |

The subagent definitions are in `.claude/agents/`. Their model and effort come from the frontmatter there; do not override them when you spawn one. If the session was not started on Fable at high effort, say so in your first message and carry on.

## At the start of every session

1. Read `CLAUDE.md`, this file, `tasks/README.md` and `docs/decisions.md`.
2. Run `git status` and `git log --oneline -15`. Uncommitted changes from an interrupted task are reviewed or discarded before anything new starts; never build on top of them unreviewed.
3. Find the first task in `tasks/README.md` that is not `done`. That is where you continue. The files are the memory of this project: anything not written down is lost when the session ends or its context is compacted.

## The task loop

For each task, in the order given by its milestone file:

1. **Check it is ready.** Its dependencies are `done`. Read the task block and the documents it points to. If the task is wrong or stale given what earlier tasks produced, fix the task file first and note the change in `docs/decisions.md`.
2. **Mark it `in progress`** in `tasks/README.md`.
3. **Brief an implementer.** The subagent starts with no knowledge of this conversation, so the brief is everything it gets. Include:
   - the task block, verbatim;
   - what earlier tasks decided that this one depends on (names of modules, functions, file locations);
   - known traps;
   - the instruction to end with the report format in its definition.
4. **Read the report.** `blocked` or `partial` is information: answer the question, split the task, or re-brief. Do not pass a `partial` to review as if it were done.
5. **Brief a reviewer** with the task block and the implementer's full report. Add nothing that argues for the work.
6. **Act on the verdict.**
   - `APPROVE`: go to step 7.
   - `REQUEST_CHANGES`: send the findings to an implementer (continue the same one if you can, otherwise a new one with the task block, the findings, and the current state), then review again with a fresh reviewer. Up to five rounds (raised from three by the person on 2026-11-29).
   - After five rounds without approval, stop the loop and put what is still open into a new task with its own acceptance items, written into the milestone file and run through this same loop. Do not skip a step to get there: nothing is committed without a reviewer's approval, and a task is never marked done over an open blocker. Write the decision in `docs/decisions.md`.
7. **Integrate.** Run `npm run verify` yourself. If it passes, commit the task's changes with the message format below, push, and mark the task `done` in `tasks/README.md` with the commit hash. If it fails, that is a new round of step 6.
8. **Carry forward** anything the next tasks need into their briefs. Put lasting decisions in `docs/decisions.md`.

### Running tasks side by side

The default is one task at a time. Run tasks together only when all of these hold: each is marked `Parallel: yes`, their **Owns** paths do not overlap, none depends on another, and no more than three run at once. They share one working tree; do not use worktree isolation, because a worktree starts from the default branch and would not contain this session's earlier commits. When tasks ran side by side, review and commit each one separately, staging only its owned paths.

## Milestone gates

A milestone is finished when every task in it is `done`. Before starting the next one, the orchestrator does its own review:

1. **Read the key changes yourself.** Each milestone file ends with a **Gate** section naming the files and interfaces that the rest of the project will stand on. Read those diffs in full. You are checking design, not style: is this the interface the next milestones need, and does it hold to the rules in `CLAUDE.md`?
2. **Run everything.** `npm run verify`, `npm run e2e` once it exists, and the milestone's demo script from its Gate section, by hand.
3. **Check the whole against `docs/v0-scope.md`.** Has scope crept in? Is anything the acceptance scenarios need drifting out of reach?
4. **Fix what you find through the task loop.** Write a fix task into the milestone file, then implementer and reviewer as usual. The gate does not pass with a known blocker.
5. **Write the report** to `docs/reports/M<n>.md`: what was built, the evidence (commands and results, screenshots for UI), deviations from the plan and why, risks, and what the next milestone should watch for. Commit it.
6. **Tell the person.** Post the report as a comment on the pull request. Then continue to the next milestone without waiting, unless a stop condition below applies or the kickoff instruction named a milestone to stop after.

## Git and pull requests

- Work on the branch this session was given. Do not push to `main`, force-push, or rewrite pushed history.
- One commit per reviewed task: `[M2-T03] Short summary in the imperative`. Body: what and why in two or three lines, then `Reviewed-by: reviewer (round N)`. Follow any attribution lines the session's own instructions ask for.
- Record-keeping commits (status board, reports, decisions) use `[M2] docs: …` and need no review.
- After M0, open one draft pull request into `main` and keep it updated. Milestone reports go there as comments. The person merges; you do not.
- If the person merges and asks you to continue, start a branch from the new `main`.

## Stop and ask the person when

- a task cannot be done without something `docs/v0-scope.md` excludes, or without changing a rule in `CLAUDE.md`;
- you need a credential, a secret, or a network host the environment blocks (name the host and what needed it);
- a destructive git operation looks necessary;
- two tasks in the same milestone each exhausted five review rounds;
- the build environment itself is broken (installs fail, no browser for Playwright) and one attempt at a fix did not work.

Otherwise decide, write the decision down, and keep going. A reasonable choice recorded in `docs/decisions.md` is better than a stalled build. Things you would have asked about go in the milestone report under **Decisions I made for you**.

## Records you keep

| File | Holds | Updated |
| --- | --- | --- |
| `tasks/README.md` | Status of every task, with commit hashes | Every task |
| `tasks/M<n>-*.md` | The task definitions; change them when reality requires and say why | When they change |
| `docs/decisions.md` | Decisions and deviations, newest first | When made |
| `docs/reports/M<n>.md` | Milestone reports | Each gate |
| `CLAUDE.md` | The commands table and conventions | When they change |

## Things that have gone wrong on builds like this

- **A green `verify` taken as proof.** Tests can pass while the feature does not work in the browser. Gates run the demo script by hand for that reason.
- **The reviewer shown the implementer's reasoning.** Give the reviewer the task and the report, not your opinion of the work.
- **Briefs that assume context.** "Continue the canvas work" means nothing to a new agent. Paste the task block.
- **Scope arriving as helpfulness.** An implementer adds sign-in "because the settings page needed it". The reviewer checks for this; so do you at the gate.
- **Model IDs and library APIs written from memory.** They are frequently out of date. The task says to look them up; reviews check that someone did.
