# M7 · Finish

**Outcome:** the v0 harness passes every acceptance scenario, holds up when things go wrong, speaks plainly throughout, and is handed over with a report and a list of what comes next.

> **Carried forward from M0** (see `docs/decisions.md`, "Agent skills installed" and "Notes from the M0-T04 review"):
> - The kit lives in `apps/builder/src/stageshow/kit/` and must be used from a `"use client"` component. Scenes are built in the app, never inside `.claude/skills/stageshow/`, and nothing is installed there. Where the skill and this project's rules disagree, the rules win.
> - No other company's marks or interfaces: `kit/brands` is not in the copy, and `BrandMark` takes only this product's own artwork.
> - **Filming needs a decision before M7-T01 starts.** `film.mjs --gate` needs `playwright-core` and a Chrome, and writes `shots/` under the current directory. Lint allows Playwright only in two files, so the filming scripts cannot be copied beside the kit. Likely answer: run them from a scratch install outside the repository with `CHROME_PATH` at the pre-installed Chromium and `--out` outside the repository; settle it in the M7-T01 brief and record it.
> - An illustrative stage is decorative or labelled: hide it from assistive technology or give it `role="img"` with a label. The kit's `Button` is a non-focusable `role="button"`.
> - The skill's gold examples log `[stageshow]` warnings in development ("selection drift", "loop seam") even unmodified. The shared browser-test fixture fails on console errors only, so "no console warnings" needs its own check.
> - `stage.tsx`'s script and playback path, `Follow`, `Count` and `Swap`'s ref were changed to pass lint and have no test here; the first animated scene is their first real use. Compare against `.claude/skills/stageshow/kit/` if anything moves wrongly.
> - Decide whether `/dev/*` pages stay reachable in a production build.
> - **For M7-T03 (accessibility and language pass), left from the M0-T05 reviews** (`docs/decisions.md`, "Left from the M0-T05 reviews"): how a loading button's new label is announced; one rule for whether off controls stay in the tab order; a reason for every off control, not only the two buttons (guidelines section 10); reasons on touch screens, where the library turns tooltips off; the focus ring covering the red edge on a field with an error; the invisible "Working on it" label rendered inside every button; `--ui-warning-soft` not derived from `--ui-warning`; the tab focus ring 2px from the selection line; the Progress track at 0%. Test hardening from the same reviews: hydrate the server markup in the Switch and Select naming tests; short timeouts on the option-focus waits; tests beside `FieldFrame` and the two hooks; `contrast.test.ts` reading every definition of a token once a dark look exists.
> - **From M1-T13's reviews (the project API).** No cap on concurrent upload buffers: twenty parallel 10 MiB uploads raised server memory from 172 to 372 MB (same origin only); decide a cap. The build warns "Dynamic filesystem access causes tracing of the whole project" at the file store: harmless until someone sets `output: 'standalone'`; fix the trace before that, and before any keys file sits under `apps/builder`. A machine whose `localhost` resolves to `::1` only cannot reach the builder from command-line tools now that it listens on `127.0.0.1` (browsers are unaffected).

---

### M7-T01 · Home demo, empty states, pack cards
Owns: `apps/builder/src/stageshow/scenes/**`, their use in home, empty states and the pack cards
Depends on: M6
Parallel: yes
Read first: the installed Stageshow `SKILL.md` in full and the references it names for each step; `docs/ui-guidelines.md` (section 8)
Goal: The illustrative surfaces, built with the Stageshow skill and to its standard.
Deliver:
- The home-screen hero: an animated scene of the product's own loop (a brief typed, sections arriving on a canvas, a heading edited in place), in the builder's tokens, with a compact design for narrow screens and a poster frame for reduced motion.
- Stills for the empty project list and the empty canvas.
- A still per starter pack for the pack suggestion card.
- Follow the skill's workflow: plan, start from the closest gold example, build with the kit, rehearse. Keep `REHEARSAL.md` beside each scene.
Accept:
- The skill's filming check passes for the hero at its shown width and at phone width (`film.mjs --gate` ends with its pass line; attach the contact sheets).
- The hero shows this product, using its real names and tokens, and no other company's marks or app icons.
- With reduced motion the poster is shown and tells the story alone.
- The scenes add no layout shift to the home page and are lazy-loaded.
- A fresh-eye review as the skill's `references/review.md` describes is done by the reviewer, from the frames.
Not here: marketing pages.

### M7-T02 · Resilience
Owns: fixes across `apps/builder/src/**` and `packages/harness/src/**` as needed; `apps/builder/e2e/resilience/**`
Depends on: M6
Parallel: yes
Read first: `docs/v0-scope.md` (S7); `docs/harness.md` (Errors, Limits)
Goal: Nothing the owner or the network can do loses work or leaves a dead end.
Deliver: browser tests, and fixes for whatever they find, for: a wrong key; a rate limit with recovery; an overloaded service; a reply that fails validation repeatedly; Stop pressed at every stage of a build; a reload during a build, an edit and an export; the server restarted mid-run; a second tab; a full disk on save (simulated); a 40-page site; a 20,000-character brief; pasted HTML and script in every text field.
Accept:
- Each case has a passing test that ends with the project loadable, the history consistent and a plain message shown.
- Pasted markup is displayed as text or cleaned; a test proves no script from site content can run in the builder or in an export.
- No unhandled promise rejection or console error in any test.
Not here: new features.

### M7-T03 · Accessibility and language pass
Owns: fixes across `apps/builder/src/**`; `apps/builder/e2e/a11y/**`; `apps/builder/src/strings.test.ts`
Depends on: M6
Parallel: yes
Read first: `docs/ui-guidelines.md` (sections 9 to 11); `docs/v0-scope.md` (S8)
Goal: The builder itself is usable by anyone, and never speaks jargon.
Deliver:
- An automated accessibility scan of every screen and dialog in every main state, with fixes.
- A keyboard-only run of S1, S3, S5 and S6 as browser tests.
- A test that collects every user-visible string and fails on any word from the guideline's "Not" column outside Settings.
- A read-through of all copy for tone and consistency: one name for each thing, everywhere.
Accept:
- Zero violations in the scan. The four keyboard-only scenarios pass.
- The string test passes and runs in `verify`.
- A glossary of the product's terms is added to `docs/ui-guidelines.md`, and the interface matches it.
- Screenshots of every screen at both widths in the report: the final look.
Not here: redesign.

### M7-T04 · Acceptance, guide, final report
Owns: `apps/builder/e2e/acceptance/**`, `README.md`, `docs/next.md`, `docs/reports/final.md`
Depends on: M7-T01, M7-T02, M7-T03
Parallel: no
Read first: `docs/v0-scope.md` in full
Goal: Prove v0 is done, and make it easy to run and to continue.
Deliver:
- Scenarios S1 to S8 as one browser suite on the mock provider.
- *Live, if keys exist:* S1 to S4 by hand on each provider, with screenshots, tokens and time; the full eval suite on each.
- `README.md` rewritten for someone running the app: what it is, how to start it in three steps, how to add a key, what it can and cannot do yet.
- `docs/next.md`: the Stage 1 backlog drawn from `docs/product-spec.md`, ordered, with what v0 taught about each item, and the known weaknesses of v0 stated honestly.
- `docs/reports/final.md`: the targets in `docs/v0-scope.md` measured; evidence for each scenario; cost per site and per edit by provider; every deviation from the plan; every decision made on the person's behalf.
Accept:
- The acceptance suite passes from a fresh clone: `npm ci && npm run verify && npm run e2e`.
- The README's three steps work on a clean machine exactly as written (the reviewer follows them literally).
- The final report states plainly anything not verified, above all whether the live providers were exercised.
Not here: starting Stage 1.

---

## Gate M7: final

**Read yourself:** the final report against the repository. Every claim in it should be checkable; check five at random.

**Run:** from a fresh clone: install, verify, browser tests, mock evals; live evals if keys exist.

**Demo, by hand:** build a site for a business that is in none of the packs, edit it for fifteen minutes, check it, download both forms, and serve the HTML one. Do it once more on the other provider if keys exist.

**Then:** mark the pull request ready for review and post the final report. Stop there.
