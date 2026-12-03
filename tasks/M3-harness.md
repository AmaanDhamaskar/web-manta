# M3 · AI harness

**Outcome:** `packages/harness` turns requests into validated operations on Anthropic, OpenAI or the mock provider, with every run kind, a streaming route, metering and an evaluation suite.

Read `docs/harness.md` before any task here. Two rules decide most reviews in this milestone: no provider name or SDK import outside `providers/`, and everything works on the mock with no keys.

**Live keys.** Tasks marked *live* are fully verified only with `LIVE=1` and the `LIVE_*` keys. If the keys are absent, build and test against the mock and recorded fixtures, mark the live checks **not run** in the report, and carry on. The gate report must then say in its first line that the harness has not been verified against live providers.

> **Carried forward from M0** (see `docs/decisions.md`):
> - `ai`, `@ai-sdk/*`, `@anthropic-ai/*`, `openai` and `@openai/*` may be imported only under `packages/harness/src/providers/**`; lint fails anywhere else, test files included. Runs, transport and guard reach a model through the harness's own provider interface. If that interface cannot carry something the run loop needs, widen the interface, not the rule.
> - `packages/harness` has Node types and may not import React, Next.js or `@builder/blocks/components`.
> - The AI SDK agent skill is installed at `.claude/skills/ai-sdk/`. It tells agents to use the Vercel AI Gateway with `provider/model` strings, `ToolLoopAgent`, client-side `useChat` and AI SDK DevTools. None of those is used here: the harness owns the run loop, providers are created with explicit keys, and the app never imports the SDK. See `docs/decisions.md`, "Agent skills installed". Its useful instruction stands: read the version-matched docs in `node_modules/ai/docs/` and do not write SDK code from memory.
> - Workspace packages are TypeScript source with extensionless imports; plain `node` cannot run them. The eval runner (M3-T07) runs through a TypeScript runner and replaces the stub `scripts/eval.mjs`.
> - Next.js loads env files only from `apps/builder`; M3-T06 loads the repository-root `.env.local` explicitly ("Keys file lives at the repository root").
> - **The build sessions export `LIVE=1` and both `LIVE_*_API_KEY` values.** `npm run test` and `npm run verify` must never reach a live model, whatever the environment holds: live tests live in their own files, excluded from the default Vitest run, and are started only by an explicit command (`npm run test:live`, or `npm run eval -- --provider anthropic|openai`), which also requires `LIVE=1`. See `docs/decisions.md`, "Live checks are a separate command".
> - **From M1-T05's review.** In `toLabelledJsonSchema` a choice's `enum` is in Zod's order (whole-number-like values sorted); the order the block wrote is in the `order` keyword, and the catalogue shown to a model uses that. `-0` is refused by the site model with "isn't filled in correctly": turn a model's `-0` into `0` before building an operation, or the repair loop can circle on it.
> - **From M1-T06's reviews.** In the catalogue built from `toLabelledJsonSchema`: a starting value is in the `start` keyword; the web-address pattern only means what the code means under ECMA-262 with the `u` flag (read without it, it matches nothing), `format: "uri"` is narrower than what is accepted, and the schema cannot express the host rules or the rule that a decorative picture's description is empty, so the code refuses some values the schema allows. Tell the model those rules in words, and rely on the repair loop for the rest. Check what each provider's structured-output mode does with the `\p{…}` patterns before sending them.
> - **From M1-T02's review: the operation schema as a model sees it.** `z.toJSONSchema(opSchema)` is a root `oneOf` of the operation types with no descriptions; `toLabelledJsonSchema(opSchema)` carries labels and help but nothing says what each operation does or that `null` in a patch removes a key. Neither provider takes a root `oneOf` as a tool's input, so the tools wrap it (one tool per operation, or one tool with an `operations` list). OpenAI's strict mode makes every key required and uses `null` for absent, which clashes with patches where a missing key means "unchanged" and `null` means "remove": plan for non-strict tool calls or a translation layer, and test it on both providers. The harness, not the model, fills ids an operation carries (`duplicateSection` needs one new fact id per fact in the section, in list order). An operation is read once and that copy is used for the scope check and for applying (see M1-T03). **From M1-T08's reviews:** read a model's operations one at a time with `readOperation` (by variant), never by parsing through `opSchema` or a union of it: the message's label is taken from the first union option that has the field (`updatePage`'s description is labelled "About your business" that way). Explaining a transaction of 2,000 failing operations takes about 5.5 seconds: cap how many operations and how many problems of one answer are explained before they go back to the model.
> - **From M1-T03's reviews.** `isWithinScope(op, scope, site)` decides whether an operation stays inside what was selected; for the shared header or footer send the `shared` scope (by slot), because replacing a shared section gives it a new id. A page scope lets the AI change that page's title, description and address, and add, remove, move and copy its sections; a section scope lets it hide, show and re-lay-out the section and flag facts in it. Decide in M3 whether the prompt should narrow that further. `walkSection` gives every link, picture, address and formatted text in a section with its path.
> - **From M1-T10 and M1-T11 (transactions and history; `docs/site-model.md`, Transactions and history).** A build applies operations one at a time through `openTransaction` / `addOperation` and ends with `closeTransaction`, or `stopTransaction` when the person stops it (it keeps everything up to the last point the site was whole and returns what it took back). Read each operation once with `readOperation` and pass the `ReadOperation` to the scope check and to `addOperation`. A refusal is a `TransactionError`: `failed` names the operation and why; feed `message` and `failed.error.message` to the repair loop, and cut `problems` before sending it to a model (the list is complete, not cut at 100). **Flags:** the AI cannot take a flag off a value that stays (`flag-removed`), but the rule works inside one transaction only, and it accepts a flagged value put back under a detail on the entry or list that holds it. So the harness keeps flags as specific as they were and flags again any value it writes again in a later turn, including after a stopped build. **Damaged sites:** on a site that is not whole the AI can never make a change that needs the owner's `final` (`would-not-undo`; an AI `final` is refused): hand those to the owner in plain words, do not retry. On such a site the AI may be allowed to remove a page or picture that a section which no longer fits still uses (the check cannot see into it); prefer not to remove pages on a site with problems. Stopping a long build that broke early on a site with problems is slow (one full check per point: about 1.6 s for 600 operations in one measurement); close builds on such sites in parts. The property test never changes the registry and never sends `final`; those paths are covered by unit tests and the reviewers' walks only. **From M1-T16:** a no-value `setProp` that writes a starting value equal to the value there keeps its details to check, so the AI cannot clear a flag that way. On a damaged project where parts share an id, do not let the model edit: tell the owner (the check's messages say what to do, and most steps need the owner's `final`).
> - **From M1-T04's reviews (the project store).** Add the open-transaction methods to `ProjectStore` where its comments say; the lock, load and commit steps in `apps/builder/src/server/store/file-store.ts` are internal functions written to be reused. Store methods are not re-entrant on one project: never call the store from inside another store call on the same project. A project view has no last-transaction token for staleness checks; adding one is additive. A history near its 64 MiB limit takes about 3.5 s to open and about 184 MiB while cached; a run writes one transaction per build, not per operation. `runs.jsonl` (one line per AI run) is named in `docs/architecture.md` and not built yet. The `notices` on a view or a change result count as told once the store returns them: pass them on to the person. **Pictures (M1-T12):** the store's `applyTransaction` refuses a change that contains `addAsset` (a picture enters only through `addPicture`, which stores its file first). The open-transaction methods this milestone adds must apply the same rule through one shared helper, and the harness never offers `addAsset` to a model.
> - **From M2-T22's review (a stored value that no longer fits).** When a rule was tightened after a site was stored (a link's text of invisible characters, for one), the site's checks name the section, and a change to that value is refused as `would-not-undo`. A run cannot make it: without `final` it is refused, and with `final` it reads "Only the site's owner can make a change that can't be undone, so nothing was changed. Make the change in a way that can be undone.", which it cannot follow here. A run that meets this tells the owner what needs fixing and that only they can confirm it; it does not retry. A link's text with nothing a person can see is refused with "“Link text” looks empty: it has only spaces or other characters that can't be seen. Write something in it."
> - **From M2-T14 (a picture's note in the builder).** What a picture should show (`wanted`, up to 300 characters) is drawn in the builder inside the picture's own box until the owner adds a file, and the box grows downward with it. In a narrow box that is tall: the header's logo is 9rem wide, so a 300-character note makes the header about 495px high at 320 wide on the standard brand (286px with 135 characters, and over 1,000px at worst), where "Your logo" makes a 60px box. The rule text (M3-T02) asks for a note of a few words for a logo; the evaluation suite (M3-T07) may check it. See `docs/decisions.md`, "M2-T14 approved in its first round".

---

### M3-T01 · Providers, models, keys, errors
Owns: `packages/harness/src/providers/**`, `packages/harness/src/models.ts`, `packages/harness/src/config.ts`, `packages/harness/src/keys.ts`, `packages/harness/src/errors.ts`, `packages/harness/src/index.ts`, `docs/decisions.md` (entry)
Depends on: M1
Parallel: no
Read first: `docs/harness.md` (Providers, Keys, Errors); the installed AI SDK skill; the current AI SDK documentation for the Anthropic and OpenAI providers
Goal: One interface over three providers, with keys and errors handled once. *live*
Deliver:
- The provider interface and registry; `anthropic.ts` and `openai.ts` using explicit-key provider factories; `mock.ts` driven by scripts, including scripted failures.
- `models.ts`: the models offered, with capabilities, **looked up from each provider's current documentation**. Record the ids and the date in `docs/decisions.md`.
- `config.ts`: roles to model choices, defaults by tier, validation.
- Key resolution (request header, then environment, then mock), `availableProviders`, `testConnection`.
- `errors.ts`: mapping to the kinds in the doc; a scrubber that removes anything key-like from text.
Accept:
- Unit tests on the mock for a plain text call, a streamed call, a structured call and each scripted failure.
- Each provider error kind maps correctly, tested from recorded error responses for both providers.
- A test feeds error text containing realistic keys for both providers through the scrubber and finds none afterwards.
- `grep` finds the strings `anthropic` and `openai` (case-insensitive) in `packages/harness/src` only under `providers/`, `models.ts` and tests.
- *Live:* `testConnection` succeeds with a good key and returns `bad-key` with a wrong one, on both providers.
Not here: prompts, runs, routes.

### M3-T02 · Catalogue, context and prompts
Owns: `packages/harness/src/catalogue.ts`, `packages/harness/src/prompts/**`
Depends on: M3-T01, M2
Parallel: yes
Read first: `docs/harness.md` (Context); `packages/blocks` definitions and packs
Goal: Everything the model is told, built by tested code from the same definitions the app uses.
Deliver:
- `buildCatalogue(registry, filter?)`: each block's purpose, layouts and fields with their labels and help text, as compact text.
- Context builders per run kind, with a token budget and the outline-instead-of-content fallback for large pages.
- The rule text (grounding, no invented testimonials, flag unconfirmed facts, respect scope and brand lock, plain summaries).
- Prompts are provider-neutral plain text.
Accept:
- The catalogue is generated, never hand-written: adding a field to a block's schema changes the catalogue (a test does exactly that with a toy block).
- Snapshot tests for each context builder on the fixture sites.
- A 30-page site still produces an edit context under the budget, and the selected section is always present in full.
- No prompt contains provider-specific markup; a test checks each prompt passes through both providers' request builders unchanged.
Not here: calling a model.

### M3-T03 · Transport and guard
Owns: `packages/harness/src/transport.ts`, `packages/harness/src/guard.ts`, `packages/harness/src/evals/transport-spike/**`, `docs/decisions.md` (entry)
Depends on: M3-T01, M3-T02
Parallel: no
Read first: `docs/harness.md` (How a run works, Transport); `docs/site-model.md` (Scope and locality)
Goal: Decide how operations travel, and build the gate every model output passes through. *live*
Deliver:
- A spike that sends the same ten build and ten edit requests two ways (operations as tool calls; operations as one structured reply) and records, per provider: valid-first-time rate, repairs needed, tokens, time to first operation. Choose one; write the numbers and the decision in `docs/decisions.md`. Without live keys, choose from the documentation, say so, and leave the spike runnable.
- `transport.ts`: the simple schemas sent to models and the mapping to real `Op`s, including temporary references to ids.
- `guard.ts`: parse, map, scope check, `applyOp`, and the repair loop (a readable message naming the field; at most two repairs; then `op-rejected`). Brand-lock and scope violations are rejected without a repair attempt and are counted.
Accept:
- Tests on the mock: a valid stream applies; an invalid property is repaired on the second attempt; a hopeless one is rejected and nothing renders; an out-of-scope operation never reaches the site model; a brand change while locked is rejected.
- The transport schemas use only the simple subset named in the doc (a test walks them).
- The repair message for a bad property names the field by its plain-language label.
- *Live:* the spike report exists with numbers for both providers.
Not here: the run kinds themselves.

### M3-T04 · Planning runs: interview, sitemap, brand
Owns: `packages/harness/src/runs/{interview,sitemap,brand}.ts`, their tests and mock scripts
Depends on: M3-T03
Parallel: yes
Read first: `docs/harness.md` (Run kinds); the packs in `packages/blocks`
Goal: From a sentence to an approved plan. *live*
Deliver: the three run kinds as async generators of `RunEvent`s. The interview asks at most five questions in total and stops early; the sitemap starts from a matching pack; the brand run retries or adjusts until the contrast check passes.
Accept:
- Mock tests for each, including: an interview that needs no questions; a brief matching no pack; a brand that fails contrast first time.
- The sitemap result uses only registered blocks and layouts (validated).
- The sixth question is impossible (tested by a mock that keeps asking).
- *Live:* three briefs through all three runs on both providers; results attached.
Not here: applying a sitemap; UI.

### M3-T05 · Working runs: build, edit, variations, copy
Owns: `packages/harness/src/runs/{build,edit,variations,copy}.ts`, `packages/harness/src/limits.ts`, their tests and mock scripts
Depends on: M3-T03
Parallel: yes
Read first: `docs/harness.md` (Run kinds, Limits and cancellation)
Goal: The runs that change the site. *live*
Deliver: the four run kinds. Build: brand, shared sections, then one call per page; a failed page retried once, then left as empty outlined sections and reported. Edit: scoped, one transaction, ends with a plain summary. Variations: two or three alternatives, nothing applied. Copy: one `setProp`. Ceilings on calls, tokens and time; cancellation that keeps what was applied.
Accept:
- Mock tests: a five-page build yields a valid site; cancelling after page two leaves a valid two-page transaction; a page that fails twice is reported and the rest still build.
- An edit scoped to a section cannot change anything else, whatever the mock returns.
- Every AI-written fact not in the brief is flagged unconfirmed in the mock scripts, and a mock that forgets is caught by a test of the rule (testimonials invented by the model are rejected outright).
- Each ceiling ends a run cleanly (tested).
- *Live:* one build and five edits on both providers; the resulting sites are valid; summaries read sensibly. Attach them.
Not here: HTTP; persistence of transactions (the route does that).

### M3-T06 · Run route, streaming, metering
Owns: `apps/builder/src/app/api/runs/**`, `apps/builder/src/app/api/settings/**`, `apps/builder/src/server/runs/**`, `packages/harness/src/usage.ts`, `apps/builder/next.config.ts` (env loading only)
Depends on: M3-T04, M3-T05, M1-T04
Parallel: no
Read first: `docs/harness.md` (Keys, Usage); `docs/architecture.md` (State and persistence)
Goal: Runs reachable from the browser as a stream, recorded and metered.
Deliver:
- `POST /api/runs` returning a stream of `RunEvent`s; keys from the request header or the environment; aborts when the client disconnects or calls the cancel route.
- Accepted operations are committed to the project as one transaction with the run's summary; the project lock holds for the run.
- `runs.jsonl` records per run; a usage summary route.
- Settings routes: which providers are available (never returning a key), `testConnection`.
- The app reads `.env.local` from the **repository root**, where `.env.example` and the documents tell people to put it. Next.js only loads env files from `apps/builder`, so load the root files explicitly (see `docs/decisions.md`, "Keys file lives at the repository root").
Accept:
- With a key only in the root `.env.local` (a test uses a marker value in a temporary root), the settings route reports that provider as available.
- An integration test streams a mock build and finds the transaction and the run record afterwards.
- Disconnecting mid-stream cancels the run and leaves one valid transaction.
- A second run on a locked project is refused with a plain message.
- No route response, log line or file contains a key (a test runs a mock flow with a marker key and greps everything written).
- Requests from another origin are refused.
Not here: client code.

### M3-T07 · Evaluation suite
Owns: `packages/harness/src/evals/**` (except the spike), root `eval` script
Depends on: M3-T05
Parallel: yes
Read first: `docs/harness.md` (Evaluation)
Goal: A repeatable answer to "does it work, on every provider?" *live*
Deliver: the five suites in the doc with their fixtures; a runner with `--provider` and `--suite`; a JSON and a Markdown report under `.eval-results/`; the mock run wired into `npm run verify`.
Accept:
- `npm run eval -- --provider mock` passes and runs in under a minute.
- The locality suite detects a deliberately leaky run (a test injects one).
- The report shows, per suite: pass rate, rejected operations, repairs, tokens and time.
- *Live:* both providers run; the reports are committed under `docs/reports/evals/` and summarised in the gate report.
Not here: tuning prompts to pass (that happens through fix tasks at the gate).

---

## Gate M3

**Read yourself, in full:** the public API in `index.ts`; both real provider files; `guard.ts`; the rule text; the `build` and `edit` runs; the run route's key handling.

**Run:** `npm run verify`; `npm run eval -- --provider mock`; with keys, the same for `anthropic` and `openai`.

**Demo:** with `curl`, run interview → sitemap → brand → build on the mock and read the stream; then one scoped edit; cancel a build half-way and check the project.

**Check:**
- The grep for provider names passes.
- With live keys: both providers pass every suite, or each gap has a number and a fix task. Without: the report's first line says the harness is unverified live, and lists exactly what to run when keys exist.
- Tokens and time per build and per edit, by provider, are in the report.
