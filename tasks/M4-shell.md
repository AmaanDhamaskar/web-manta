# M4 · Builder shell

**Outcome:** a person can open the app, describe a business, approve a plan and watch the site build on a canvas, on either provider or in demo mode.

Every task here is UI. Read `docs/ui-guidelines.md` in full and the installed Stageshow `references/craft.md` before starting; take and look at screenshots at 1440 and 390 before reporting. All browser tests run on the mock provider.

> **Carried forward from M0** (see `docs/decisions.md`: "The overlays, the workspace shell and how they behave", "Conventions in `src/ui`", "Left from the M0-T07 reviews"):
> - **Use `WorkspaceShell` from `@/ui`.** Regions are props (`topBar`, `chat`, `canvas`, `details`); `showDetails` says whether something is selected. From 1280px the columns sit beside the site, which keeps 62% of the width; below that they are layers over it, one at a time, and the site is inert while a layer is open.
> - **Decide these in M4, with the real editor:** column state is internal to the shell (add `open`/`onOpenChange` if the editor must hold it); the chat layer starts open on a phone and comes back as a layer when a window is narrowed; the details layer reopens when something is selected again below 1280px; Tab order at docked widths follows the DOM; a press outside a popover opened from a layer shuts both.
> - **Each region contains its content.** A region is its own stacking context and paint container, and the containing block for `position: fixed` content inside it, which is clipped to the region; in the site area such content scrolls away with the site, in a column it stays put. Anything the site area portals to `<body>`, or puts in the browser's top layer, is outside that and must manage its own stacking over the layers. Keep room for a focus ring on controls at a region's edge.
> - **Messages.** `useToast()` shows one message at a time and must never be the only way to do something. The provider is mounted by the shell, so screens outside it (home, settings) have none: move the one `ToastProvider` up to the builder's layout in M4-T01 and take it out of the shell, with tests.
> - **`Dialog`** closes when its main action runs and cannot say where focus goes if its opener is removed: a dialog holding a form that must check input before closing needs `open`/`onOpenChange` held by the caller, and an addition to the component if focus must go somewhere specific.
> - **Every new control is named in the server-rendered HTML** (a `useId` label id plus `aria-labelledby`, or a static `aria-label`) and gets a naming test; the no-script scan must stay clean. State and focus indicators are measured pairs in `contrast.test.ts`.
> - **Browser tests** take `test` and `expect` from `e2e/test.ts`; before a key is pressed inside a popup, wait for focus to be on the item. Use `localhost`, check port 3100 is free first, and check no server is left afterwards.
> - **Small things left from M0-T07's last review, to fix when M4 first touches the shell:** pin with a browser test that fixed content inside an open details layer stays inside it below 1280px; derive the docked stacking test's probe positions from the sample elements instead of copying them; move the two "pinned" sample elements on `/dev/ui/shell` so they cover no sample control; the workspace sample embedded in the `/dev/ui` gallery sizes its columns from the window, not its card, and looks squeezed (replace it with the link to the full page).
> - The preview must not load the builder's global styles (see the note in `tasks/M2-blocks.md`).
> - **From M1-T01's reviews.** A `Problem`'s `path` says where a mistake is and is not always a valid `Path` (it can be 256 steps long, or hold a key that does not belong in the site): show it, do not run it through `pathSchema`. Pass plain data to `validateSection`, `parseWith` and `parseSite`, never a draft or a reactive proxy: they hand back the object they were given. The two "fault in the builder" messages end with "Try again"; a fault in a block definition fails the same way every time, so decide what the person is offered there.
> - **From M1-T05's review.** A number field's editor turns `-0` into `0` before it builds an operation (the site model refuses `-0`, and a number input can show it as "0"). Paths given to `describeFieldAt` and `labelAlong` are ones `pathSchema` accepted.
> - **From M1-T10 and M1-T11.** The browser runs the same `applyTransaction` as the server and posts the input; the server stores what its own call returns. Sites, transactions and versions returned by the site model are never mutated (returned operations are copies, but a remembered check answer assumes a site object does not change). Undo and redo labels come from `historyCursor(log)` (`undo.label`, `redo.label`). An undo can be refused after a block changed (`cannot-undo`, with a message that says to keep working or bring back a saved version); show the message, do not hide the button for good. A site read with problems is shown and can be edited; show `checkInvariants`' problems with their own messages. On a damaged site where two parts share an id, an edit by id reaches the first of them (M1-T08 item 15 makes the messages say so).
> - **From M1-T04, M1-T14 and M1-T12 (the store and pictures).** Every project view and change result may carry `notices` (a change set aside after a crash, earlier changes that can no longer be undone, a history that is nearly full): show them once; they are not repeated. The picker for adding a picture lists `image/jpeg,image/png,image/webp,image/gif`, so a phone converts its own photo format when one is picked (HEIC is refused by the store). A picture's stored width and height are as Chromium shows it; use them to reserve space. A version's pictures cannot be read by hash after a history reset if neither the site nor the log names them: a version preview needs the version's id.
> - **From M1-T13 (the project API; `docs/architecture.md`, "The project API", has the address table, the statuses and the error shape).** Errors come as `{ error: { code, message, problems?, moreProblems?, refusal? } }`; show `message`, and for a refused change use `refusal.failed` to point at the operation. Send undo, redo, delete, restore and new-project with no body or with `application/json`; `fetch(url, { method: "POST", body: "" })` or a typeless `Blob` gets 415. Never add a query to a picture address (`?v=2` gets 400); pictures are cached for good by their hash. Upload a picture as the raw request body with `?name=`. Create a project by posting a name and a brief, never a site. A page opened at `http://127.0.0.1:3000` and one at `http://localhost:3000` are different origins: keep every link and fetch relative.
> - **From M1-T15's reviews.** A damaged project answers with the code `storage-failed` (status 503) but the words of a damaged site: do not offer "try again" from the code alone; show the message. When a version is brought back onto a site where pages share an id, the step the message names works in the order it is written (remove one and make the other the home page in one change): build the change in that order.
> - **From M1-T16's reviews: a damaged project (parts of the site sharing an id).** This can only come from a damaged project file, never from the builder itself. The check's messages are written to lead a person out when followed in the order listed; show them in that order, show a refusal's own words when a step is refused, and let the person go on to the next problem. Three things the model's words cannot fix and the editor must: (1) any control that acts on a part by its id ("make this the home page", clearing a detail to check, editing a section) reaches the first part that uses that id, so on a part the check says "can't be changed yet", turn such controls off and show the message; (2) a message can run long when many parts share an id (five are named, then "the rest the same way"; about 2,800 characters for seven copies of a page): show the first step and fold the rest; (3) four wording points the last review left in `packages/site-model/src/invariants.ts`, for whichever task next changes that file: a footer that shares the header's id and whose own fix goes by id is told to replace the header first, while the id's own advice says to replace the footer (both true; offer "or replace it with a new one" on the footer's message); the id advice for a header and footer picks which to replace only by whether each passes its block's rules (prefer the one whose own fix is a replacement, or that has any problem); a section that could not be checked because of a fault in the builder counts as not fitting there; and a test comment in `ops/shared-ids.test.ts` describes two copies where the test makes three. Also unchanged from before: `fact-repeated`'s "Clear all of them but one." and choosing a later copy as the home page can reach another copy than the one picked.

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
