# M6 · Checks and export

**Outcome:** the owner can find and fix problems before they matter, and download a site that works on its own.

> **Carried forward from M0** (see `docs/decisions.md`):
> - The architecture lets `exporter` import model checks only, but `@builder/checks` has one entry point, so lint cannot tell model checks from rendered checks. Give `checks` a `./model` entry (pure) beside the rendered one and add the row to the boundary table in `eslint.config.mjs`, with fixtures.
> - CI (`.github/workflows/ci.yml`, M0-T03) runs `verify` and `e2e`. The task that adds the slow export tests extends that workflow and, while there, makes three small fixes the M0-T03 review left: add `--no` to the `npm exec … playwright install` step so a missing binary fails instead of downloading the newest Playwright; give the browser-test step its own `timeout-minutes` so a hang still uploads the report; check every `with:` input against the action's `action.yml` by hand, because the workflow checker does not.
> - A source folder may be named `build`, `out` or `dist`; ignore lists are anchored to real output locations and a tooling test keeps them so.
> - **From M1-T06's reviews.** Missing picture descriptions (scenario S5) are found with `describeFields`, `getAtPath` and `isMissingDescription` (or M1-T03's walker); a decorative picture is not reported. Web addresses may hold a loopback or private network host (`https://127.0.0.1`, `https://192.168.0.1`, `https://[::1]`), which on a public site sends a visitor to their own machine: report them in a check. A port written with leading zeros (`https://example.com:00000`) is accepted and read by a browser as port 0. A starting link an owner never changed (see the M2 note) is worth a check too. Exports pass every `href` through `isSafeLinkAddress` and escape attribute values.
> - **From M2-T09's review.** The exporter renders pages through `PageRenderer`, which chooses each page's one `h1`; calling `SectionRenderer` or a block's `render` directly defaults to level 2 and the page loses its `h1`. The site model has no contrast rule on a brand's colours: a brand whose text and background are closer than 4.5:1 is accepted, and the hero's words over a picture then keep only that contrast; the checks should say so to the owner. An export draws the browser's broken-picture mark for a picture whose file is missing, so the exporter must ship every file or leave the picture out. The `css` tag keeps developer comments in a block's stylesheet, so an exported stylesheet would carry them: strip comments on export, or say why they may stay.
> - **From M1-T03's reviews.** Use `walkSite`/`walkSection` to find every link, picture, address and formatted text (never guess at shapes), `checkInvariants` for broken links and missing pictures, and `contrastRatio`/`passesAA` for colours. Not checked by the site model and left to the checks here: a link to a hidden section, and links inside formatted text (M2 defines how they are read).
> - **From M1-T12 (pictures).** Pictures are stored byte for byte as uploaded and exports ship them as stored, so an exported site carries whatever a person's files hold, including where a photo was taken. Decide in this milestone whether export removes that data or tells the owner plainly before export; record the decision. Stored files may have bytes after the picture's end (kept, harmless when served as a picture); an export serves them with their stored type. Read a picture's file through the store's `readPicture`; a picture whose file is missing reads as damaged and must be reported as a check, not crash an export.
> - **From M1-T13 and M1-T15 (the server listens on this computer only).** A preview server for an exported site binds `127.0.0.1` explicitly (`serve -l tcp://127.0.0.1:<port>`, `python3 -m http.server --bind 127.0.0.1`): such servers listen on every interface by default and, started from the repository root, would serve the data folder with every site. Exported sites that carry a `package.json` are written under the root data folder (`.data`), which `apps/builder/src/server/listen.test.ts` does not walk; anywhere else in the repository, including a `BUILDER_DATA_DIR` set to another folder inside it, their manifests fail that test with the wrong advice. A template `package.json` for exported sites (`next dev`, `next start`) is someone else's deployment: do not list it as the builder's; keep it out of the walk (under `.data`) or give the test a label for it, with the reason in `docs/decisions.md`. Three small points left in that test by its last review, for whichever task next edits it: a test that the real check passes on the walk's problems (a linked folder under a temporary root); two untested text rules (the `--` word; the two-word ending `--hostname 127.0.0.1`); the expansion check's message names the word that tripped it, and `2>&1` is not a part separator. Its advice should say which label another kind of server takes (the Stageshow skill's Vite `dev` is listed as starting no server).
> - **From M2-T15 (a picture whose file fails to load, in a downloaded site).** M2-T15 gave the builder its own words for a picture whose file did not load and left export markup as it was: the browser's own broken picture. Beside the hero's words that is a broken-picture mark with the description as text in the picture's box; behind the words, a mark in the corner with the description unseen; for the header's logo, an empty box with a mark. Decide what a downloaded site shows instead (the checks should already have told the owner that a file is missing before they download), and test it in a browser for both downloads.
> - **From M2-T08's review.** `pictureSource` (`packages/blocks`) hands on whatever the caller's `pictureAddress` returns as a picture's `src`, unchecked. The exporter's `pictureAddress` returns only the relative address of a file the export itself wrote; test that. Formatted text (`primitives/rich-text.ts`) reads links as CommonMark does for balanced brackets and the `<address>` form, never writes an address with whitespace, and shows a link with no visible words as text; its worst-case time grows with the square of the text's length (72 ms at the 5,000-character limit), which matters only if that limit rises.
> - **From M2-T21's review.** A check for formatted text that holds what looks like a link and is not one (brackets and an address shown as text because the address holds whitespace, visible or not): tell the owner which text and why. And, when `apps/builder/src/server/images/read-header.test.ts` is next touched: its random test ("never throws, whatever the bytes") uses `(state * 1103515245 + 12345) & 0x7fffffff` in JavaScript numbers, which loses precision past 2^53 and repeats after 10,466 values; use a 32-bit integer generator and count the distinct inputs.

---

### M6-T01 · Model checks and fixes
Owns: `packages/checks/src/model/**`, `packages/checks/src/types.ts`, `packages/checks/src/index.ts`
Depends on: M2
Parallel: yes
Read first: `docs/architecture.md` (Checks); `docs/product-spec.md` (component 9)
Goal: Instant checks on the site model, each with a plain explanation and, where certain, a fix.
Deliver:
- The `Issue` type: id, severity (`must fix`, `should fix`, `good to know`), node reference, a title and explanation in plain language, and an optional fix as operations.
- Checks: picture with no description; heading order; text and button contrast from the brand; links to nothing; empty required content; unconfirmed facts; a page with no title or description; a form with no destination; a booking section with no provider address; duplicate page titles.
- Fixes where the right answer is certain (contrast: nearest passing colour; heading order: corrected levels). Never a "fix" that invents content.
Accept:
- For each check: a fixture site with the fault seeded is caught, and a clean site passes.
- Each fix, applied, clears its issue and passes the invariants.
- Running all checks on the 20-page fixture takes under 50ms.
- Every title and explanation is free of the guideline's "Not" words (a test).
Not here: anything that needs a browser.

### M6-T02 · Rendered checks
Owns: `packages/checks/src/rendered/**`, `apps/builder/src/app/api/projects/[projectId]/check/**`
Depends on: M6-T01, M2-T05
Parallel: yes
Read first: `docs/architecture.md` (Checks)
Goal: Check what the browser actually draws.
Deliver:
- A server-side runner that opens each page's export-mode render at 390 and 1440 wide in a headless browser and reports: automated accessibility violations (mapped to `Issue`s with plain wording, not rule ids), horizontal overflow, tap targets under 24 by 24 CSS pixels, body text under 16px on the phone width, images that failed to load.
- Each issue mapped back to a node id.
- A route that runs the check and streams progress page by page.
Accept:
- Fixture pages with each fault seeded are caught at the right width and mapped to the right node.
- The three pack fixture sites report nothing at `must fix`.
- A five-page site checks in under 30 seconds on the build machine.
- If no browser can be launched, the route answers with a plain message and the model checks still work.
Not here: performance budgets, SEO scoring.

### M6-T03 · Check panel
Owns: `apps/builder/src/editor/check/**`
Depends on: M6-T01, M6-T02, M5
Parallel: no
Read first: `docs/ui-guidelines.md`; `docs/v0-scope.md` (S5)
Goal: Problems the owner can understand, find and fix.
Deliver:
- **Check my site** in the top bar; a count beside it from the instant checks, updated after every change.
- A panel listing issues by page, most serious first; selecting one selects and scrolls to the element on the canvas, with a marker there.
- **Fix it** for issues with a fix; for the rest, a link straight into the right field (the description field for a picture).
- A calm all-clear state.
Accept:
- Playwright (S5): a site seeded with a missing description and a low-contrast colour shows both; one click fixes the contrast; typing a description clears the other; the count reaches zero.
- Markers stay attached to their elements through zoom and scroll.
- The panel never shows a rule id, a WCAG number in the title, or a selector. A "Why this matters" line may mention accessibility in plain words.
- Screenshots at both widths, with issues and all clear.
From M2-T22's review: a problem inside a link names only the inner field ("The section at the top of every page has a problem. “Link text” looks empty …"), the same words for each of up to eight menu links and the button; it was already so for "is empty" and "is too long". The problem carries the field's path (`["menu", 0, "label"]`): the panel uses it to take the owner to that link, and says which link in its own words.
Not here: scheduled re-checks; an accessibility statement.

### M6-T04 · Export: static HTML and brand files
Owns: `packages/exporter/src/html/**`, `packages/exporter/src/brand/**`, `packages/exporter/src/notes.ts`, `packages/exporter/src/zip.ts`, `packages/exporter/src/index.ts`
Depends on: M2, M6-T01
Parallel: yes
Read first: `docs/architecture.md` (Export); `docs/product-spec.md` (component 11)
Goal: A folder of files that is the site, with nothing of the builder in it.
Deliver:
- One HTML file per page with correct titles, descriptions, language, Open Graph tags, structured data from the blocks, and relative links; one stylesheet built from the brand variables and only the blocks used; images and fonts copied; `sitemap.xml` and `robots.txt`.
- Brand files: `DESIGN.md`, `tokens.css`, a Tailwind theme file, design-token JSON.
- `EXPORT-NOTES.md`: in plain language, anything that needs a service and how to set it, and any unconfirmed facts still present.
- A zip builder.
Accept:
- For each pack fixture: unzip, serve with a plain static server, and a Playwright test visits every page and finds no failed request, no console error, and no `data-node-id`, `data-field`, bridge script or `--ui-` variable.
- Screenshots of the served home page and the builder's preview of it at 1440 and 390 match within a small pixel tolerance.
- The exported pages pass the automated accessibility scan.
- HTML is formatted and readable; the stylesheet contains no rules for blocks the site does not use.
- With JavaScript disabled, navigation, the FAQ and the phone menu still work.
Not here: the React project; hosting.

### M6-T05 · Export: React project
Owns: `packages/exporter/src/react/**`, `packages/exporter/templates/react/**`
Depends on: M6-T04
Parallel: no
Read first: `docs/architecture.md` (Export)
Goal: Source a developer would be content to receive.
Deliver:
- A generated Vite + React + TypeScript + React Router project: one component file per block used (the real component, readable, with its CSS), one file per page with its content written as JSX props, the brand as a CSS variables file, self-hosted fonts, images, a `README.md` (how to run, build and host; what each folder is), `EXPORT-NOTES.md`, and `site.json`.
- Generated code is formatted with Prettier and passes its own `tsc`.
- An integration test, tagged `@export` and excluded from `verify`, that exports each pack fixture, runs `npm install && npm run build`, serves the result, and compares screenshots with the preview.
Accept:
- The `@export` test passes for all three fixtures (it needs the network for `npm install`; run it in the build session and attach the output).
- The generated project has no dependency on any `@builder/*` package and no reference to the builder.
- A page file reads as hand-written: a developer can find and change a heading without reading any framework code. Include one generated page file in the report.
- Dependencies in the generated `package.json` are pinned and few (React, React DOM, React Router, Vite, TypeScript and their types).
Not here: a Next.js variant; re-import; GitHub sync.

### M6-T06 · Download flow
Owns: `apps/builder/src/editor/download/**`, `apps/builder/src/app/api/projects/[projectId]/export/**`
Depends on: M6-T03, M6-T05
Parallel: no
Read first: `docs/v0-scope.md` (S6); `docs/ui-guidelines.md` (Plain language)
Goal: Get the site out, knowing what you are getting.
Deliver:
- **Download** in the top bar opens a dialog with two choices explained in one line each: "A website folder, ready to put online" (HTML) and "The source code, for a developer" (React).
- Before download: run the checks; list anything at `must fix` and any unconfirmed facts, with **Download anyway** and **Show me**.
- After download: a short "What next" with the notes that apply (where to put the folder online; what to set for the form).
- Routes that build and return the zips.
Accept:
- Playwright (S6): download both; unzip in the test; the HTML site serves; the file lists are as specified.
- With a `must fix` issue present, the dialog names it in plain words before allowing the download.
- A 20-page site exports in under 10 seconds.
- Screenshots of the dialog in each state at both widths.
Not here: publishing; connecting a host.

---

## Gate M6

**Read yourself:** the `Issue` type and two checks with fixes; the HTML exporter's page assembly; the React exporter's page generator and one generated page.

**Run:** `npm run verify`; `npm run e2e`; the `@export` tests.

**Demo, by hand:** S5 and S6. Open the exported HTML site from a static server and click through every page at both widths. Open the React project in an editor: read `README.md`, a page and a component as a developer receiving it would; run it.

**Check:** exported output contains nothing from the builder (grep both zips for `builder`, `data-node-id`, `--ui-`). Canvas and exports look the same.
