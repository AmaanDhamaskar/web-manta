# M1 · Site model

**Outcome:** the typed site model, its operations and history, and a file-backed project store with an API. Everything after this milestone stands on these interfaces, so the gate review is the most important one in the build.

> **Carried forward from M0** (see `docs/decisions.md`, "Lint and test tooling choices"):
> - `packages/site-model` loads no ambient types and may import only `zod`. There is no `crypto.randomUUID`, `structuredClone`, `setTimeout` or `process` there, by typecheck and by lint. Ids and clocks are computed purely or passed in.
> - Test files may import `vitest` and anything in the package's own `devDependencies` (add a property-testing library there). Shared test helpers go under `src/testing/**`, which gets the same allowance.
> - Tests run in Node and import Vitest's functions explicitly. `*.test.ts` and `*.test.tsx` are both collected.
> - **Before adding `packages/site-model/src/fixtures/`:** `tooling/boundaries/no-rule-switches.test.ts` (around line 161) fails for any linted file inside a folder named `fixtures`, which was meant only to keep the lint fixtures under `tooling/boundaries/fixtures/` out of the guard. M1-T01 narrows that assertion to paths starting with `tooling/boundaries/fixtures/` and shows the guard still fails if a boundary fixture is linted.

---

### M1-T01 · Schemas, ids, registry interface
Owns: `packages/site-model/src/schema/**`, `packages/site-model/src/ids.ts`, `packages/site-model/src/registry.ts`, `packages/site-model/src/fixtures/**`, `packages/site-model/src/index.ts`, `packages/site-model/package.json` (the `zod` dependency and the `./fixtures` entry point), `package-lock.json`, `eslint.config.mjs` (the `./fixtures` entry in the boundary rows), `tooling/boundaries/fixtures/**` (fixtures for that entry), `tooling/boundaries/no-rule-switches.test.ts` (one assertion, see the note above), `docs/site-model.md`, `docs/decisions.md` (entries)
Depends on: M0
Parallel: no
Read first: `docs/site-model.md` in full
Goal: The Zod schemas and types for a site, and the interface blocks will implement.
Deliver:
- Schemas and inferred types for `Site`, `Brief`, `Page`, `Section`, `Brand`, `Asset`, `UnconfirmedFact`, and the shared value types `Link`, `Image`, `RichText`.
- Id generation with the prefixes in the doc; a `tempRef → id` mapper for AI-supplied references.
- `BlockDefinition`, `Tweak` and `BlockRegistry` interfaces. A helper for attaching a plain-language label and help text to every schema field, and a function that reads them back (the inspector and the catalogue will both use it).
- A small test registry (three toy blocks) and two fixture sites: a five-page bakery and a one-page minimal site. They are exported from a second entry point, `@builder/site-model/fixtures`, so the tests of every package can use them and no product bundle carries them; the boundary table allows that entry wherever it allows `@builder/site-model`.
- `createEmptySite(brief)`.
Accept:
- Both fixtures parse; a table of at least fifteen malformed sites each fails with the expected error path.
- Types are inferred from schemas (no hand-written duplicate types).
- The package imports only `zod`.
- Every section of both fixture sites names a block and layout in the test registry and its props pass that block's schema (a test, not yet a product function).
- `docs/site-model.md` matches the code where they differ, including every shape the document left open (the `Asset`, `Tweak` and font and colour formats, how ids get their random part, how `createEmptySite` gets its header, footer and home page).
Not here: operations, validation across nodes, storage.

### M1-T02 · Operations and inverses
Owns: `packages/site-model/src/ops/**`
Depends on: M1-T01
Parallel: no
Read first: `docs/site-model.md` (Operations, Scope and locality)
Goal: Every change to a site as a pure, validated, invertible operation.
Deliver:
- The `Op` union as a Zod schema, and `applyOp(site, op, registry)` returning the new site and the inverse operations, or a typed `OpError` with a plain-language message and, for property errors, the field path.
- `touches(op, site)` returning the nodes an operation affects.
- `setLayout` preserving shared properties; `setProp` and the item operations validating the result against the block's schema.
- `brand-locked` rejection for AI-originated `setBrand` (the actor is a parameter).
Accept:
- For every operation type: a test that applies it, applies the inverse, and gets a site deeply equal to the original.
- For every error kind: a test that triggers it and checks the message is a sentence a non-technical person could act on.
- The input site is never mutated (tests freeze it deeply).
- `touches` is tested for every operation type.
Not here: grouping operations, invariants across the whole site, persistence.

### M1-T03 · Transactions, history, invariants
Owns: `packages/site-model/src/history/**`, `packages/site-model/src/invariants.ts`, `packages/site-model/src/scope.ts`, `packages/site-model/src/color.ts`
Depends on: M1-T02
Parallel: no
Read first: `docs/site-model.md` (Transactions and history, Invariants, Scope and locality)
Goal: Undo that cannot fail, and a site that cannot become invalid.
Deliver:
- `applyTransaction` (all operations or none), `undo`, `redo`, a history cursor, named versions with restore.
- `checkInvariants(site, registry)` and its use after every transaction.
- `Scope` type and `isWithinScope(op, scope, site)`.
- `contrastRatio(a, b)` and `passesAA(...)` for colours (pure; the harness and the checks both use it).
Accept:
- A property-based test (fast-check): from a fixture, apply at least 200 random valid transactions, undo them all, and reach the original site; 1,000 runs pass.
- A transaction whose third operation fails leaves the site unchanged.
- Removing a page that another page links to fails with a message naming the links; removing it together with a fix in the same transaction succeeds.
- Each invariant has a test that breaks it.
- `isWithinScope` is tested for section, page and site scopes, and treats the brand as outside section and page scopes.
Not here: disk, HTTP, the editor.

### M1-T04 · Project store and API
Owns: `packages/site-model/src/store.ts` (the interface only), `apps/builder/src/server/store/**`, `apps/builder/src/app/api/projects/**`, `apps/builder/src/server/origin.ts`
Depends on: M1-T03
Parallel: no
Read first: `docs/architecture.md` (State and persistence)
Goal: Projects that persist on disk and an API the editor will use.
Deliver:
- `ProjectStore` interface; a file implementation under `BUILDER_DATA_DIR` (default `.data`) with the layout in the architecture doc, atomic writes, and migration on read.
- Route handlers: list, create, read and delete projects; post a transaction; undo; redo; list, create and restore versions; upload and serve an asset (images only, size-limited, type-checked by content).
- Every route validates its input with Zod, returns plain-language errors, and refuses requests from another origin.
- A per-project lock so two writes cannot interleave.
Accept:
- Integration tests cover each route's success and failure cases against a temporary data directory.
- A test kills a write half-way (simulated) and the project still loads in its earlier state.
- A path-traversal attempt in a project id or asset name is rejected.
- Loading a saved site with an older `schemaVersion` runs the (test) migration.
- Uploading a non-image, or an oversized file, fails with a clear message.
Not here: any UI; AI runs.

---

## Gate M1

**Read yourself, in full:** the `Site` schema, the `Op` union, `applyOp`'s signature and error type, `Transaction`, the invariants, `BlockDefinition` and `BlockRegistry`, the `ProjectStore` interface. Ask of each: will blocks (M2), the harness (M3), the editor (M4, M5), checks and export (M6) all be able to do their job through this, without a back door?

**Run:** `npm run verify`; the property test at 5,000 runs once.

**Demo:** with `curl`, create a project, post three transactions, undo twice, redo once, save a version, restore it; read the files under `.data/` and confirm they are what the doc says.

**Check:** `docs/site-model.md` describes the code as built.
