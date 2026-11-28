# M4 · Builder shell

**Outcome:** a person can open the app, describe a business, approve a plan and watch the site build on a canvas, on either provider or in demo mode.

Every task here is UI. Read `docs/ui-guidelines.md` in full and the installed Stageshow `references/craft.md` before starting; take and look at screenshots at 1440 and 390 before reporting. All browser tests run on the mock provider.

---

### M4-T01 · Editor store, API client, home
Owns: `apps/builder/src/editor/store/**`, `apps/builder/src/editor/api/**`, `apps/builder/src/app/page.tsx`, `apps/builder/src/app/(home)/**`, `apps/builder/src/app/project/[projectId]/layout.tsx`
Depends on: M3, M0-T05
Parallel: no
Read first: `docs/architecture.md` (State and persistence); `docs/ui-guidelines.md`
Goal: The editor's state and its link to the server, and the first screen.
Deliver:
- A typed API client for the project and run routes, including a reader for the run event stream.
- The editor store: working copy of the site, optimistic transactions with rollback, history cursor, selection, panel state, run state.
- Home: a brief box as the main thing on the page ("Describe your business…"), recent projects below, delete with confirmation, the empty state. A quiet note when in demo mode, linking to Settings.
- Second-tab detection for a project, read-only with an explanation.
Accept:
- Store tests: an optimistic transaction rolls back when the server rejects it; undo and redo keep the cursor right; run events applied in order produce the same site as the server's.
- Playwright: create a project from the home screen, see it listed, delete it.
- Screenshots of home (empty, with projects, demo mode) at both widths in the report.
- No string on the page is in the "Not" column of the guidelines.
Not here: the workspace contents; the brief conversation.

### M4-T02 · Settings
Owns: `apps/builder/src/editor/settings/**`, `apps/builder/src/app/settings/**`
Depends on: M4-T01
Parallel: yes
Read first: `docs/harness.md` (Roles and defaults, Keys); `docs/ui-guidelines.md` (Plain language)
Goal: Connect an AI service without needing to know what an API is.
Deliver:
- "AI service": choose one; paste a key with a short, plain explanation of what a key is and a link to where to get one; **Test** with a clear result; remove. Keys entered here stay in the browser and are sent only to this app.
- If a key comes from the environment, say "Connected by your computer's settings" and do not show it.
- "Quality and speed": a simple choice that maps to model tiers. An **Advanced** disclosure lists the actual models per role.
- "Usage": totals for the current project from the usage route.
Accept:
- Playwright on the mock: enter a key, test it (mock success and mock `bad-key`), switch service, reload and find the choice kept.
- The key field is a password field, is never rendered back in full, and never appears in a URL, the DOM outside the field, or the console.
- Provider and model names appear only on this screen.
- Screenshots at both widths.
Not here: accounts, billing.

### M4-T03 · Brief and sitemap approval
Owns: `apps/builder/src/editor/brief/**`, `apps/builder/src/app/project/[projectId]/start/**`
Depends on: M4-T01
Parallel: yes
Read first: `docs/v0-scope.md` (Brief, S1); `docs/harness.md` (Run kinds)
Goal: From one sentence to an approved plan.
Deliver:
- The interview as a short conversation: each question skippable, a visible "Skip the questions and build" at every step, quick-pick answers where the run offers options.
- A starter-pack suggestion when the brief matches one, shown as a card the owner can accept or decline.
- The plan: pages as a list, each with its sections outlined in plain words. Add, remove, rename and reorder pages; remove and reorder sections. One primary button: **Build my site**.
- The proposed look (from the brand run) shown as a small swatch-and-type card with "Try another".
Accept:
- Playwright (S1, first half): type the bakery brief, skip one question and answer one, change the plan (remove a page, reorder two), press Build.
- The plan screen works by keyboard alone, including reordering.
- A run error at any step shows the plain message and a way forward, and loses nothing typed.
- Screenshots of each step at both widths.
Not here: the canvas; the build itself.

### M4-T04 · Canvas and streaming build
Owns: `apps/builder/src/editor/canvas/**`, `apps/builder/src/app/project/[projectId]/page.tsx`
Depends on: M4-T01, M2-T05
Parallel: yes
Read first: `docs/architecture.md` (Rendering and the canvas); `docs/ui-guidelines.md` (Motion, The workspace)
Goal: The site, live, at desktop and phone widths, taking shape as it is built.
Deliver:
- The canvas: the current page as two artboards (1440 and 390 wide) scaled to fit, each a `PreviewFrame`; zoom and fit; pan.
- The top bar: site name, page switcher, undo and redo (wired to the store), placeholders for Check and Download.
- A layers list of the page's sections by their plain names.
- The build: sections arrive on the canvas in place, at their height, as operations stream in; a worded status of what is being made; **Stop**. The canvas is read-only while building.
Accept:
- Playwright (S1, second half): a mock build streams, every page renders at both widths, Stop half-way leaves a usable site, and one Undo removes the whole build.
- No layout jump on arrival: a test records section positions and finds each new section appears below the existing ones without moving those above.
- With reduced motion, sections appear with a fade and no travel.
- A 20-page fixture site switches pages in under 300ms on the build machine.
- A short screen recording or filmed frames of a build in the report, and screenshots at both widths.
Not here: selection, editing, the inspector.

### M4-T05 · Chat panel
Owns: `apps/builder/src/editor/chat/**`
Depends on: M4-T01
Parallel: yes
Read first: `docs/harness.md` (RunEvent, Errors); `docs/ui-guidelines.md` (Plain language, Motion)
Goal: The conversation: what was asked, what the AI is doing, what changed.
Deliver:
- The thread: the owner's messages, the AI's words as they stream, status lines, and for each change a one or two sentence summary with **Undo** beside it.
- The input, whose placeholder says what it will act on (whole site for now; selection arrives in M5).
- Errors rendered from `PlainError` with their offered action.
- Questions from a run rendered as quick replies.
- The thread persists per project.
Accept:
- Playwright: send a site-wide request on the mock; see status, summary and Undo; press Undo and see the site return.
- Each error kind renders its message and action (a story page under `/dev/chat` shows them all; screenshots in the report).
- Streaming text does not reflow what is above it; the panel keeps its scroll position unless the person is at the bottom.
- The thread is readable by a screen reader as it updates (a polite live region, tested).
Not here: scoped edits.

---

## Gate M4

**Read yourself:** the editor store; the run stream reader; `PreviewFrame` use in the canvas; how a build's transaction reaches both the server and the working copy.

**Run:** `npm run verify`; `npm run e2e`.

**Demo, by hand, on the mock and then on each live provider if keys exist:** scenario S1 from a fresh data directory, and S4. Then try to break it: reload during the build, press Stop at once, submit an empty brief, paste a 5,000-word brief.

**Check:** read every visible string on every screen against the plain-language table. Compare the screens with `docs/ui-guidelines.md` sections 1 to 7 and write down the three largest gaps; fix them through tasks before moving on.
