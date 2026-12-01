# M2 · Blocks and rendering

**Outcome:** fourteen blocks that render a site from the model, the owner's brand as CSS variables, a live preview route, eight brand presets and three starter packs.

Blocks are what the owner's site is made of, and what gets exported. They import nothing from Next.js or the builder, use plain CSS over `--site-*` variables, and work without JavaScript wherever HTML can do the job.

> **Carried forward from M0** (see `docs/decisions.md`, "Lint and test tooling choices"):
> - In `packages/blocks`, React and JSX are allowed only in `.tsx` files and `src/components.ts`. Every other `.ts` file (each block's `definition.ts`, the contract, the registry) is React-free, may not import those files, and may not import React-based libraries. Lint enforces this; `src/entry-points.test.ts` checks that the definitions entry loads no React and must keep passing as `definitions.ts` and `components.ts` grow (M2-T01 owns that test too).
> - `packages/blocks` has no Node types and may not import Node built-ins, tests included. A test that reads a block's CSS to check it uses only `--site-*` variables cannot use `node:fs`; import the stylesheet as text through the test bundler (a `?raw` import with a small type declaration), or say what else you did.
> - Tests run in jsdom with Testing Library already set up (`vitest.dom-setup.ts`); jsx-a11y lint rules apply to the package.
> - Next.js reads env files and config from `apps/builder`; a page under `apps/builder/src/app/dev/**` needs a default export, which lint allows for Next.js special files only.
> - **Block schemas are checked by an allow-list** (`findFieldProblems`, run when the registry is created): strings with a maximum length and an optional pattern, whole or stepped numbers with inclusive bounds, on/off, labelled choices, strict objects, bounded lists, exact-optional fields, rules written with `.refine()` and a message, and the shared values (link, picture, formatted text, web address, email address). Anything else is refused with a reason. No defaults, trimming, transforms or format checks: content is stored exactly as written. Write prices as text (a number with a step refuses values such as 2.675 because of floating point). Each layout has its own schema; layouts of one block usually share most fields, and `setLayout` keeps what they share. **Since M1-T08:** a length limit on text or a list must be a whole number from 0 to 9007199254740991 (`.max(Infinity)`, `.max(2.5)` are refused); a size check (`z.maxSize`) is refused as a check the package does not accept; a refused check gets its kind's reason before any reason about its `when`, so a schema may need two rounds to pass; a message about a limit names the field's own tightest limit, so give each field the limit you mean.
> - **The preview route must not load the builder's global styles.** M0-T05 puts Tailwind's reset and the `--ui-*` tokens in the app's global stylesheet. The preview (M2-T05) renders the owner's site, which reads only `--site-*` variables and must look the same in exports. Give the preview its own root layout that does not import the builder's globals (Next.js route groups allow more than one root layout); M2-T05 owns that change to the layout files, and a test should show no `--ui-*` variable and no Tailwind reset reaches a preview page. `/dev/blocks` (M2-T01) renders blocks inside the builder's layout, so check there that the builder's reset does not change how a block looks compared with the preview.
> - **From M1-T05's review.** `createRegistry` keeps the definition objects it is given and checks them once: a definition changed afterwards is not checked again, so the catalogue freezes its definitions (or builds them fresh and never touches them). It tries each layout's starting content, which rarely holds an optional field or a list item, so every block's tests validate a full sample: every optional field present and every list with an item. A whole-number-like choice value is written as `[value, label]` pairs.
> - **From M1-T06's reviews.** Every list item and optional field of a block needs a starting value (`field(schema, { label, help, start })`; for a choice, `field(choice(…), { … start })`), and it may name no page, section or picture. A starting link therefore points at a web address or a phone number: choose starting values an owner would not publish by accident, or that the checks (M6) can recognise as untouched. A picture that is only decoration is `{ decorative: true, alt: "" }`. A bare web or email address field uses `webAddressSchema` or `emailAddressSchema`, never a hand-written pattern. **The renderer of formatted text** calls `isSafeLinkAddress` on a link's destination exactly as it will go into the `href`, after Markdown's entity and backslash-escape decoding (CommonMark turns `&#106;avascript:` into `javascript:`), never on the raw source text; every renderer passes every `href`, from a link or a bare address, through `isSafeLinkAddress` and does not trust the field kind alone; attribute values are escaped (the allow-list accepts quotes and angle brackets in a path). Links from formatted text to a page of the site are designed here, by id.
> - **From M1-T12 (pictures).** A picture's stored `width` and `height` are as Chromium shows it (EXIF orientation applied); renderers reserve space from them and never rotate. Only PNG, JPEG, WebP and GIF exist in a site; no SVG. The preview serves a picture from the store by its hash (M1-T13's route); fixtures name pictures whose files do not exist, so a renderer shows a plain placeholder for a picture that cannot be loaded.
> - **From M1-T15.** Every script is listed in `apps/builder/src/server/listen.test.ts`: a new script (rendering or screenshots of blocks) adds its line there. A second Playwright configuration file is not read by that test; a task that adds one extends the test to read its `webServer` too. Keep skills installed as copies, not links: a linked folder fails that test.
> - **From M2-T07 (samples and the scan).** A block's longest-words samples are generated from its schemas and laid out by the browser scan with no edit to the scan. Where a field has a pattern or a rule the generator cannot meet, the block's `fixtures.ts` adjusts the sample through `longest` (the README says how); a guard refuses an adjustment that shortens a text or a list, so: give a patterned text field the `.max()` of the longest value its pattern matches (a price, a time, a postcode); a value the hook writes must be as long as the generated one, and an optional field it adds (a rule such as "a phone or an email") as long as the generator makes it with optional fields present (for the site model's email address that is 196 characters; a realistic address is refused). A block cannot have a rule that two optional fields may not both be present (use a choice), nor one that limits texts together (use the fields' own limits). `npm run e2e` runs the scan (about four seconds a test, some sixty tests for a two-layout block); `BLOCK_SCAN=full npm run e2e` runs every brand and width and takes far longer.

---

### M2-T01 · Block contract, registry, brand variables, renderer, primitives, the header block (split in two before it started: this and M2-T07)
Owns: `packages/blocks/src/contract/**`, `packages/blocks/src/registry.ts`, `packages/blocks/src/render/**`, `packages/blocks/src/brand/**` (not `brand/presets/**`), `packages/blocks/src/primitives/**`, `packages/blocks/src/blocks/header/**`, `packages/blocks/src/definitions.ts`, `packages/blocks/src/components.ts`, `packages/blocks/src/testing/**`, `packages/blocks/src/entry-points.test.ts`, `packages/blocks/README.md`, `packages/blocks/package.json` and `package-lock.json` (dependencies this task needs), `vitest.config.mts` and `tooling/**` (only what the blocks project's tests need, such as importing a stylesheet as text; say what and why), `apps/builder/src/server/listen.test.ts` (only if a script is added or changed), `docs/architecture.md` (Rendering and the canvas), `docs/decisions.md` (entries)
Depends on: M1
Parallel: no
Read first: `docs/site-model.md` (Blocks and the registry, Labels and help text, Shared value types); `docs/architecture.md` (Rendering and the canvas, Technology); the notes at the top of this file
Goal: Define how a block is written, and write the first one as the reference every other block copies.
Deliver:
- The folder convention for a block: `definition.ts` (no React), `Component.tsx`, `styles.ts` (plain CSS as text in a `css`-tagged template that takes no values: Next.js cannot hand a `.css` file to a component as text, and the preview and both exports need the text; decided in M2-T01), `fixtures.ts`, `index.tsx`, `*.test.tsx`.
- The registry implementing `BlockRegistry`, made with the site model's `createRegistry` from the blocks' definitions and the font list, so every block's schema passes the allow-list; definitions are frozen.
- `brandToCss(brand)` producing the `--site-*` variables (colour, type scale, spacing steps, radius). The font list: system stacks, and the mechanism for open-licence fonts shipped with the product (`@fontsource` packages or an equivalent that works in the preview and in both exports with no request to another company's servers), proved with two pairings. The other six pairings come with the presets in M2-T06.
- `SiteRenderer` and `PageRenderer`: shared header, sections, shared footer; `data-node-id` on each section and `data-field` on each editable field, both removable by a flag for export; a hidden section is not rendered; a section whose block or layout the registry does not have renders a plain placeholder in the builder and nothing in an export, and never throws.
- Primitives used by all blocks: `SiteImage` (reserves space from the picture's stored width and height; a placeholder with the wanted description when there is no asset or it cannot be loaded; the address of a picture's file is given by the caller, since the preview and each export serve pictures differently), `SiteLink` (resolves `Link` targets to addresses through a function the caller gives; renders nothing clickable for a target that is missing; calls `isSafeLinkAddress` on the decoded destination), `SiteRichText`.
- `header` (layouts: simple, centred; mobile menu without JavaScript).
- A shared test helper, in jsdom, that renders any block and layout from its defaults and from its fixtures, runs an accessibility scan on the markup, validates the full sample against the block's schema through `validateSection`, checks every schema field has a label and help text, and checks the block's stylesheet uses only `--site-*` variables for colour, font, space and radius. (The scan in a real browser at two widths, and the gallery page, are M2-T07.)
- A `README.md` in `packages/blocks` that explains how to add a block in under a page.
Accept:
- `header`, both layouts: renders from defaults and from fixtures through the shared helper with zero accessibility violations; its full sample (every optional field present, every list with an item) passes `validateSection`.
- Every colour, font, space and radius in the stylesheet is a `--site-*` variable (a test reads the CSS).
- No import from `next`, the app, or `harness` in the package (lint proves it); the definitions entry loads no React (`entry-points.test.ts`).
- `createRegistry` accepts the real registry; a test shows a block with a faulty schema is refused by it.
- `SiteRenderer` renders the header, a page's sections in order and the footer from a site; with the export flag no `data-node-id` or `data-field` is in the markup; a hidden section and an unknown block behave as Deliver says (tests).
- `brandToCss` is tested for every token it writes; the two shipped fonts load from the package with no request to another host (say how you checked).
- Every schema field has a label and help text (a test walks the schemas).
- The README exists and a reader could add a block from it.
Not here: the `hero` block, the gallery page and the browser scan (M2-T07); the other blocks; the preview route; editing; presets.

### M2-T07 · The block gallery page, the browser scan, and the header tuned by it (split in three before it started: this, M2-T09 and M2-T08)
Owns: `apps/builder/src/app/dev/blocks/**`, `apps/builder/e2e/**` (the block scan and its helper), `apps/builder/package.json` and `package-lock.json` (only if a dependency is needed), `apps/builder/src/server/listen.test.ts` (only if a script is added or changed), `packages/blocks/src/blocks/header/**`, `packages/blocks/src/testing/**` (only what the gallery and the scan need from the samples, such as a longest-words sample for each block), `packages/blocks/README.md` (the lines these points name), `docs/decisions.md` (entries, and the corrections to the M2-T01 entry named below)
Depends on: M2-T01
Parallel: no
Read first: `packages/blocks/README.md`; the `header` block; the `docs/decisions.md` entries for M2-T01; `apps/builder/e2e/` as M0 left it (how the accessibility scans are run)
Goal: The page and the scan every block is checked on, and a header that the scan shows is right at every width.
Deliver:
- A `/dev/blocks` page in the app listing every registered block and layout, rendered from its starting content and its fixtures, with a brand switcher that restyles without a reload. It renders the site's blocks without the builder's own styles reaching them (say how; the preview route's own root layout is M2-T05). Builder mode renders in a client component (a picture's `onError` is a function); export mode renders anywhere: the page shows which it is using and can show either.
- A browser scan that, for every registered block and layout and every sample, at 320, 390, 768, about 900 and 1440 wide: runs the accessibility scan; checks the page does not scroll sideways; checks that nothing is clipped; checks that controls do not overlap (for the interactive elements of each block, bounding boxes do not intersect and the element at each one's centre is that element); and takes a screenshot. It reads the list of blocks and samples from the registry and catalogue, so a block added later is scanned without editing the test. 320 is the narrowest phone the product supports: say so in `docs/decisions.md`.
- A longest-words sample for each block, built from its schema's limits, with wide letters ("W", "M"), Chinese or Japanese text, Korean, Thai and emoji, and for the header a 20-character menu-button word: lowercase filler hid a fault from two reviews. The scan compares the accessibility tree's names with the fields' words, and reads the header's chevron through the summary's `::after` box (its bounding rectangle cannot be read the usual way).
- **The header, tuned with the scan** (from M2-T01's reviews; the reviewers' words, shortened; each code change needs a test that fails without it, or a scan case where only a browser can see it):
  1. **The header folds its menu too readily.** In the simple layout, 9 of 20 ordinary small-business headers show a "Menu" button at every width, 1440 and 1920 included, two of them with only three links ("Smith & Daughters Family Solicitors | Home, About, Contact | Call 0113 496 0000"); forced into the bar, every one fits on one row from 768 to 1024. It does not look broken; it looks like a phone layout on a desktop. Three cautions stack: the estimate uses the largest text size for every brand, a 1.15 margin, and generous character widths. Estimate with the site's own text size and spacing (the component has the brand through its context), keep the lean towards folding when unsure, and prove with the browser scan that an ordinary three-link and five-link header sits in the bar on a 1280 and a 1440 screen on the standard brand, and that no menu in the bar wraps, overlaps or overflows for the contents the reviewers used (their generators are in the scratch directories named in the brief). Server and browser must still agree on the class.
  2. `menu-fit.ts`: emoji count 0.53em but draw at about 1.2 to 1.3em, and a joined emoji counts each code point; emoji-heavy menus in the bar wrap to two or three rows. Count pictographs at about 1.3em, and joiners and variation selectors at 0. `buttonSpace` is 3 but the button's real inline space is 3.25rem at standard spacing and 4rem at roomy; setting it to 0 fails no test.
  3. With the longest content the header's fields allow on the largest brand at 768 to 800, the name is about three letters a line; readable, but decide a floor (for example the name never narrower than a share of the bar, the buttons wrapping below it first).
  4. `blocks/header/styles.ts`: in the fallback for a browser without `::details-content`, the open panel at desktop widths lines up with the screen edge, not the content column.
  5. `blocks/header/styles.ts` (`.sb-header__toggle::after`): when the menu button's word wraps, the chevron's box shrinks and its strokes become unequal; add `flex-shrink: 0`.
  6. `docs/decisions.md` (the M2-T01 entry, header bullet): the folded panel lines up with the end of the bar in the simple layout only (in the centred layout it is centred under the bar), and the Chromium counts are those of the check after review round 2: say so and add this task's own check. `README.md` ("keeps its width … capped at the line"): true only in a row that wraps or beside a child that shrinks; say so.
- Recheck the header's estimate when M2-T06 adds wider display fonts (a note for that task, written into its block by the orchestrator).
Accept:
- `/dev/blocks` lists `header` in both layouts from its starting content and every fixture; changing the brand restyles with no reload; screenshots at 390 and 1440 in the report, and you looked at them.
- The scan passes for `header`, both layouts, every sample including the longest-words one, at all five widths: zero accessibility violations, no sideways scrolling, nothing clipped, no overlapping or covered control.
- The scan fails when it should: with the header's `flex-shrink` rule removed it reports the covered menu button, and with `overflow-wrap` removed it reports the overflow (show both runs).
- An ordinary three-link and an ordinary five-link header sit in the bar at 1280 and at 1440 on the standard brand; no menu in the bar wraps for the reviewers' contents; server and browser agree on the class.
- The 67 existing browser tests still pass; the scan's time is in the report (it runs in `npm run e2e`, not in `npm run verify`).
Not here: the `hero` block (M2-T09); the small points in the primitives, the checks and the boundary rule (M2-T08); the other blocks; the preview route; editing; replacing the API's stand-in registry (M2-T05).

### M2-T09 · The hero block (split from M2-T07)
Owns: `packages/blocks/src/blocks/hero/**`, `packages/blocks/src/definitions.ts` and `packages/blocks/src/components.ts` (the hero's lines only), `packages/blocks/src/contract/**`, `packages/blocks/src/render/**` and the gallery line that renders a sample (only the smallest change the heading-level rule needs; see `docs/decisions.md`), `apps/builder/e2e/hero.spec.ts` (new: the scrim over the picture, measured in a browser; from the first review), `packages/blocks/README.md` (where the hero shows it wrong or silent), `docs/decisions.md` (entries)
Depends on: M2-T07
Parallel: no
Read first: `packages/blocks/README.md`; the `header` block as the pattern; `/dev/blocks` and the browser scan as M2-T07 left them
Goal: The second reference block, written by following the README, which tests the README.
Deliver:
- `hero` (layouts: split, centred, image-behind): a heading, supporting text, one or two actions, a picture (decorative or described). Text over a picture stays readable whatever the picture (say how). The page's one `h1` is the hero's heading when the hero is the first section; decide and document how heading levels are chosen for a block that may or may not be first on a page.
- Its fixtures and its registration lines; it then appears in `/dev/blocks` and is scanned without editing the scan. The longest-words samples are generated from the schema (M2-T07); only where a field's pattern or rule makes a generated value invalid do the fixtures adjust it, through the `longest` hook the README describes.
- Anything the README gets wrong or leaves out is corrected there, adding as little as the correction needs (the README is over its page since M2-T07; M2-T10 trims it).
Accept:
- `hero`, all three layouts: `checkBlock` passes (starting content, full sample, fixtures, labels, stylesheet variables, accessibility in both modes).
- The browser scan passes for `hero`, all layouts and samples, at all five widths; screenshots at 390 and 1440 of each layout in the report, and you looked at them.
- Text over the picture in the image-behind layout meets contrast for every brand the gallery offers (measured in the scan or computed; say which).
- No test outside `blocks/hero/` was edited to register it.
Not here: other blocks; changes to the contract or primitives (report what is missing).

### M2-T10 · The browser scan: what it wrongly reports, what it costs, and where its samples live (from M2-T07's first review)
> Twelve points: the orchestrator splits this in two before it starts (the scan's reach and cost; the samples, the hook and the gallery).
Owns: `apps/builder/e2e/**` (the block scan, its helper and its specs), `apps/builder/playwright.config.ts`, `.github/workflows/ci.yml` (the browser tests' workers and time limit only), `apps/builder/src/app/dev/blocks/**`, `packages/blocks/package.json` (the `exports` entry and `sideEffects` only), `packages/blocks/src/definitions.ts` (removing the sample helpers only), a new `packages/blocks/src/samples.ts` entry, `packages/blocks/src/entry-points.test.ts`, `packages/blocks/src/testing/css-check.ts` with its test (point 3 only), `packages/blocks/src/blocks/header/**` (point 5 only), `tooling/boundaries/**` and `eslint.config.mjs` (the new entry point in the boundary table), `docs/architecture.md` (Dependency rules), `apps/builder/src/server/listen.test.ts` (only if a script or the browser tests' server command changes), `packages/blocks/README.md` (the lines these points change), `docs/decisions.md` (entries)
Depends on: M2-T09
Parallel: no
Read first: `packages/blocks/README.md`; the `docs/decisions.md` entries for M2-T07; `apps/builder/e2e/block-scan.ts` and `blocks.spec.ts`; `.github/workflows/ci.yml`
Goal: Before twelve more blocks are scanned on every push, the scan stops reporting what is not a fault, costs what CI can pay, and its sample helpers leave the product entry point. What the scan is for does not change: it fails when a block is broken in a way an owner's content can reach, for a block added later with no edit to the scan.
Deliver (the reviewer's words, shortened; each code change needs a test or a named mutation that fails without it):
1. A horizontal scroll container (`overflow-x: auto` or `scroll`) is reported as "content spills out sideways", and its off-screen children as "past the page's edge". A pricing table or a scroller in M2-T02 would trip on it. Treat such a container as one and measure its children against it; the page itself must still not scroll sideways, and a control inside it must still be reachable by scrolling it.
2. The sample helpers (`longestWordsSample`, `blockSamples`, `sampleBrands` and the others M2-T07 added to `packages/blocks/src/definitions.ts`) move to a third entry point, `@builder/blocks/samples`, as the site model has `@builder/site-model/fixtures`: the package's `exports`, the boundary table and the Dependency rules section together. The definitions entry still loads no React; the product bundle no longer carries the sample brands and pictures (say how you checked).
3. Builder markup is scanned in full for every sample, which doubles the scan. Scan a sample's builder markup for layout only where it can differ from the export markup (a picture that is missing, a link that leads nowhere, a placeholder), keep the names check at one width, and make that safe: the stylesheet check refuses selectors on `[data-field]` and `[data-node-id]`, so a block's layout cannot differ in the builder without the check saying so. If you find the saving is small or the rule unsafe, say so and leave it.
4. CI's time: `ci.yml` gives npm ci, verify and the browser tests thirty minutes together, on two workers. Give the browser tests the workers the runner has (check what GitHub's runners offer today; do not rely on memory) or their own job, and a time limit that fourteen blocks fit under with room. Report the every-run scan's time with two blocks, and the estimate for fourteen with the count formula.
5. The header's `flex: 1 1 33%` (and `margin-inline-start: auto`) on the name from 48rem has no test that fails without it: without it the menu button drops below a long name. Add one to the header's browser tests, or remove the rule if nothing needs it and say why.
6. `/dev/blocks/sample` answers 200 for a sample that does not exist; answer 404.
7. `/dev/blocks` shows every block at once: 48 frames with two blocks, about 480 with fourteen. Show one block by default, or draw frames only when they come into view; the gallery's own browser test still passes and the scan (which opens samples directly) is unaffected.
8. The message `checkBlock` gives for a field the longest-words builder cannot fill names only the top key for a nested field or a list item's field (`box: …` for `box.code`), and for a rule across fields says `field "the content"` with suggested code in which "field" reads like a real key. Name the full path and write the suggestion so it cannot be pasted wrongly. When a hook's value is refused as shorter than generated, the message does not say that the generated value is as long as the field's `.max()`, nor that the way out, when no valid value is that long (a postcode with `.max(10)` whose pattern matches 8 at most), is to lower the `.max()`; its suggestion "as long as the field allows" reads as the longest valid value, which is then refused. A required field removed at a failing path is reported as "shorter", not "removed".
9. A `longest` hook that throws breaks `blockSamples` for every block: `/dev/blocks` fails and the scan cannot collect its tests, with a message that does not name the block. Name the block and layout, and let the other blocks still be listed and scanned.
10. When the scan's "did not draw its block" check fails, no screenshot is attached; and the check passes a component that draws its wrapper with nothing inside for content that is valid and not empty. Attach the screenshot; decide whether an empty wrapper for non-empty content is a fault the scan should report (a block that is empty by design, such as testimonials before the owner adds any, must still pass).
11. The guard on the `longest` hook (M2-T07's third review): under a failing rule across fields an on/off, a number or a choice may change freely, so a hook could switch off a field that shows text; "not shorter" counts characters, so forty wide letters may become forty narrow ones (ask for the kind's own characters, or check it); a key that is not in the schema at all is reported as "added the optional field"; the hook receives the shared kind entry unfrozen; a refused hook repeats the whole rule for every refused path (13 times for a header hook that ignores the kind). Tighten what is cheap, say what you left and why.
12. `packages/blocks/README.md` has grown to about 870 words against M2-T01's "under a page" (630 before M2-T07): the `fixtures.ts` bullet and the scan paragraph are the long ones. Bring it back under a page without losing a rule a block author needs; anything longer belongs in the doc comments of the contract.
13. From M2-T07's fifth review (approved; these are its small points). The guard's branch for a field the generated sample leaves out is tested in one direction only: widening "an issue lies under this path" to "any issue anywhere" passes every test, and so does comparing an added group with `unchanged` instead of `noShorter`; add a test where the issue is at one path and the hook adds a different optional field, and a required sibling in the nested test schema. When the generated sample leaves the field out, a refusal still says "shorter than generated" though the comparison is with the sample that has every optional field present (for an optional list the hook must add the list's full number of items, each that long): say so in the message, the README's hook line and the doc comment in `contract/types.ts`. A rule that names an optional button with `path` cannot be met by a button to a page or an email address (`removed "action.to.href"`: the reference is a web address); a web address passes. The README and the decisions entry say a `path` rule lets the hook change "only the field it names"; where that field is inside an optional group the sample leaves out, the hook may add the group, with its other optional fields at full length: say that.
14. The scan never draws a picture's "what it should show" note at its longest: every longest-words sample's picture has a file. M2-T09's first review found two faults only by hand (the note spilling out of its box; an unbroken note pushing the page sideways). Add a longest-words variant, for layouts with a picture, in which the picture is still to add and its note is at the field's limit, in builder markup.
Accept:
- Each point is closed with its test or mutation named in the report; point 1 is shown with a toy block that has a scroll container (passes) and the same block with the page itself scrolling sideways (fails).
- `header` and `hero` pass `checkBlock` and the browser scan untouched, apart from the lines points 3 and 5 name.
- Every kind of mutation M2-T07's reviewers used that the every-run scan caught is still caught (the kinds are listed in the M2-T07 decisions entry; rerun at least six, one per kind of fault), and point 3 is weighed against the fault M2-T07's own full run found: a logo placeholder clipped in builder markup on the largest brand only.
- `npm run verify` and the browser tests pass; the scan run three times, with one worker and with four, does not flake; CI is green on the branch after the commit (the orchestrator checks this).
Not here: new checks in the scan (vertical spill, focus, right-to-left: listed in the M2-T07 decisions entry as not looked at); other blocks; the small points of M2-T08.

### M2-T08 · Small points from M2-T01's reviews (split from M2-T07)
Owns: `packages/blocks/src/render/addresses.ts`, `packages/blocks/src/render/structured-data.ts`, `packages/blocks/src/primitives/**`, `packages/blocks/src/blocks/{header,hero}/**` (points 9, 11 and 12 only), `packages/blocks/src/testing/**`, `packages/blocks/src/brand/fonts.test.tsx` (renamed), the test files beside them, `tooling/boundaries/**`, `eslint.config.mjs` (the boundary table), `docs/architecture.md` (Dependency rules), `apps/builder/src/app/page.tsx` with its test, and `packages/{harness,checks,exporter}/src/index.ts` with their tests (the placeholders only), `packages/blocks/src/definitions.ts` and `packages/blocks/src/components.ts` (the placeholders only), `packages/blocks/README.md` (the lines these points change), `docs/decisions.md` (entries)
Depends on: M2-T10 (both change `tooling/boundaries/**`, `eslint.config.mjs` and `packages/blocks/src/testing/css-check.ts`)
Parallel: no
Read first: `packages/blocks/README.md`; the `docs/decisions.md` entries for M2-T01; `tooling/boundaries/` and the Dependency rules section of `docs/architecture.md`
Goal: Close what M2-T01's reviews left outside the header, before twelve more blocks are built on the primitives and the checks.
Deliver (the reviewers' words, shortened; each code change needs a test that fails without it):
1. `render/addresses.ts` (`ownAddress`): the scheme test is defeated by a leading space, a control character or a tab (" javascript:…"), and it accepts `//evil.com`. These addresses come from the caller's own code and React blocks `javascript:` itself, so this is a second line: refuse whitespace and control characters and a leading `//`.
2. `primitives/rich-text.ts`: `[ ](https://a.com)` renders a link with no name in an export; `[x](https://example.com/a_(b))` cuts the address at the first `)`; `[h](<https://example.com>)` is not linked. All output is safe; make the first render as text and decide the other two.
3. `primitives/SiteImage.tsx`: when a picture's file exists but fails to load, the builder placeholder still says "Picture to add: …"; give that case its own words.
4. `brand/fonts.test.tsx` is a `.tsx` file only to get past the boundary rule. Let a package's test files import that package's own `dependencies` (the rule in `tooling/boundaries`, the lint table and the Dependency rules section of `docs/architecture.md`, together), then rename the test to `.ts`.
5. `testing/css-check.ts` does not catch `calc(var(--site-radius-md) * 2)`, `inset`, `letter-spacing`, `line-height` or `width` written with literal values. It also passes a CSS-escaped `url()` (`\75 rl(…)`, which a browser fetches) and `color-mix(…, transparent)`. Decide which of these a block may set freely and which must come from a variable; make the check and the README agree.
6. `testing/check-block.tsx`: the export scan is pinned only through the exported helper; `checkBlock`'s own loop written as `["builder"]` survives. Test the function `checkBlock` itself calls against the toy block whose export markup alone is faulty.
7. `render/structured-data.ts`: an async hook adds `{}` and a result whose `toJSON` returns an array adds an array; refuse both (nothing throws today).
8. The app's home page and the `harness`, `checks` and `exporter` packages still read `blockDefinitionsPlaceholder` and `BlockComponentsPlaceholder` from M0; remove the placeholders and their uses.
9. From M2-T09's first review, in the primitives. `.sb-image__file { display: block }` overrides the browser's `[hidden]` rule, so in the builder a picture whose file fails to load stays drawn as a broken picture with the placeholder below it (the header's logo grows from 44 to 172px). The placeholder's words are a flex item without `min-width: 0` and `overflow-wrap: anywhere`, so a note with an unbroken run (a web address, a long compound) pushes the page sideways or is drawn over the header's menu button at 320. Fix both in `primitives/styles.ts`, then remove the hero's two scoped rules that work around them (its comments name them; `packages/blocks/src/blocks/hero/styles.ts` is yours for that only). With point 3: when a picture behind the hero's words fails to load, the builder shows a darkened dashed box with its words hidden, so the owner is not told.
10. `checkBlock` renders every sample at heading level 2 only, and nothing catches a block that ignores `headingLevel` (TypeScript allows it; the accessibility scan's heading rules are not run). Add a case: each sample at level 1 has exactly one `h1`; at level 2 no `h1` and no skipped level.
11. A text an owner must fill (the hero's heading, the header's name) accepts only spaces, giving an empty heading and an unnamed region. Decide one rule for such fields (a pattern for a visible character, or a shared schema helper) and apply it to both blocks; the longest-words samples must still be generated without a hook.
12. Long words in headings break mid-syllable ("Hochzeitstort|enbestellungs"). Decide whether blocks use `hyphens: auto` (it needs the page's language on the document: say where that comes from in the preview and in an export) and apply it to the hero and the header, or record why not.
Accept:
- Each point is closed; those that change code have a test that fails without the change, and the mutation is named in the report.
- `header` and `hero` still pass `checkBlock` and the browser scan untouched (if point 5 makes the stylesheet check stricter and a block's CSS must change, say which lines and why).
- The boundary rule's own tests cover the new allowance and still refuse a test file importing a package that is in neither list; `brand/fonts.test.ts` is a `.ts` file.
- `npm run verify` and the browser tests pass.
Not here: new behaviour in the primitives; other blocks.

### M2-T02 · Content blocks A
Owns: `packages/blocks/src/blocks/{features,gallery,testimonials,faq,pricing}/**`, `packages/blocks/src/definitions.ts` and `packages/blocks/src/components.ts` (these blocks' lines only), `docs/decisions.md` (entries)
Depends on: M2-T08
Parallel: yes
Read first: `packages/blocks/README.md`; the `hero` block as the pattern
Goal: Five content blocks, each with at least two layouts.
Deliver: `features` (grid, list, alternating), `gallery` (grid, masonry), `testimonials` (cards, single quote; starts empty with an owner prompt; never ships sample quotes as real), `faq` (accordion with `<details>`, two-column; emits FAQ structured data), `pricing` (columns, table; one plan may be marked as recommended).
Accept: for every block and layout, the same checks as M2-T01 through the shared test helper; each appears in `/dev/blocks`; screenshots at both widths in the report.
Not here: changes to the contract or primitives. If the contract is missing something, report it.

### M2-T03 · Content blocks B
Owns: `packages/blocks/src/blocks/{team,cta,contact,location,footer}/**`, `packages/blocks/src/definitions.ts` and `packages/blocks/src/components.ts` (these blocks' lines only), `docs/decisions.md` (entries)
Depends on: M2-T08
Parallel: yes
Read first: as M2-T02
Goal: Five more content blocks.
Deliver: `team` (grid, list), `cta` (banner, split), `contact` (form with details beside it, form only; labelled fields, visible errors, a consent checkbox, a honeypot; posts to an address the owner sets and declares that under `needs`), `location` (address, opening hours, map link, optional embedded map by URL; emits local-business structured data), `footer` (columns, simple).
Accept: as M2-T02, and: the contact form is fully usable by keyboard and screen reader (labels, error association, focus on first error), and with no destination set it renders with a clear owner-facing note in the builder and is flagged under `needs`.
Not here: a form back end.

### M2-T04 · Menu and booking blocks
Owns: `packages/blocks/src/blocks/{menu,booking}/**`, `packages/blocks/src/definitions.ts` and `packages/blocks/src/components.ts` (these blocks' lines only), `docs/decisions.md` (entries)
Depends on: M2-T08
Parallel: yes
Read first: as M2-T02; `docs/product-spec.md` (component 7, Menus and Booking)
Goal: The two business blocks in v0.
Deliver: `menu` (sections, items with name, description, price, dietary tags; layouts: list, two-column, cards; emits menu structured data; prices are unconfirmed facts unless the owner supplied them) and `booking` (a button or embedded frame to a provider URL the owner sets; layouts: banner, with details; declares its provider under `needs`).
Accept: as M2-T02, and: a menu with 60 items across 6 sections renders correctly at 390 wide; the booking block with no URL set shows an owner-facing prompt in the builder and nothing broken in an export.
Not here: a native scheduler, ordering, payments.

### M2-T05 · Preview route and bridge
Owns: `apps/builder/src/app/preview/**`, `apps/builder/src/editor/bridge/**`, `apps/builder/src/server/blocks.ts` (replacing the stand-in registry with the real one), the test files that relied on the stand-in, `apps/builder/src/app/layout.tsx` and route-group layout files (the preview's own root layout), `docs/architecture.md`, `docs/decisions.md`
Depends on: M2-T03 (the footer block, without which no real site can be created), M1
Parallel: yes
Read first: `docs/architecture.md` (Rendering and the canvas)
Goal: A page of a project rendered live in a frame, kept current by operations instead of reloads.
Deliver:
- `apps/builder/src/server/blocks.ts` returns the real registry and starting brand from `@builder/blocks` in place of the site model's test registry (M1-T13's stand-in), so a project made through the API is built from real blocks; the route and store tests that used the stand-in keep passing, with their fixtures adjusted where they must be (say which).
- `/preview/[projectId]/[pageId]` rendering the page with `SiteRenderer` and the brand variables, with none of the builder's own styles.
- **From M2-T07's review.** `/dev/blocks/fonts/:file` serves the site fonts with a year's `immutable` caching under file names that carry no version: fine for a developer's page, wrong for the preview, where an upgrade of a font package would leave stale files in owners' browsers. If the preview serves fonts the same way, put a version in the address or shorten the caching.
- **From M2-T09's review.** A page's one `h1` is chosen by `PageRenderer` (the first section that is shown, valid and known gets level 1; with none, the renderer writes the page's title in a hidden `h1`). `SectionRenderer` and a block's `render` default to level 2 when called directly, so the preview must render pages through `PageRenderer` (or pass the level), or pages lose their `h1`. The hero works its scrim out from the brand when it renders: a restyle by CSS variables alone would leave it stale, so a brand change must re-render the sections.
- The bridge message protocol, defined once as Zod schemas shared by both sides: from the editor (`init`, `applyTransaction`, `setSelection`, `setMode`), from the preview (`ready`, `nodeRects`, `hover`, `select`, `resize`).
- The preview side: holds a copy of the model, applies transactions, re-renders, and reports node rectangles when layout changes.
- An editor-side `PreviewFrame` component that owns the frame, scales it to a given width, and exposes the protocol as typed functions.
Accept:
- A Playwright test loads a project in a `PreviewFrame`, sends a transaction that changes a heading, and sees the new text without a navigation.
- Invalid messages in either direction are dropped and logged, not applied (tests for both).
- The preview page's stylesheet contains no `--ui-` variable and no Tailwind utility classes.
- Node rectangles are correct after a resize and after a section is added (tested).
Not here: selection outlines, text editing, drag; those are M5.

### M2-T06 · Brand presets and starter packs
Owns: `packages/blocks/src/brand/presets/**`, `packages/blocks/src/packs/**`
Depends on: M2-T02, M2-T03, M2-T04
Parallel: no
Read first: `docs/v0-scope.md`; `docs/product-spec.md` (component 6)
From M2-T01 and M2-T07: this task adds the other six font pairings (M2-T01 shipped Lora with Work Sans and Fraunces with DM Sans, and the mechanism: `packages/blocks/src/brand/fonts.ts`); the header's estimate of whether its menu fits was calibrated on the shipped fonts, so rerun the browser scan's header cases with each new display font and correct the estimate if a menu in the bar wraps.
Goal: Good starting points that are data, not code.
Deliver:
- Eight brand presets, distinct in colour, type and shape, each passing the token contrast check.
- Three packs (`restaurant`, `salon`, `home-services`), each: a default sitemap, section recipes per page (block, layout, what it is for), copy guidance for the AI, the structured-data type, and a note of what the owner must supply. Typed and validated.
- One complete fixture site per pack, built only from registered blocks, valid against the invariants.
Accept:
- Every preset passes `passesAA` for text on background, text on surface, and button text on primary (a test).
- Every pack validates; its fixture site passes the invariants and scans clean at both widths.
- The three fixture sites look like different businesses: screenshots of each home page at 1440 in the report, with a sentence on what distinguishes them.
Not here: more packs; AI use of the packs (M3).

---

## Gate M2

**Read yourself:** the block contract and the `hero` block end to end; `brandToCss`; the bridge protocol schemas.

**Run:** `npm run verify`; the full block scan (every block × layout × two widths).

**Demo:** open `/dev/blocks`; switch through all eight presets on each pack's fixture site at both widths and look for anything that breaks, crowds or loses contrast. Open a preview route directly and view source: only site markup, site CSS and the bridge.

**Check:** nothing in `packages/blocks` imports Next.js; every block declares `needs` where it depends on a service.
