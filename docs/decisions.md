# Decisions

Newest first. One entry per decision: what was chosen, why, and what it rules out. Agents add entries as they make choices the documents left open, and whenever they depart from a plan.

Format:

```
## YYYY-MM-DD · Title
Decided by: person | orchestrator | task id
Choice: …
Why: …
Rules out / revisit when: …
```

---

## 2026-11-29 · The person raised the round limit to five; only reviewed work is pushed
Decided by: person
Choice: Asked how to proceed with M0-T07 after three review rounds without approval, the person answered: "I'm hereby increasing the cap for implementation & review rounds from 3 to 5. If anything still persists beyond that, create a new task, but do not skip any crucial steps." Asked whether unreviewed work in progress should also be pushed as a safety net after a container restart, the person answered: "Only reviewed work is pushed".
What changed: `docs/process.md` now allows up to five rounds per task; after five without approval, what is still open becomes a new task that goes through the same loop, with no step skipped. The stop-and-ask condition reads "two tasks in the same milestone each exhausted five review rounds". Commits stay as they were: one per reviewed task.
Applies to: M0-T07 at once (round 4 next), and every later task.

## 2026-11-29 · Build stopped at M0-T07 to ask the person
Decided by: orchestrator
Choice: M0-T07 (overlays and the workspace shell) has had three review rounds without an approval. M0-T02 did the same earlier and was split. `docs/process.md` says to stop and ask the person when two tasks in one milestone each exhaust three rounds, so the build is stopped with M0-T07 uncommitted in the working tree and marked `blocked` on the board.
State of M0-T07: every acceptance item was verified by the third reviewer, as were the round-2 fixes. One major finding is open: in `apps/builder/src/ui/WorkspaceShell.tsx` the site region (`main`) does not start its own stacking context, so below 1280px a positioned element inside the site with a z-index above 20 would paint over an open chat or details layer, and above 10 over the press-catcher; the site being inert, a press there would land on whatever layer control is beneath. Nothing on the shell page does this today; the canvas M4 builds there very likely will. The reviewer tried the fix in a scratch copy: add `isolate` to that element's classes, after which the layer stays on top and its twelve press probes still pass. Four minor findings are also open: visibility is transitioned when a layer opens, so a Tab pressed in the same instant as the opening key loses focus; a mouse press that starts on the press-catcher and is released over the layer leaves focus on the page body; the state-matrix test reports its 409 skipped combinations as passed and skips 59 Escape cases that are possible but do nothing; one browser assertion would pass even if Tab did not move.
What each round found: round 1, three focus faults (focus reaching site controls hidden under a layer; focus lost when a message closed while another waited; a folding group clipping a focus ring). Round 2, two faults introduced by round 1's fixes (a touch press shutting a layer and also activating what was under it; focus dropping to the page body when the site became covered while holding focus). Round 3, the stacking fault above. Each round's findings were real, were fixed, and were pinned by tests that fail without the fix; none was found by the automated accessibility scan.
Why stop instead of deciding: the process reserves this decision for the person. The orchestrator's recommendation is one further narrow round on M0-T07 (the one-class fix, a browser test for it, the four minors) with a fresh reviewer, then the M0 gate.
Also for the person: the container restarted once during M0-T07's review. The uncommitted work survived, but a reclaimed container would have lost it. The process commits only reviewed work and the session may push to one branch only; the person can choose to allow marked work-in-progress commits.

## 2026-11-29 · Left from the M0-T05 reviews
Decided by: orchestrator
Choice: M0-T05 was approved in its third review round. Three reviewers raised points that are real but outside what the task asked for; they are assigned, not dropped.
- **Fixed in M0-T07** (it would trip over them): the `tailwind-classes.test.ts` scanner reading ordinary hyphenated words as class names and breaking on a `@plugin` line; the tab panel's outside focus ring being clipped inside a scrolling container.
- **For M7-T03, the accessibility and language pass** (listed in `tasks/M7-finish.md`): the announcement of a loading button's new label; one rule for off controls and the tab order; a reason for every off control (guidelines section 10), and reasons on touch screens, where Base UI turns tooltips off; the focus ring over a field's red error edge; the hidden "Working on it" label inside every button; `--ui-warning-soft` derived from a different amber than `--ui-warning`; the tab ring 2px from the selection line; and four pieces of test hardening.
- **Accepted as they are:** `--ui-line-strong` is `#7d7d82` everywhere, a little darker than first drawn, so the chosen option of a segmented control is marked at 3:1 or more. The Select's label is tied to its trigger through Base UI's convention that the label's id is the select's id plus `-label`; this is not documented, the library version is pinned exactly, and a unit test fails if an upgrade changes it. An arrow key sent in the same instant as the key that opens a list (under about 16 ms, faster than a person types) starts from the top of the list; this is the library's behaviour, and browser tests wait for the item's focus.
- **Not yet done:** `@axe-core/playwright` is not in the lint group that keeps Playwright imports to two files, so a spec could import the scanner directly instead of using the helper in `e2e/test.ts`. Review covers it until a tooling task next touches `eslint.config.mjs`.
Why: `docs/process.md` asks for a decision when a review asks for more than the task requires. After M0-T02, such points go to a named later task, not into the round in progress.
A note on the process: M0-T05 used all three of its review rounds and was approved in the third, so the loop ended inside its limit. The orchestrator reads "exhausted three review rounds" in `docs/process.md` as three rounds without an approval, which has happened once in M0 (M0-T02). This reading is stated in the M0 report for the person to correct if they meant otherwise.

## 2026-11-29 · Interface tokens, Tailwind CSS 4 bound to them, and how the builder's styles stay out of the preview
Decided by: M0-T05
Choice:
- **Files.** `apps/builder/src/ui/tokens.css` holds every `--ui-*` token and is the only file in the builder's interface with raw colours, sizes, radii, shadows and timings (light look on `:root`; a dark look later redefines the same variables under its own selector, for example `:root[data-look="dark"]`). `src/ui/stageshow-look.css` maps them onto the kit's `--ss-*` (unlayered, on `.ss-stage`, per the skill's `references/looks.md`; the kit's staged-framing shadows and placeholder inks stay the kit's). `src/ui/theme.css` binds Tailwind to the tokens. `src/app/globals.css` imports Tailwind, the three files and a few base rules, and is imported only by the root layout. `src/ui/token-discipline.test.ts` fails on a hex colour, a colour function, a pixel radius (Tailwind arbitrary values included) or Tailwind's static `rounded-full`/`rounded-none` in any file under `src/ui` or `src/app/dev/ui` other than `tokens.css`. `src/ui/tailwind-classes.test.ts` loads the real theme through Tailwind's design-system loader (`__unstable__loadDesignSystem`, the API Tailwind's editor tooling uses; recheck it on a Tailwind upgrade) and fails when a colour, radius, shadow, easing, font or animation class named in those files resolves to nothing (as `ease-out` did once the easing defaults were cleared). `src/ui/contrast.test.ts` measures every text, icon, edge, state and focus pair from the values in `tokens.css` and fails under 4.5:1 for text or 3:1 for anything else.
- **Tokens added beyond the table in `docs/ui-guidelines.md` section 2**, each needed by a control: `--ui-line-strong` #7d7d82 (an opaque edge a person must see: a field's edge, a switch that is off, the chosen option of a Segmented; 4.10:1 on the surface, 3.77:1 on the canvas, 3.53:1 on the well. It was #8a8a8f until the M0-T05 review, which measured only 2.96:1 on the well, under the 3:1 a state indicator needs), `--ui-accent-hover`, `--ui-on-accent`, `--ui-danger-hover`, `--ui-on-danger`, `--ui-fill`, `--ui-fill-hover`, `--ui-fill-press` (rest, hover and press fills), `--ui-focus`, `--ui-focus-width`, `--ui-focus-offset`, `--ui-type-small|body|large` with `-leading` (12/16, 13/18, 15/20), `--ui-icon-size` (16px), `--ui-shadow-thumb`, and motion: `--ui-ease-travel`, `--ui-ease-arrive` (the two curves of section 6), `--ui-duration-feedback` 120ms, `--ui-duration-fade` 160ms, `--ui-duration-move` 240ms.
- **Tailwind CSS 4.3.5** with `@tailwindcss/postcss` 4.3.5 and `postcss` 8.5.34, set up as the Tailwind documentation's Next.js guide says (`apps/builder/postcss.config.mjs`, `@import "tailwindcss"`). The theme is CSS-first: `@theme inline` in `theme.css`, so a utility reads the token itself (`bg-surface` is `background-color: var(--ui-surface)`) and a second look restyles every utility. Cleared with the documented `--name-*: initial`: colours, radii, shadows (box, inset, drop, text), font families, the type scale, easing curves and animations. So `bg-red-500`, `rounded-xl`, `shadow-lg` and `text-sm` do not exist (checked in the built CSS). Token utilities: `bg-canvas|surface|chrome|well|raised`, `border-line|line-faint|line-strong`, `text-fg-strong|fg|fg-faint`, `text-icon|icon-faint`, `bg-accent`, `text-accent-text`, `bg-accent-soft`, the status `-soft`/`-text` pairs, `bg-fill|fill-hover|fill-press`, `outline-focus`, `rounded-sm|md|lg|window|pill`, `h-control`, `h-row`, `size-icon`, `shadow-card|float|window|thumb`, `font-sans|mono`, `text-small|body|large`, `ease-travel|arrive`, `animate-fade-in|fade-out|rise-in`. The spacing scale, font weights, line heights, letter spacing and breakpoints stay Tailwind's.
- **Cascade layers.** `globals.css` declares `@layer theme, base, components, utilities, stageshow;` before anything else. The kit's CSS sits in `@layer stageshow`, and its host guards hand margins, padding, borders and box sizing back to the layers with `revert-layer`; with the kit's layer after `base`, Tailwind's reset never wins inside a stage. Checked: the built CSS keeps that order, the root layout's stylesheet loads first, and `/dev/stageshow` screenshots before and after Tailwind have the same geometry at 1440 and 390 wide (only the colours changed: the accent, the warm chrome and the canvas behind the page).
- **The preview route.** The owner's site must not get any of this. Today the root layout (`src/app/layout.tsx`) imports `globals.css`. When the preview route arrives, move the builder's pages under a route group with its own root layout, for example `src/app/(builder)/layout.tsx`, which imports `globals.css`, and give the preview `src/app/(preview)/preview/[projectId]/[pageId]/layout.tsx` its own `<html>` and `<body>` that do not import it. Next.js then loads no builder CSS on the preview. Nothing in `src/ui` reads `--site-*`, and no global selector in `globals.css` reaches beyond `body`.
Why: The task asks for one token file, a separate mapping and Tailwind bound to the tokens with its defaults gone, so a raw value cannot slip into a component unnoticed.
Rules out: raw values in components; `next/font/google` and any web font (the system stack is used); Tailwind's default palette and radius scale.

## 2026-11-29 · Base UI is the headless primitives library
Decided by: M0-T05
Choice: **`@base-ui/react` 1.9.0** (Base UI, from the team behind Radix, Floating UI and Material UI). Candidates compared from their current documentation and npm release history on this date:
- **Base UI 1.9.0:** unstyled; React 17 to 19; releases every month in 2026 (1.4 in April to 1.9 in October). Has every primitive both tasks need: Tooltip, Select, Switch, Tabs (with an indicator that exposes the active tab's position), RadioGroup and ToggleGroup, Field, Progress, Button (`focusableWhenDisabled`), and for M0-T07 Dialog and AlertDialog, Menu, Popover, Toast and Collapsible. States are data attributes, and enter and exit transitions are `data-starting-style` and `data-ending-style`, which suits CSS transitions and reduced motion. It ships its documentation for the installed version inside the package (`node_modules/@base-ui/react/docs/`), so agents read version-matched docs offline.
- **Radix UI (`radix-ui` 1.8.1):** covers the same ground, React 19 supported, still released. Not chosen: several of Radix's original authors now build Base UI, and Radix animates an exit only with keyframes (a CSS transition on exit needs `forceMount` and hand-written state), where Base UI's transition attributes let one CSS transition run both ways and stop midway.
- **React Aria Components 1.22.1:** the strongest accessibility and internationalisation, Toast included. Not chosen: its own press-event model and render-prop styling are a larger API than the builder needs, and a heavier bundle.
- **Headless UI 2.2.10:** no Tooltip and no Toast; last release April 2026. Ruled out.
- **Ark UI 5.40.1:** covers everything on state machines (Zag). Not chosen: more runtime per component and a smaller community.
What M0-T07 uses from it: **Dialog** `@base-ui/react/dialog` (traps focus and returns it to the opener; `@base-ui/react/alert-dialog` for confirmations before a large change); **Menu** `@base-ui/react/menu`; **Popover** `@base-ui/react/popover` (also for any hint a touch user must reach: Base UI turns tooltips off on touch devices); **Toast** `@base-ui/react/toast` (`Toast.Provider`, `useToastManager`, `Toast.Viewport`; mount the provider once in the workspace shell); **Panel** needs no primitive: a plain element on the tokens, with `@base-ui/react/collapsible` if its body collapses. Portalled popups sit above the page because the root layout wraps the app in an `isolate` element, as Base UI's quick start asks.
Why: one library that covers both tasks, unstyled, maintained, React 19, transition hooks that fit the motion rules.
Rules out: mixing in a second primitives library; building focus traps, roving focus or popup positioning by hand.

## 2026-11-29 · The accent is one blue, #2a5bd7
Decided by: M0-T05
Choice: `--ui-accent` **#2a5bd7**, `--ui-accent-hover` #2450c0, `--ui-accent-soft` rgb(42 91 215 / 10%), `--ui-accent-text` #1e48b0, text on the accent `--ui-on-accent` #ffffff. Measured (WCAG 2): accent on the surface (#ffffff) 5.87:1, on the canvas (#f6f5f4) 5.39:1, on the chrome (#fbfaf9) 5.63:1, on the well (#efeeec) 5.06:1; white on the accent 5.87:1, on the hover step 7.04:1; accent-text on accent-soft over the surface 6.99:1, on the surface 8.05:1. It is also the focus ring (5.87:1 on the surface, 5.39:1 on the canvas).
Why: Blue is the colour people already read as "the thing to press" in software, and a mid-dark, slightly muted blue reads as the tool's own colour rather than a brand, so it does not compete with the owner's colours on the canvas. Not purple (guidelines section 2). Its hue (223°) is far from the three status hues (green 142°, red 0°, amber 31°), so it is never mistaken for a status. It meets AA as text and as a fill under white text without a separate dark variant. The kit's own default blue (#3b82f6) fails AA under white text (3.68:1), so it was not taken.
Rules out: a second accent; purple; status colours used for anything but status.

## 2026-11-29 · No motion library yet: CSS transitions only
Decided by: M0-T05
Choice: The `motion` package is not added. Every movement in M0-T05 is a CSS transition or keyframe on the tokens' curves: the Segmented thumb and the tab line travel with `translate` and `width` from measured positions; a Button's label crossfades and its width eases (the width is written to the element, not to React state); popups fade, with a small scale only when motion is allowed; the Progress words fade, with a short rise only when motion is allowed. Under `prefers-reduced-motion` each of these drops its travel (`motion-reduce:` utilities): the thumb and the line are hidden and each option or tab marks itself with a fade, widths change at once, popups only fade. A browser test records every transition and animation while the parts are operated and fails on any property that moves or resizes (`apps/builder/e2e/ui.spec.ts`).
Why: None of these components mounts and unmounts content that needs presence animation, or moves layout that CSS cannot express. `docs/architecture.md` keeps `motion` for that; add it when a component needs it (the workspace panels in M0-T07, or sections arriving on the canvas).
Rules out: nothing; revisit in M0-T07.

## 2026-11-29 · Conventions in `src/ui`, and the disabled-with-a-reason pattern
Decided by: M0-T05
Choice:
- **Layout.** One component per file, PascalCase, named exports, a test beside each (`Button.tsx`, `Button.test.tsx`); `index.ts` re-exports them for `import { Button } from "@/ui"`. Shared class strings are in `classes.ts`: `focusRing` (2px `--ui-focus`, 2px clear, keyboard only), `boxFocusRing` (the same ring laid over the edge of a field or select, so edge and ring never run 2px apart), `insetFocusRing` (the ring drawn inside the control's box, for controls in a clipping container such as tabs in a scrolling tab list), `highlightedItem` (the item a list or menu popup points at, by keyboard or pointer: accent fill with white words, 5.87:1 against the popup; `Menu` in M0-T07 uses it too), `feedback` (colour and fill transitions in the feedback time, on the arrival curve), `trimToLetters` (`text-box: trim-both cap alphabetic`, to centre a label on its letters) and `iconSize`. Hooks that write measurements to elements are `use-label-swap.ts` (a width is written only while the transition runs, then removed, so text zoom never clips the label) and `use-selection-thumb.ts`. A Segmented's chosen option is marked by a raised thumb with an inset edge in `--ui-line-strong` (`chosenMark` in `Segmented.tsx`), the same when the control is off and under reduced motion. A field's error region is always rendered (empty, it cancels the column gap with a negative margin rather than `display: none`), so it stays in the accessibility tree and a new error is announced. `FieldFrame.tsx` holds the label, help and error shared by `Field` and `TextArea`. **A control's label association must be in the server-rendered HTML**, not only added after hydration: a person who arrives before hydration, or whose scripts fail to load, must still hear every control's name. Base UI ties a Switch to its `Field.Label`, and a Select trigger to its `Select.Label`, only in effects after hydration, so `src/ui` passes the association itself. `Switch` gives `Field.Label` an id from React's `useId` (stable between server and client; Base UI keeps an id it is given) and `aria-labelledby` with that id on `Switch.Root`. `Select` gives `Select.Root` an id from `useId` and `aria-labelledby={`${id}-label`}` on the trigger, because `Select.Label` takes its id from the Select's id (a Base UI convention, pinned by a test). After hydration Base UI points at the same id, so the name does not change and is not doubled. Native `<label htmlFor>` (Field, TextArea) and `aria-label` (IconButton, Segmented, Tabs) are already in the server HTML. `apps/builder/e2e/ui.spec.ts` scans `/dev/ui` with its scripts served empty (never hydrated) and must find no violations; M0-T07's components go through the same scan, and each new control gets a server-render naming test like those in `Switch.test.tsx` and `Select.test.tsx`.
- **Variants** are a prop with a lookup table of Tailwind classes (`variantClasses[variant]`), with a matching `data-variant` attribute for tests. Components take colours, radii, heights and shadows only through token utilities.
- **Disabled with a reason.** `Button` and `IconButton` take `disabledReason`. With it, the button gets Base UI's `disabled` plus `focusableWhenDisabled` (so `aria-disabled="true"`, no `disabled` attribute, still in the tab order, presses ignored), shows the reason in a Tooltip on hover and keyboard focus, and points `aria-describedby` at a hidden copy of the reason. `IconButton` cannot be turned off without a reason; `Button` keeps a plain `disabled` (the attribute) for the rare case. A loading `Button` is also `aria-disabled` and focusable, with `aria-busy`. Base UI turns tooltips off on touch devices, so on a phone the reason is read by screen readers but not shown; M0-T07 decides whether a tap on an off control opens a Popover with the reason.
- **Accessibility scan in browser tests.** `@axe-core/playwright` 4.14.1 (its peer is `playwright-core` >= 1.0.0; it resolves to the 1.63.0 already installed). `apps/builder/e2e/test.ts` exports `scanAccessibility(page, options)`, which returns axe's violations against the WCAG 2.0, 2.1 and 2.2 A and AA tags, and `describeViolations` for readable failures.
Why: M0-T07 builds on these; writing them down keeps the next components the same.

## 2026-11-29 · M0-T05 split into two tasks before it starts
Decided by: orchestrator
Choice: The last M0 task (tokens, Tailwind, sixteen components, the workspace shell and a gallery) is now two: **M0-T05 · UI tokens, Tailwind and form controls** and **M0-T07 · Overlays and the workspace shell**. Nothing is dropped; every Deliver and Accept item of the original is in one of the two.
Why: M0-T02 used all three review rounds. `docs/process.md` stops the build if a second task in the same milestone does the same. One review of sixteen components plus a shell is the likeliest place for that to happen; two smaller reviews each get their own rounds, and the token file and control conventions are settled and reviewed before the overlays are built on them.
Rules out: nothing. Costs one more implementer and reviewer cycle.

## 2026-11-29 · Notes from the M0-T04 review
Decided by: orchestrator
Choice:
- **The copied Stageshow kit is exempt from "one component per file".** It is third-party code kept close to its source so it can be updated (`apps/builder/src/stageshow/README.md`). The rule applies to this project's own components.
- **Third-party artwork inside the installed skill.** `.claude/skills/stageshow/` is committed exactly as installed, as the task asks, and it contains other companies' app icons and brand marks (`assets/app-icons.ts`, `kit/brands/`), which the skill's own `NOTICE.md` says are not covered by its MIT licence. None of it is under `apps/` or in anything the product ships. The repository is private today. **If the repository is ever made public, decide first whether to keep those files in it.** This is flagged for the person in the M0 report.
- **`/dev/*` pages are part of the production build** (static routes). Accepted for v0, which runs on the owner's machine; M7 decides whether they stay reachable in a production build.
- **Use `localhost`, not `127.0.0.1`, for the dev server.** Next.js 16 blocks its dev assets for other origins, so a page opened at `127.0.0.1:3000` fails to hydrate.
- **`docs/harness.md` no longer says to install the AI SDK skill;** it points to the installed copy and to the rule that the project's rules win.
- **After any browser-test run, check no Next.js server is left** (`pgrep -af next-server`). Outside CI, Playwright reuses a server already on port 3100, so a leftover one makes the tests run against an old build.

## 2026-11-28 · Agent skills installed; Stageshow kit copied into the app (M0-T04)
Decided by: M0-T04
Choice:
- **Installer:** `skills` 1.9.1 (the newest on this date), run from the repository root with `DISABLE_TELEMETRY=1 DO_NOT_TRACK=1`: `npx --yes skills@1.9.1 add benjitaylor/skills --skill stageshow --agent claude-code --copy -y` and `npx --yes skills@1.9.1 add vercel/ai --skill ai-sdk --agent claude-code --copy -y`. Only `stageshow` and `ai-sdk` are installed (`vercel/ai` offers 13 skills; the migration skill and the rest are not needed).
- **Where they landed:** `.claude/skills/stageshow/` (372 files, identical to the source folder) and `.claude/skills/ai-sdk/SKILL.md`, as copies, plus `skills-lock.json` at the root. Nothing else was written. Source commits, from the lock file: `benjitaylor/skills` `299140fafd08df55a9c234e610c3f64af3f45531` (Stageshow 1.1.1), `vercel/ai` `3435be9d27ae7f7f48b896151d0cf9a7f9e53b55`. The installed files are left exactly as installed (ESLint and Prettier ignore `.claude/`).
- **The kit** is copied to `apps/builder/src/stageshow/kit/` without `kit/brands/` (and nothing imports `assets/app-icons.ts`), with the skill's `LICENSE` and `NOTICE.md` beside it. It is held to the app's TypeScript and lint rules; the changes, the 10 lint disables added (each with its reason) and how to repeat the copy are in `apps/builder/src/stageshow/README.md`. `BrandMark` keeps only caller-supplied artwork. Parts that wrote refs during render now hold the value in state or write the ref after commit; `apps/builder/src/stageshow/kit-changes.test.tsx` pins the behaviour of the parts that hold the value in state (it passes against the unmodified kit too). The parts that now write a ref after commit (`stage.tsx`, `Follow`, `Count`, `Swap`'s ref) have no test in this repository; a reviewer compared them with the original kit frame by frame on nine of the skill's examples and found no difference beyond run-to-run noise.
- **Dependency:** `lucide-react` 1.83.0 (the skill's own playground pins 0.468.0; every icon the kit imports exists in 1.x, peer range includes React 19, no install warnings). The kit needs no motion library.
- **Provisional tokens:** `apps/builder/src/app/dev/stageshow/tokens.css` defines `--ui-*` values from `docs/ui-guidelines.md` section 2 and maps them onto the kit's `--ss-*`, scoped under the check page's root class. The accent is a neutral graphite placeholder; `--ss-accent-2` maps to the accent so the kit's default purple second stop never shows. M0-T05 replaces this file with the shared token file and chooses the accent.
Why: The task asks for both skills at project scope, committed, and for the kit to run in this app under its rules.
Watch for: the installed skills give agents instructions that clash with this project's rules. **Where a skill and this project's rules disagree, the project's rules win.** None of these was acted on. Each, with the rule it clashes with:
- `ai-sdk/SKILL.md`:
  - Install `ai` into "the target package" if it is missing, and provider packages (`@ai-sdk/openai`) and framework packages (`@ai-sdk/react`) when a task needs them. Here the AI SDK and provider SDKs are imported only under `packages/harness/src/providers/` (lint enforces it; "The AI SDK is imported only under `packages/harness/src/providers/`"), and a dependency is added only when the task needs it.
  - Use the SDK's agent abstraction (`ToolLoopAgent`) "rather than hand-rolling tool-calling loops", and infer the UI message type from the agent for `useChat`. Here the harness owns the run loop, validation and the repair loop (`docs/harness.md`, `guard.ts`; `docs/architecture.md`, Testing strategy), behind its own provider interface that the mock implements without the SDK.
  - Client-side use with `useChat` and `@ai-sdk/react`. Lint blocks every `@ai-sdk/*` import in the app; the app reaches a model only through `@builder/harness` and its API routes.
  - AI SDK DevTools, which records requests, responses, tool calls and token usage. Here runs are recorded only by the harness (`runs.jsonl`, `docs/harness.md`), and keys and raw provider text are never logged unscrubbed (CLAUDE.md rule 6).
  - The Vercel AI Gateway with `provider/model` strings and an `AI_GATEWAY_API_KEY`. Ruled out: providers are created with explicit keys and gateway-style strings are not used ("The AI SDK, behind our own interface").
  - Fetch the model list with `curl` from `ai-gateway.vercel.sh`. Model ids come from each provider's own models documentation and are recorded in this file (`docs/harness.md`), never from the gateway's list; no live call is made unless a task says so and `LIVE=1` is set. Reading the AI SDK's own documentation, online or in `node_modules/ai/docs/`, is fine and expected.
  - Recommend upgrading when the installed `ai` is a major version behind. Versions are pinned exactly and changed only by a task that owns the change.
  - The useful part: read the version-matched docs in `node_modules/ai/docs/` and never write SDK code from memory.
- `stageshow/SKILL.md` and its references:
  - Step 4: copy a gold example "to `examples/<yours>/` here", inside the installed skill folder, where its preview (`npm run dev`) films it; the Examples section says "run everything with `npm install` and `npm run dev`" there. That installs React 18, Vite, `playwright-core` and the optional `portless` (which serves `stageshow.localhost:1355`) into `.claude/skills/stageshow/`. Here the installed skill files are left exactly as installed, and scenes are built in the app (`apps/builder`), from the copied kit, filmed from the app's own pages.
  - `references/rehearse.md` says to run `npm run typecheck` from the skill folder. Here the check is the repository's `npm run verify`.
  - `references/brands.md` says a real company shown in a scene "carries its real mark from `kit/brands/`", and `references/kit.md` documents `BrandMark brand="…"` from that registry. This project does not ship those marks (`docs/ui-guidelines.md` section 8), and the copied kit no longer has them: use this product's own artwork, or no other company at all.
  - `references/products.md` and the product studies (Figma, Slack, Gmail and others) reproduce other companies' interfaces; `references/looks.md` and `craft.md` say to open a real product's public site or app and read its computed styles. Here only this product's own look and assets are used; borrow an interaction, never another product's identity.
  - Filming (`scripts/film.mjs --gate`, which `docs/ui-guidelines.md` section 8 requires before handing over an illustrative surface) needs `playwright-core` and a Chrome; `references/rehearse.md` says to copy `scripts/` beside the kit and `npm i -D playwright-core` (and `postcss`). That would add a Playwright import outside the two files allowed to have one, and `film.mjs` writes `shots/film.png` under the current directory by default (not ignored by git). How to film is decided before M7-T01: for example, run the scripts from a scratch install with `CHROME_PATH` at the pre-installed Chromium and an `--out` outside the repository.
Rules out: shipping `kit/brands` or `assets/app-icons.ts`; editing files under `.claude/skills/` by hand (update them with the installer).

## 2026-11-28 · Boundary guard conventions added by M0-T06
Decided by: orchestrator, on the implementer's and two reviewers' reports
Choice:
- **Shared test helpers live under `src/testing/**`** in a package and get the same import allowance as test files (`vitest`, the package's own `devDependencies`). In `blocks`, a `.ts` helper stays React-free and a `.tsx` helper may use React.
- **React libraries are recognised by name** (`react`, `react-dom`, `lucide-react`, `motion/react`, `@radix-ui/react-*`, `@testing-library/react` and the like) wherever React is banned. Known misses: React libraries whose names do not say so (`framer-motion`, `styled-components`, `@dnd-kit/*`). Review covers those.
- **React-free files in `blocks` import only `@builder/site-model`, `zod` and their own React-free files.**
- **Playwright is imported only by `apps/builder/playwright.config.ts` and `apps/builder/e2e/test.ts`.**
- **No lint rule about boundaries may be switched off by a comment.** A test lints every file through ESLint and fails on any suppressed `boundaries/*` report, any disable comment with no rule list, and any inline `eslint` configuration comment. Copied third-party code is held to this too.
- **No code file under a source folder may be ESLint-ignored;** a test fails on an ignore entry that covers one.
- **Scripts in `scripts/` may be TypeScript;** they are linted and typechecked through `tooling/tsconfig.json`.
- **Root scripts pass extra arguments through** to the workspace command.
Why: These close the gaps the third review of M0-T02 left. `docs/architecture.md`'s dependency table and testing strategy were brought into line with the lint table in the same commit.
Left as they are (minor, from the last review): the guard test names `vitest.config.mts` and `vitest.dom-setup.ts`, so renaming either needs that test updated; the git ignore check still reads a clone's own `.git/info/exclude`; the guard rejects any linted folder named `fixtures`, which M1-T01 narrows before it adds one.

## 2026-11-28 · Live checks are a separate command, never part of `verify`
Decided by: orchestrator (raised in the M0-T03 review)
Choice: `npm run test`, `npm run verify` and `npm run e2e` never call a live model, even when `LIVE=1` and keys are present. Live tests sit in their own files, outside the default test run, and are started only by an explicit command (`npm run test:live`, `npm run eval -- --provider anthropic|openai`), which still requires `LIVE=1`.
Why: The build environment exports `LIVE=1` and both live keys so the session can verify against the real services at the milestones that ask for it. If `LIVE=1` alone switched live tests on, every `verify` by every implementer and reviewer would spend the person's money and fail on a rate limit. `docs/architecture.md` already says live tests are "never in the default test run"; this makes that hold in a shell where `LIVE=1` is set.
Rules out: a test that checks `process.env.LIVE` inside the default run.

## 2026-11-28 · Continuous integration (M0-T03)
Decided by: orchestrator, on the implementer's and reviewer's reports
Choice: One workflow, `.github/workflows/ci.yml`, on pull requests and pushes to `main`: `npm ci`, `npm run verify`, install the Playwright browser from the app workspace's pinned version, `npm run e2e`; the browser-test report is uploaded when those tests fail. Actions are pinned by commit (`actions/checkout` v7.0.1, `actions/setup-node` v7.1.0, `actions/upload-artifact` v7.0.2). Read-only permissions, no secrets, no live calls.
Not yet proven: the workflow has not run on GitHub; it runs for the first time when the draft pull request opens at the M0 gate.
Left for later (written into the M6 task file): `--no` on the `npm exec` step, a step timeout on the browser tests, and a note that nothing updates the pinned commits.

## 2026-11-28 · M0-T02 split after three review rounds
Decided by: orchestrator
Choice: M0-T02 (tooling and verify) went through three review rounds without an approval. Its three acceptance items (`npm run verify` passes, a test proves the boundaries, `npm run e2e` passes) were verified by all three reviewers. The finding that held up the third round was against a requirement the orchestrator added during round 2: a test that fails when a boundary rule is switched off by a comment. Two comment forms ESLint honours get past that test. The task is split: M0-T02 keeps its original contract and the rulings that were verified; the comment guard's gap and the third review's minor findings become **M0-T06 · Boundary guard hardening**, which runs through the normal loop.
Why: `docs/process.md` asks for a decision after three rounds: split, change approach, or correct the acceptance items. The work is sound and each round fixed everything the round before found; what kept it open was scope the orchestrator added round by round as rulings on minor findings. Splitting puts that scope in a task with its own acceptance items instead of a fourth round with a moving target.
What the orchestrator does differently from here: a review finding that asks for something the task does not require goes into a follow-up task or the next task's brief, not into the round in progress. The lint boundaries are a guard-rail against accidents and well-meant shortcuts; review, not lint, covers deliberate evasion.
Known gap until M0-T06 lands: `/* eslint-disable --- reason */` (three dashes) and quoted rule names in a disable comment switch a boundary rule off without failing the guard test. No file in the repository uses either.
Rules out: marking M0-T06 optional. Gate M0 does not pass without it.

## 2026-11-28 · The AI SDK is imported only under `packages/harness/src/providers/`
Decided by: orchestrator (confirming the setup decision "The AI SDK, behind our own interface")
Choice: `ai`, `@ai-sdk/*`, `@anthropic-ai/*`, `openai` and `@openai/*` may be imported only by files under `packages/harness/src/providers/**`, and lint enforces it. The rest of `harness` (runs, transport, guard) talks to a provider through the harness's own provider interface, which the mock implements without the SDK. `docs/architecture.md`'s dependency table now says so.
Why: The table said `harness` "may import the AI SDK" without saying where; the decision record and rule 2 in `CLAUDE.md` are stricter. One place for SDK calls keeps a breaking SDK release, or a third provider, a change to one folder.
Revisit when: M3-T01 finds the provider interface cannot carry something the run loop needs (streaming tool calls, structured output) without leaking SDK types; then widen the interface, not the import rule.

## 2026-11-28 · Lint and test tooling choices (M0-T02)
Decided by: orchestrator, on the implementer's and three reviewers' reports
Choice:
- **ESLint 9.39.5, not 10.** `eslint-config-next` 16.4.6 depends on `eslint-plugin-react` 7.37.5, `eslint-plugin-jsx-a11y` 6.10.2 and `eslint-plugin-import` 2.32.0, whose newest releases accept ESLint 9 at most; ESLint 10 fails to install beside them. ESLint 9 is past end of life and prints one deprecation line on install. Keeping the React and accessibility rules matters more for this product than the newest linter. Move to 10 when those plugins accept it.
- **Pinned:** typescript-eslint 8.74.0, Prettier 3.10.1, Vitest 5.1.2, Vite 8.4.0, `@playwright/test` 1.63.0, jsdom 31.0.1, Testing Library (`react` 16.3.3, `dom` 10.4.2, `user-event` 14.6.13, `jest-dom` 8.0.0).
- **The boundary table** lives in `eslint.config.mjs` as one data table mirroring `docs/architecture.md`, enforced by a small local plugin in `tooling/boundaries/` (rules `boundaries/workspace-imports`, `boundaries/restricted-modules`, `boundaries/provider-sdk`) and proved by fixtures linted through ESLint's API. A later task adds a row or a fixture; it does not relax one.
- **React in `packages/blocks`:** only `.tsx` files and `src/components.ts` may use React or JSX. Every other `.ts` file is React-free and may not import those files. JSX counts as importing React wherever React is banned.
- **`site-model` imports `zod` and nothing else.** Test files in any package may also import `vitest` and that package's own `devDependencies`.
- **Ambient types:** `site-model` and `blocks` load none (`"types": []`; `blocks` keeps the DOM library). `harness`, `checks` and `exporter` load Node's. So `site-model` has no `crypto`, `structuredClone` or timers: ids and clocks are passed in or computed purely.
- **Tests:** one root Vitest config; packages run in Node except `blocks`, which runs in jsdom with the same Testing Library setup as the app (`vitest.dom-setup.ts`). Tests import Vitest's functions explicitly.
- **Browser tests** run against a production build on port 3100, headless Chromium, and every spec takes `test` and `expect` from `apps/builder/e2e/test.ts`, which fails a test on any console error or page error.
- **`verify`** is lint (ESLint, then a Prettier check) → typecheck → test → build. Hand-written documents and copied third-party files are not formatted.
- **Ignore lists are anchored.** `.gitignore`, ESLint and Prettier ignore build output only at its real locations, so a source folder named `build`, `out` or `dist` is never silently left out of commits or checks.
Why: Each was checked by running it; the reasons are in the M0 report.

## 2026-11-28 · M0-T02's owned paths widened to what tooling really touches
Decided by: orchestrator
Choice: M0-T02 also owns dev dependencies and test scripts in every `package.json`, the lockfile, `packages/*/tsconfig.json` (to keep Node and browser types out of the pure packages, a gap the M0-T01 review found), `scripts/eval.*`, the commands table in `CLAUDE.md`, and formatting-only changes Prettier makes. M0-T01's line now lists the two `blocks` entry-point files it had to create.
Why: The original lines named the config files but not the manifests and lockfile that installing a tool changes. The acceptance items are unchanged.
Rules out: nothing.

## 2026-11-28 · Keys file lives at the repository root; the app loads it explicitly
Decided by: orchestrator (found in M0-T01 review)
Choice: `.env.local` stays at the repository root, as `.env.example`, `docs/kickoff.md` and `docs/harness.md` say. Next.js loads env files only from the app folder (`apps/builder`), so the app will load the root files itself in `next.config.ts` with `@next/env`'s `loadEnvConfig`. This is written into M3-T06, the first task that reads a key in the app.
Why: One obvious place for a first-timer to put a key, next to the example file. Moving the example into `apps/builder` would bury it and change four documents.
Revisit when: never, unless the app stops being the only consumer of keys.

## 2026-11-28 · Workspace conventions from the scaffold (M0-T01)
Decided by: orchestrator, on the implementer's and reviewer's reports
Choice:
- **Pinned versions:** Next.js 16.4.6, React and React DOM 19.3.1, TypeScript 5.9.3, `@types/react` 19.3.3, `@types/react-dom` 19.3.0, `@types/node` 22.20.7. Node 22 (`.node-version`).
- **TypeScript 5.9.3, not the newest (7.0.2).** TypeScript 7 has no JavaScript compiler API, and typescript-eslint (8.74.0 today) supports `>=4.8.4 <6.1.0`. 6.0 changes defaults for no gain here. `create-next-app` 16.4.6 itself asks for `^5`.
- **Packages are consumed as TypeScript source.** Each package's `exports` points at `src/*.ts`; there is no per-package build. Next.js compiles them with the app (`transpilePackages`), Vitest reads them directly. Plain `node` cannot run them (extensionless relative imports), so any script that imports a package runs through a TypeScript runner.
- **`@builder/blocks` has no root entry.** Only `./definitions` (no React) and `./components`. Nothing can pull React in by importing the package root.
- **Workspace links use `"*"`;** every registry dependency is exact. `blocks` declares React as an exact peer (`19.3.1`), so a React upgrade bumps the app and `blocks` together.
- **Cache Components is off** (Next.js's newer opt-in caching model, which `create-next-app` now offers by default). v0 is a single-user editor that reads project files on every request; the model would add build errors for uncached reads and no benefit.
- **`agentRules: false`** in `next.config.ts`. Next.js 16.4's `next dev` otherwise writes an `AGENTS.md` into the app. The root `CLAUDE.md` is the only agent instruction file.
- **`npm run typecheck`** runs `next typegen` before `tsc` in the app, so it passes on a clean clone with no prior build.
Why: These are what the next tasks stand on; the reviewer confirmed each by running it.
Revisit when: typescript-eslint supports TypeScript 7; then move the pin.

## 2026-11-28 · Playwright is pinned to the version the build environment ships
Decided by: orchestrator
Choice: `@playwright/test` is pinned to 1.63.0, not the newest release (1.65.1 on this date). M0-T02's task text now says so.
Why: The cloud build environment has Playwright 1.63.0 and its matching Chromium (build 1243) pre-installed under `/opt/pw-browsers`, and a different Playwright version does not find that browser. Pinning the same version means browser tests run in the build session with no download, and CI installs the same browser with `npx playwright install`.
Revisit when: the environment's pre-installed Playwright changes; move the pin with it.

## 2026-11-28 · `.npmrc` with `save-exact=true` added to M0-T01
Decided by: orchestrator
Choice: M0-T01 also owns a root `.npmrc` containing `save-exact=true`.
Why: Every task is told to pin exact versions. Making npm do it by default removes a mistake forty later tasks could each make.
Rules out: nothing.

## 2026-11-28 · M0 preflight: environment confirmed
Decided by: orchestrator
Choice: Proceed with M0. The session runs on Fable at high effort. Node 22.23.5 and npm 10.9.9 are present; Playwright launches Chromium; the npm registry, `benji.org`, `skills.sh`, `nextjs.org` and `git` access to the public `benjitaylor/skills` and `vercel/ai` repositories all work. `LIVE=1` and live keys are set in the environment; nothing in M0 uses them.
Why: `tasks/M0-foundation.md` asks for this check before T01.
Note: browser access to `github.com` pages and `api.github.com` for other repositories is refused by the session proxy (403); `git` and `raw.githubusercontent.com` work. Tasks that read another repository use those.

## 2026-11-28 · Live test keys use their own variable names
Decided by: setup
Choice: Live evals and smoke tests read `LIVE_ANTHROPIC_API_KEY` and `LIVE_OPENAI_API_KEY`, and only when `LIVE=1`. The app itself reads the standard `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` from `.env.local`.
Why: Inside a Claude Code session, an `ANTHROPIC_API_KEY` in the environment may be picked up by Claude Code itself. Separate names keep the build session's own authentication untouched and make live calls an explicit choice.
Revisit when: never, unless Claude Code's behaviour changes.

## 2026-11-28 · One task at a time, one working tree, orchestrator commits
Decided by: setup
Choice: Tasks run in sequence by default. Tasks marked parallel may run together in the same working tree with separate owned paths. No worktree isolation. Subagents never commit; the orchestrator commits each task after review.
Why: A subagent worktree is created from the default branch, and a cloud session normally cannot push to the default branch, so a worktree would not contain the session's earlier work. One commit per reviewed task keeps history readable and makes "committed" mean "reviewed".
Rules out: large fan-out. Revisit if the build is too slow and the default branch can be kept current.

## 2026-11-28 · Stageshow is the house style and a tool, not a component library
Decided by: person (follow Stageshow for the UI), setup (how)
Choice: The builder's interface adopts Stageshow's craft and motion rules, adapted in `docs/ui-guidelines.md`, with tokens that map onto the kit's. The skill itself builds the illustrative surfaces: home demo, empty states, pack cards.
Why: Stageshow is a skill for illustrative product UI. Its kit is built for staged scenes, not for forms, dialogs and editors, so the working interface needs real components that follow its rules.
Rules out: building the editor out of kit parts. The skill's bundled third-party app icons and brand marks are not shipped.

## 2026-11-28 · Icons: Lucide
Decided by: setup
Choice: Lucide, one size and stroke throughout.
Why: The Stageshow kit already depends on it, so scenes and the app share one icon family. Stageshow asks that an icon set be chosen on purpose; this is the purpose.

## 2026-11-28 · The preview is an iframe with a message bridge
Decided by: setup
Choice: Each artboard is a frame onto the app's own preview route. The editor and the preview talk only by validated `postMessage`.
Why: Real responsive behaviour at each width; site CSS and builder CSS cannot collide; the preview can be sandboxed later for custom AI-written blocks without changing the editor.
Rules out: reaching into the preview's DOM from the editor.

## 2026-11-28 · The server holds the project, in files
Decided by: setup
Choice: A `ProjectStore` interface with a file implementation under `.data/`. The editor keeps an optimistic working copy.
Why: No database to run in v0; exports and rendered checks run on the server and need the model there; the interface lets a database replace the files in Stage 1.
Rules out: multi-user use, serverless deployment of v0.

## 2026-11-28 · Site blocks use plain CSS over token variables
Decided by: setup
Choice: Blocks are styled with plain CSS, classes prefixed `sb-`, reading only `--site-*` variables. The builder's own chrome uses Tailwind. Exports include a Tailwind theme file for people who want one.
Why: The same components and CSS render in the preview and in both exports. The HTML export needs no build step at request time. Exported code has no styling toolchain to maintain. This departs from the product spec's "Tailwind with the brand tokens as its theme", and a suggestion to change that line is on the spec.
Revisit when: developers receiving exports ask for utility classes.

## 2026-11-28 · The AI SDK, behind our own interface
Decided by: setup
Choice: Vercel AI SDK with the Anthropic and OpenAI provider packages, imported only inside `packages/harness/src/providers`. Providers are created with explicit keys; the gateway-style `provider/model` strings are not used.
Why: One streaming, tool-calling and structured-output surface across providers, maintained by others. Keeping it behind `harness` means the app is not tied to the SDK either.
Rules out: provider-specific features without a fallback.

## 2026-11-28 · Next.js, npm workspaces, five packages
Decided by: person (Next.js), setup (the rest)
Choice: One Next.js app (`apps/builder`) and five packages (`site-model`, `blocks`, `harness`, `checks`, `exporter`) in an npm workspace, with import boundaries enforced by lint.
Why: The boundaries are the architecture: a pure model, portable blocks, a provider-free app. Packages make them enforceable and let tasks own separate paths. npm is preinstalled in cloud sessions and has the fewest proxy problems.

## 2026-11-28 · The site model is the source of truth
Decided by: person (accepted from the product spec)
Choice: A typed tree changed only by validated, invertible operations. The AI emits operations. A project edited by a developer after export is "ejected" and does not round-trip in v0.
Why: Local edits, undo, brand enforcement, streaming builds and clean exports all follow from it. Free-form generation is why other tools regenerate whole screens for small changes.
Rules out: the AI writing arbitrary code into a site. Custom AI-written blocks arrive later, inside the block contract.

## 2026-11-28 · v0 is the harness only
Decided by: person
Choice: No sign-in, accounts, billing, hosting, domains, collaboration or working back ends in v0. One person, one machine, their own API keys for Anthropic or OpenAI.
Why: Prove the core loop before anything that depends on it.
