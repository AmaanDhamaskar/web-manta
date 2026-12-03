# The AI harness

**`packages/harness` turns a request ("build this site", "make this section warmer") into validated operations on the site model, using whichever provider the owner has a key for.** Nothing outside this package knows which provider answered.

## What it must guarantee

1. **Provider-agnostic.** Anthropic and OpenAI work today; adding a third is one new file in `providers/`. No prompt, schema or feature may rely on something only one provider has without a fallback.
2. **Operations only.** The model's output becomes site-model operations, validated on the server before anything renders. Invalid output is repaired or rejected, never shown.
3. **Local.** An edit run cannot touch anything outside its scope.
4. **Stoppable and safe to interrupt.** Any run can be cancelled; what was applied stays applied as one undoable transaction.
5. **Runs with no keys.** The mock provider is a real provider, used by every test and by demo mode.
6. **Measured.** Every run records provider, model, tokens, duration and outcome.

## Layout

```
packages/harness/src/
  index.ts            the public API: createHarness, run, types
  config.ts           roles → model choices; defaults; validation
  models.ts           the model table: ids, capabilities, per provider
  providers/
    anthropic.ts      the only files that import a provider SDK
    openai.ts
    mock.ts
    index.ts          registry; resolves a ModelChoice to a callable model
  runs/               one module per run kind (interview, sitemap, brand, build, edit, variations, copy)
  prompts/            provider-neutral prompt text and context builders
  catalogue.ts        the block catalogue as the model sees it, generated from block definitions
  transport.ts        the simple schemas sent to models; mapping to and from real operations
  guard.ts            validation, repair loop, scope check
  errors.ts           provider errors → plain-language errors
  usage.ts            metering
  evals/              the evaluation suite and its fixtures
```

## Public API

A sketch; the implementation may refine names, not the shape.

```ts
type ProviderId = "anthropic" | "openai" | "mock";
type Role = "planner" | "builder" | "editor" | "copywriter";

type ModelChoice = { provider: ProviderId; model: string; reasoning?: "low" | "medium" | "high" };
type HarnessConfig = { roles: Record<Role, ModelChoice> };

type Keys = Partial<Record<Exclude<ProviderId, "mock">, string>>;

type RunInput =
  | { kind: "interview"; brief: Partial<Brief>; answers: Answer[] }
  | { kind: "sitemap"; brief: Brief }
  | { kind: "brand"; brief: Brief }
  | { kind: "build"; site: Site; sitemap: Sitemap }
  | { kind: "edit"; site: Site; scope: Scope; instruction: string; history: ChatTurn[] }
  | { kind: "variations"; site: Site; sectionId: SectionId; count: 2 | 3; instruction?: string }
  | { kind: "copy"; site: Site; sectionId: SectionId; path: Path; action: "shorten" | "expand" | "rewrite"; tone?: string };

type RunEvent =
  | { type: "status"; text: string }                    // "Planning your pages", shown in chat
  | { type: "message"; text: string }                   // the assistant's words, streamed
  | { type: "question"; id: string; text: string; options?: string[] }
  | { type: "result"; data: unknown }                   // sitemap, brand or variations
  | { type: "op"; op: Op }                              // accepted and applied
  | { type: "op-rejected"; reason: string }             // dropped after repair failed; never rendered
  | { type: "usage"; inputTokens: number; outputTokens: number }
  | { type: "error"; error: PlainError }
  | { type: "done"; summary: string; transactionId?: string };

harness.run(input: RunInput, opts: { keys: Keys; config: HarnessConfig; signal: AbortSignal }): AsyncIterable<RunEvent>
harness.testConnection(provider, key): Promise<{ ok: true } | { ok: false; error: PlainError }>
harness.availableProviders(keys): ProviderId[]
```

## Providers

- Built on the Vercel AI SDK. Each provider file creates its provider with an explicit key (`createAnthropic({ apiKey })`, `createOpenAI({ apiKey })`) and returns the SDK's language-model object for a model id. Before writing these files, read the current AI SDK documentation and the installed agent skill at `.claude/skills/ai-sdk/` (installed in M0-T04; do not install it again); the SDK has had breaking changes between major versions. Where that skill and this project's rules disagree (the gateway, `ToolLoopAgent`, client-side hooks, DevTools), the project's rules win: see `docs/decisions.md`, "Agent skills installed".
- Never pass the SDK a bare `"provider/model"` string. That form goes through Vercel's gateway and needs a different key.
- `mock.ts` implements the same interface with scripted replies: deterministic operations for each run kind, driven by fixtures, including scripted failures (invalid output, a rate limit, an out-of-scope operation) so the guard and the error paths are tested.
- `models.ts` lists, per provider, the models offered in Settings and what each can do:

  ```ts
  type ModelInfo = { id: string; label: string; tier: "strong" | "fast"; reasoningControl: boolean; imageInput: boolean };
  ```

  **Look the ids up when you write this file; do not write them from memory.** At the time this document was written, Anthropic's current API ids were `claude-opus-5-5`, `claude-sonnet-5-5` and `claude-haiku-5-5`; confirm them, and find OpenAI's current ids, from each provider's models documentation. Record what you found and the date in `docs/decisions.md`.

### Roles and defaults

| Role | Used for | Default tier |
| --- | --- | --- |
| `planner` | Interview questions, sitemap, brand proposal | strong |
| `builder` | Writing each page of the first build | strong |
| `editor` | Scoped edits, variations | strong for site-wide scope, fast for a single section |
| `copywriter` | Shorten, expand, rewrite a piece of text | fast |

The default configuration picks, for whichever provider has a key, that provider's `strong` and `fast` models. If both have keys, Settings chooses one provider for all roles; an advanced area lets each role be set separately. The configuration is validated: a role may not point at a provider with no key.

### Keys

Resolved per request, in this order:

1. A key the owner entered in Settings. It is stored in the browser only and sent to the app's own API routes in a request header.
2. `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` from the server environment (`.env.local`).
3. Neither: the mock provider, and the interface says it is in demo mode.

A key is never written to disk by the server, never logged, never placed in a project file, a run record or an error message. Error text from a provider is scrubbed for anything that looks like a key before it is shown or stored. The app is a local tool in v0; the API routes refuse requests whose origin is not the app itself.

## How a run works

```
input ─► build context ─► call model (stream) ─► transport output
                                                     │
                              ┌──────────────────────▼─────────────────────┐
                              │ guard: parse → map to Op → scope check →    │
                              │        applyOp (validates) ── ok ──► emit op│
                              │                 │ fails                     │
                              │                 └► tell the model what was  │
                              │                    wrong; up to 2 repairs;  │
                              │                    then emit op-rejected    │
                              └─────────────────────────────────────────────┘
```

### Context

Built by code in `prompts/`, never ad hoc at the call site:

- the brief and the brand's voice;
- the **catalogue**: for each block, its purpose, layouts and fields, generated from the block definitions so it cannot drift from the schemas;
- for a build: the approved sitemap and the pack's guidance for this page;
- for an edit: the selected node in full, an outline of the rest of the page (block types and headings only), and the last few chat turns;
- the rules: write for this business, never invent testimonials, flag any fact not in the brief as unconfirmed, do not change the brand unless asked, stay inside the scope.

Context has a budget. An outline replaces full content when a page is large; the catalogue is filtered to the blocks relevant to the run.

Prompts are plain text with no provider-specific syntax, and each prompt has tests that run it through both providers' request builders.

### Transport

Providers accept different subsets of JSON Schema for tools and structured output, and block properties are a large union. So the schema **sent to the model** is deliberately simple: objects, arrays, strings, numbers, booleans and enums, with a `type` field to tell operations apart and block properties carried as a plain object. The **strict** validation happens on the server, against the real Zod schemas, and failures go back to the model as a readable message naming the field.

Whether operations travel as tool calls or as structured output, and whether one call carries many operations, is decided in task M3-T03 by measuring both approaches on both providers. The decision and the numbers go in `docs/decisions.md`.

### Run kinds

| Kind | Role | Returns | Notes |
| --- | --- | --- | --- |
| `interview` | planner | `question` events, or a completed `Brief` | At most five questions over the whole interview; stops early when the brief is good enough |
| `sitemap` | planner | `result`: pages, each with an ordered outline of sections (block, purpose) | Starts from the pack's sitemap when a pack matches |
| `brand` | planner | `result`: a `Brand` | Must pass the token contrast check; the harness fixes or retries if not |
| `build` | builder | `op` events | Brand first, then header and footer, then one model call per page, in order. A failed page is retried once, then left with its outline as empty sections and reported |
| `edit` | editor | `op` events, then `done` with a summary | Scope enforced; one transaction |
| `variations` | editor | `result`: two or three alternative sections | Nothing is applied until the owner picks one |
| `copy` | copywriter | one `setProp` | |

### Limits and cancellation

Each run has a ceiling on model calls, output tokens and wall-clock time, set in `config.ts`. Hitting one ends the run with what was applied and a plain message. The `AbortSignal` is passed through to the SDK; on abort the run emits `done` with the partial transaction.

## Errors

Provider and network failures are mapped once, in `errors.ts`, to a small set the interface can explain:

| Kind | Said to the owner | Offered |
| --- | --- | --- |
| `bad-key` | "That key was not accepted." | Open Settings |
| `no-credit` | "The AI account has run out of credit or hit its spending limit." | Link to the provider's billing page; switch provider if another key exists |
| `rate-limited` | "The AI service is busy. Trying again in a moment." | Automatic retry with backoff, then a Retry button |
| `overloaded` | "The AI service is having trouble right now." | Retry; switch provider |
| `too-long` | "That is more than the AI can take in at once." | Suggest selecting a smaller part |
| `refused` | "The AI declined that request." | Rephrase |
| `network` | "Could not reach the AI service. Check your connection." | Retry |
| `invalid-output` | "The AI's answer did not fit the site, so nothing was changed." | Try again |

No status codes, provider names in error titles, or raw error text reach the owner. The raw error (scrubbed of keys) is kept in the run record for debugging.

## Usage

Every run appends a record to the project's `runs.jsonl`: run kind, role, provider, model, input and output tokens, duration, operations accepted and rejected, outcome. Settings shows a simple total per project. There is no billing in v0; the numbers exist so a cost budget can be set later.

## Evaluation

`npm run eval -- --provider <mock|anthropic|openai>` runs fixed cases through the harness and writes a report.

| Suite | Cases | Passes when |
| --- | --- | --- |
| Build | 10 briefs across the three packs and three unrelated businesses | Every site is valid; no page left empty; no invented testimonials; every invented fact is flagged |
| Locality | 20 scoped edit requests | Nothing outside the scope changes in the site model, checked by diffing it before and after |
| Edit quality | 15 edits with a checkable outcome ("add a third pricing plan", "remove the phone number") | The outcome holds in the resulting model |
| Brand | 10 briefs | Every proposed brand passes the contrast check |
| Robustness | Scripted bad replies, a cancelled run, a wrong key | The model is unchanged or holds one clean transaction; the right error kind is raised |

The mock run is part of `npm run verify`. Live runs need `LIVE=1` and read `LIVE_ANTHROPIC_API_KEY` and `LIVE_OPENAI_API_KEY`. **Parity is a requirement:** a change to a prompt or to the transport is not finished until both live providers pass, or the gap is written up in the milestone report with numbers.

## Adding a provider later

1. Add `providers/<name>.ts` implementing the provider interface.
2. Add its models to `models.ts` with their capabilities.
3. Run the evaluation suite. Fix the transport or prompts in a provider-neutral way if it fails; do not add provider-specific branches outside `providers/`.
