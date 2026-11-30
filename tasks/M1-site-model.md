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

### M1-T05 · A registry that refuses faulty definitions
Owns: `packages/site-model/src/registry.ts`, `packages/site-model/src/schema/**`, `packages/site-model/src/fixtures/**`, `packages/site-model/src/index.ts` (exports), `docs/site-model.md` (Blocks and the registry, Labels and help text, and the sentences on reading, errors and `createEmptySite` that the items below change), `docs/decisions.md` (entries)
Depends on: M1-T01
Parallel: no
Read first: `docs/site-model.md` in full; `packages/site-model/src/registry.ts` and `src/schema/` as M1-T01 left them; the `docs/decisions.md` entries M1-T01 added
Goal: Close what M1-T01's reviews left open in checking block definitions and reading input, before anything is added to the interface. Nothing new for a block author to learn; only refusals that were missing.
Deliver:
- **No registry with a faulty definition can exist.** `createRegistry` runs `findFieldProblems` on every layout and refuses a block with an unlabelled, unbounded or value-changing field, with a message that names the block, the layout and the field.
- **A registry is checked with real values, not only by reading its schemas.** When a registry is created, each layout's starting content (`defaults()`) is validated through the same check `validateSection` applies, so a definition that changes or rejects its own starting content, or whose rule throws, is refused at start-up and not when a person first adds the section.
- **Small holes the M1-T01 reviews left in the field check:** a number field refuses `-0` (saving and reloading turns it into `0`); a string-like kind the check does not recognise is refused, as unknown checks are; a choice whose values look like whole numbers keeps the order it was written in.
- **Six minor findings from M1-T01's last review** (the reviewer's words, shortened; each fix needs a test that fails without it):
  1. `registry.ts`, `validateSection`: it reads `block`, `layout` and `props` from the caller's section again after the guarded read, so a getter that answers twice and throws the third time throws out of it, and a registry whose `get()` throws also escapes. Take the three from the validated copy and guard the registry call; then the document's "nothing … can throw out of these functions" is true as written.
  2. `schema/empty-site.ts`: the brief and brand are validated first and copied afterwards, so a value that reads differently the third time gives `ok: true` with a site that fails the site schema. Copy the candidate first, validate the copy, return the copy.
  3. `schema/empty-site.ts`: the font check reads `options.brand.type[role]` before anything validates the brand, so a brand with no `type` is reported as a fault in the builder at path `[]`, not as the ordinary problem at `["brand","type"]`. A malformed brand must reach the site parse and get its ordinary problem.
  4. `schema/problems.ts`: `issue.keys` from an unrecognised-keys issue goes into `Problem.path` unconverted, so an issue built in a `superRefine` can put an object, or something with a `toString` trap, into a returned path. Every step of a returned path is a string or a number.
  5. `schema/fields.ts`, `parsesAs`: only string keys are compared, so a clone of the shared link with an added symbol key is taken for a link. Compare symbol keys too, or make the document say string keys.
  6. Tests for five mutations that survive: `parsesAs` without the catchall comparison; without the key-count comparison; formatted text recognised by its mark alone; and either half of `copyPlain`'s array check (`a.length = 3` on `[1]`; `[1, , 3]` with an extra key). Suggested rows: a link clone with a loose catchall, one with an extra optional key, a `z.custom` whose parent is `richTextSchema`.
- **One way in.** `explainIssues` and `firstDifference` are exported, and a caller who runs `safeParse` and then `explainIssues` outside `parseWith` brings back the lazy-error throw M1-T01 closed. Decide: stop exporting them, or document `parseWith`, `parseSite` and `validateSection` as the only entry points and say why. `parsesAs` reads the schema instance's own writable `def` while Zod parses with its internal one; read the one Zod parses with, if it can be reached without relying on anything private that the installed version does not document, and say which in the decisions entry.
Accept:
- A registry with each kind of field problem is refused when created, with a message naming the block, the layout and the field. A registry whose starting content changes when read, is rejected by its own schema, or whose rule throws, is refused when created. Each has a test.
- `-0`, an unknown string-like kind and the order of number-like choices each have a test.
- Each of the six findings has a test that fails without its fix; the five named mutations each fail a test.
- No exported function of the package that reads a section or a site can throw because of the input, a schema, a message function or a registry (`createRegistry` is the one that is meant to throw); the document says exactly what is enforced.
- Both fixture sites and the toy blocks still pass everything; `npm run verify` passes.
Not here: anything new on `BlockDefinition` or the shared values (M1-T06); operations; invariants across nodes; a byte limit on raw input (M1-T04); detecting getters or symbol keys in input.

### M1-T06 · Block definition additions
Owns: `packages/site-model/src/registry.ts`, `packages/site-model/src/schema/**`, `packages/site-model/src/fixtures/**`, `packages/site-model/src/index.ts` (exports), `docs/site-model.md` (Shared value types, Blocks and the registry, Labels and help text, and the sentences the ten findings below name), `docs/decisions.md` (entries and the two sentences finding 5 and 6 name)
Depends on: M1-T05
Parallel: no
Read first: `docs/site-model.md` in full; `packages/site-model/src/registry.ts` and `src/schema/` as M1-T05 left them; the `docs/decisions.md` entries M1-T01 and M1-T05 added
Note: starting values for list items and optional fields go through the same read `createRegistry` gives starting content (`readExactly`), because rules on optional fields and list items are otherwise first met when a person adds one.
Goal: Finish the interface blocks will implement, with the four things M1-T01's review found it lacks, before operations and blocks are written against it.
Deliver:
- **A starting value for a new list item and for an optional field being switched on.** "Add an item" in the inspector (M5) and the AI's `insertItem` (M3) both need one, and block schemas carry no defaults. Decide where it lives (on the block definition, or beside the field's label) and have `createRegistry` check that every list and every optional field has one, and that each passes its schema through the same check M1-T05 applies to starting content.
- **A way to say a picture is decorative.** `Image.alt` may be empty only for a decorative picture, and the missing-description check (M6, scenario S5) must tell "decorative" from "forgotten". Decide how a block or a value says so, and what the model keeps.
- **One allow-list for link addresses.** A pure function that says whether an address is safe to put in a link (web, phone and email addresses; never script), used by the `Link` schema, and exported for the renderer of formatted text (M2), the checks and the exports, so formatted text cannot carry an address a `Link` would refuse.
- **Shared values for a bare web address and a bare email address.** A contact form's destination and the map and booking embeds (M2) each need an address with no label and no choice of kind; `Link` is the wrong shape and a hand-written pattern in each block is easy to get wrong. Export recognised values built on the same allow-list, which the field check accepts as themselves and the field reader describes, so no block writes its own address pattern.
- The toy blocks and both fixture sites updated to use all four.
- **Ten minor findings from M1-T05's review** (the reviewer's words, shortened; each code change needs a test that fails without it):
  1. `registry.ts`, `createRegistry`: starting content refused for a `-0`, for data that is not plain (a `Map`) or for a cycle is reported as "its defaults are refused by its own schema: …", which is not the reason; a cycle prints a 256-step path; the message ends in "..". Name the real reason, keep the path short, drop the extra full stop.
  2. `create-registry.test.ts`: "every problem in one message" has no test (keeping only the first problem survives). Add a row with two faulty fields and assert both appear.
  3. `schema/read-exactly.test.ts`: "an accepted value has been read exactly twice" is tested for `validateSection` only; running the `-0` walk over the caller's value in `parseWith` survives. Add a `parseWith` or `parseSite` test with a getter that throws on its third read.
  4. `schema/empty-site.test.ts`: the font check could go back to reading `options.brand` and every test would pass. Add a brand whose `type` answers differently, or throws, on its second read.
  5. `schema/problems.ts` (and `docs/site-model.md`, `docs/decisions.md`): the comment and both documents say a symbol in a path "becomes its description", but the code gives `"Symbol(hidden)"`; cutting the path at a symbol survives. Make code and words agree, and add a test.
  6. `schema/fields.ts`: the coercion check still reads the writable `.def`, so with `.def` overwritten `z.coerce.number()` passes the field check while Zod still coerces. Read the definition Zod parses with, as the rest of the check does.
  7. `docs/site-model.md`: "In a value that passes its schema [`-0`] can only be in a number field, so it is that field's problem, named by its label" is not true where the schema holds `z.unknown()` (a section's properties read by `parseSite`). Qualify it.
  8. `schema/problems.ts`: only the first `-0` is reported, so two take two rounds to fix; and a `-0` inside a key that does not belong is reported twice (the extra key, then the `-0` under it). Report every `-0` that is not under a path that already has a problem.
  9. `schema/fields.ts`: an author who wrote `z.hex()` or `z.hash()` is told it "is a custom text format (z.stringFormat("hex"))". Word the reason without assuming `z.stringFormat` was written.
  10. `docs/site-model.md`: still says "every message `explainIssues` writes", a name the document now calls internal. Say "every problem message".
Accept:
- A registry whose block lacks a starting value for a list or an optional field, or whose starting value fails or is changed by its schema, is refused when created. Each has a test.
- The field reader reports each list's starting item and each optional field's starting value; a test builds a new item from it and validates the section.
- A decorative picture with an empty description validates; a non-decorative one with an empty description is reported by a function the checks can call. Both tested.
- The address allow-list has accept and reject tables, including script and data addresses in mixed case and with leading whitespace or control characters.
- A block field using the shared web-address or email-address value passes the field check, is described as an address, and parses to itself; a hand-written format check is still refused, with a reason that names the shared value.
- Both fixture sites still parse and satisfy the document's invariants; `npm run verify` passes.
- `docs/site-model.md` describes all four.
- Each of the ten findings is closed; those that change code have a test that fails without the change.
Not here: operations, invariants across nodes, a renderer for formatted text, product blocks.

### M1-T07 · What M1-T06's review left
Owns: `packages/site-model/src/registry.ts`, `packages/site-model/src/schema/**`, `packages/site-model/src/index.ts` (one comment), `docs/site-model.md` (Shared value types, Link addresses, Blocks and the registry, Labels and help text, One way in), `docs/decisions.md` (the M1-T06 entries the findings name, and new entries)
Depends on: M1-T06
Parallel: no
Read first: `docs/site-model.md` (Shared value types, Link addresses, Blocks and the registry, One way in); `packages/site-model/src/schema/addresses.ts`, `fields.ts`, `values.ts` and `registry.ts` as M1-T06 left them; the `docs/decisions.md` entries marked M1-T06
Goal: Close the seven minor findings of M1-T06's last review and one gap it noted, so the next tasks build on documents that say exactly what the code does. A small task: no new interface.
Deliver (the reviewer's words, shortened; each code change needs a test that fails without it):
1. `registry.ts`, `thrownText`: it calls `error.message.trim()`, so an `Error` whose message is not text (`e.message = undefined`) makes `createRegistry` throw "Cannot read properties of undefined (reading 'trim')" instead of its own sentence. Check the message is text first; add a row.
2. `docs/decisions.md`, the decorative-picture entry: still says `isMissingDescription` is true when the description is "empty or only spaces and line breaks". Update it to the visible-character rule the code has.
3. `docs/site-model.md` and `docs/decisions.md`, web addresses: (a) say plainly what the second check refuses: a top-level name that is not A to Z letters once converted (`пример.рф`, `例え.テスト`, `xn--p1ai`), a one-letter top-level name, a label that starts or ends with a hyphen or is over 63 characters, a port over 65535; "a top-level name of letters" reads as if `.рф` were accepted. (b) Add the empty port (`https://example.com:`) to the list of what was accepted before and is refused now. (c) "only adds the rule that the host is a domain name" understates what the second check adds. Also say that a combining mark, like a lookalike letter, can make a name read as another. Add a "Revisit when" for top-level names in other scripts.
4. `schema/addresses.test.ts`: the accepted table has no host name containing a digit and none containing a combining mark, so refusing either survives every test. Add rows such as `https://bakery24.com`, `https://web1.example.com`, `https://हिन्दी.com`.
5. `schema/addresses.ts`: what the second check adds has no behavioural test (replacing its host rule with one that accepts any host survives; so does accepting an empty port). Add refused rows: `https://example.c`, `https://example.co1`, `https://-example.com`, `https://example.com:99999`, `https://[1::2::3]`, `https://example.com:`.
6. `docs/site-model.md` (One way in) and the comment in `src/index.ts`: "Each copies the input privately, contains every throw, and compares the result…" now follows the sentence about `isSafeLinkAddress` and `isMissingDescription` and reads as if those two copy and compare; the comment still says "the only ways in to reading a value". Make both exact.
7. `schema/fields.ts`, `startingValueAt`: `["items", -1]`, `["items", 1.5]` and `["items", null]` all report the list's starting item, though the document says "a path ending in a list position". Require a whole number that is not negative; add rows.
8. `schema/fields.ts`, `findFieldProblems` (a gap already there in M1-T05): a check's `when` option is not looked at, so `z.string().max(5, { when: () => false })` passes the field check and accepts 1,000 characters. Refuse a check that carries its own `when`, with a reason that ends with what to use instead, without refusing the checks Zod itself builds for the constructs the allow-list accepts (probe which of them carry a `when` in the installed version, and say what you found).
Accept:
- Each of the eight is closed; those that change code have a test that fails without the change, and the mutation is named in the report.
- Nothing that the allow-list, the address rules or `createRegistry` accepted before this task is refused after it, except a check with its own `when`; the toy blocks and both fixture sites still pass.
- `npm run verify` passes.
Not here: refusing loopback and private network addresses (a check in M6); starting values that name a page, a section or a picture (M1-T03); anything new for a block author.

### M1-T02 · Operations on the site, its pages and its sections
Owns: `packages/site-model/src/ops/**`, `packages/site-model/src/ids.ts` (the ref mapper's `resolve`, see below), `packages/site-model/src/index.ts` (exports), `docs/site-model.md` (Operations, Scope and locality), `docs/decisions.md` (entries)
Depends on: M1-T01, M1-T05, M1-T06, M1-T07
Parallel: no
Read first: `docs/site-model.md` in full (Operations, Scope and locality and Unconfirmed facts most closely); the `docs/decisions.md` entries marked M1-T01, M1-T05, M1-T06 and M1-T07
Goal: Every change to a site's structure as a pure, validated, invertible operation, and the frame the operations inside a section (M1-T09) are added to.
Deliver:
- The `Op` union as a Zod schema for the operations in this task: `setSiteName`, `setBrief`, `setBrand`, `addPage`, `removePage`, `movePage`, `updatePage`, `addSection`, `removeSection`, `moveSection`, `duplicateSection`, `setHidden`, the operation that replaces the shared header or footer, `addAsset`, `removeAsset`, `flagUnconfirmed`, `confirmFact`. And `applyOp(site, op, registry)` (with the actor as a parameter) returning the new site and the inverse operations, or a typed `OpError` with a plain-language message and, where the mistake is in a section's content, the field path. Built so that M1-T09 adds its five operations by adding cases, not by changing this task's code paths.
- `touches(op, site)` returning the nodes an operation affects, for every operation here.
- `brand-locked` rejection for AI-originated `setBrand`.
- **Deterministic.** The same operation on the same site gives the same result in the browser's working copy and on the server. Nothing in `applyOp` reaches a random source or a clock: an operation that creates a node carries its new ids (`duplicateSection` carries the new section id and the new fact ids).
- **The shared header and footer.** `addSection` takes a page id only. A separate operation replaces the header or the footer, validated with the block's placement. Removing, moving or duplicating a shared section is rejected with a plain message; decide and document whether one may be hidden.
- **Unconfirmed facts stay true.** Removing a section removes the facts that point into it, and the inverse restores them; duplicating a section copies its facts under the new ids the operation carries; `flagUnconfirmed` and `confirmFact` are each other's inverse.
- **Reading an operation never throws.** An operation arrives from a model or a request and can hold a whole section. It is read through the package's guarded readers (`parseWith`, `validateSection`), and a ref mapper's `resolve`, which walks an operation before any schema has read it, returns a plain error for input that throws when read (a getter, a proxy) and for input that is not plain data. A `-0` in an operation's value is refused by the readers as an ordinary problem; do not convert it here.
- **Absent means absent.** Optional keys are deleted, never written as `undefined` (the schemas use exact optional properties), so an undo is strictly equal to the original.
Accept:
- For every operation type here: a test that applies it, applies the inverse, and gets a site deeply equal to the original.
- For every error kind: a test that triggers it and checks the message is a sentence a non-technical person could act on.
- The input site is never mutated (tests freeze it deeply).
- `touches` is tested for every operation type here.
- Round-trip tests compare with strict equality (`toStrictEqual`), which a key holding `undefined` fails; one test proves that a result with such a key would fail.
- Applying the same operation twice to equal sites gives strictly equal results (no id, time or order differs).
- For each rule above about shared sections and facts: a test, including the inverse.
- `applyOp`, `touches` and `resolve` return a plain error, never an exception, for an operation whose value throws when read; tested.
- `docs/site-model.md` (Operations, Scope and locality) describes the operations as built, and marks the five that M1-T09 adds as not yet built.
Not here: `setProp`, `insertItem`, `removeItem`, `moveItem` and `setLayout` (M1-T09); grouping operations, invariants across the whole site, persistence.

### M1-T09 · Operations inside a section
Owns: `packages/site-model/src/ops/**`, `packages/site-model/src/index.ts` (exports), `docs/site-model.md` (Operations, Scope and locality, Unconfirmed facts, and the sentence under Blocks and the registry that names `insertItem`), `docs/decisions.md` (entries), `docs/ui-guidelines.md` (one entry, see finding 5 below)
Depends on: M1-T02
Parallel: no
Read first: `docs/site-model.md` in full; `packages/site-model/src/ops/` as M1-T02 left it; the `docs/decisions.md` entries marked M1-T02 and M1-T06 (starting values)
Goal: Every change to a section's content as a pure, validated, invertible operation, in the frame M1-T02 built.
Deliver:
- `setProp`, `insertItem`, `removeItem`, `moveItem` and `setLayout`, added to the `Op` union and to `applyOp` and `touches`. Each validates the resulting properties against the block's schema for the section's layout, through `validateSection`.
- **Starting values.** A new list item with no value given, and an optional field being switched on, take the field's starting value (`startingValueAt`), as a fresh copy.
- **What `setLayout` keeps.** A property is shared when its key exists in both layouts' shapes and its value passes the new layout's field; every other property takes the new layout's starting value. The inverse restores the earlier content exactly.
- **Unconfirmed facts stay true.** Item operations shift the facts that point into the list; removing a value (an item, a property a new layout lacks) removes the facts under it; every inverse restores them. **An accepted operation does the same thing whoever sends it; the actor only decides what is refused.** So an edit never clears a fact inside `applyOp` because of who made it: undo and redo replay operations as the owner and must rebuild a site exactly, whoever made the first change. Instead a pure, exported function returns the `confirmFact` operations for the facts an edit clears (an edit at or above a fact's path; decide and document an edit below it), and M1-T03's `applyTransaction` adds them to an owner's transaction as operations of their own, so the stored transaction says everything that happened.
- **Deterministic, never throwing, absent means absent**, as M1-T02 established: no random source or clock; a plain error, never an exception, for a value that throws when read; optional keys deleted, never written as `undefined`. Paths handed to `describeFieldAt`, `labelAlong` and `startingValueAt` are ones `pathSchema` has accepted.
- **Who may clear a fact, and where a fact may point** (left open by M1-T02): `confirmFact` from the AI is refused with a plain message, because a flag says "the owner has not confirmed this" and only the owner can; decide and document whether a fact may point at a whole section's content (the empty path) and refuse a second fact at a place that already has one.
- **The site's language.** No operation changes `site.language`. Add one, or record in the document why v0 does not need it.
- **Six minor findings from M1-T02's review** (the reviewer's words, shortened; each code change needs a test that fails without it):
  1. `ops/patch.ts`, `ops/asset-ops.ts`, `ops/section-ops.ts`: when undo brings back a key that was removed, it goes at the end of its object, so the undone site matches strictly but not as JSON text (`setBrief` with `{ "location": null }` then its inverse moves `location`; `removeAsset` then undo puts the picture last in `site.assets`). Either put a returning key back in its schema's order (and a picture back at its place), or state in the document that nothing may compare or hash a saved site as text, or list pictures in stored order. Prefer restoring the order if it is cheap: M1-T04 writes sites to disk and a stable text is worth having.
  2. `ops/touches.ts`: `touches` for `removeAsset` with a picture the site does not have returns ok; `applyOp` refuses it with `unknown-node`, and the document says `touches` gives the error applying would give. Make it so; add it to the unknown-node table.
  3. `ops/read-op.ts`: `sectionsCarried` returns where sections are and the caller appends "props". `setProp` and `insertItem` carry section content in `value`, so they cannot exempt it from the `-0` check by adding a case. Return the content paths themselves and name the helper in the document's recipe for adding an operation.
  4. `ops/section-ops.ts`: no test shows a copy that brings the facts list to exactly 500 is accepted; changing `>` to `>=` survives. Add the boundary test.
  5. `ops/site-ops.ts`: both `brand-locked` messages point to a control called "Keep my look", which no document defines. Record the name in `docs/ui-guidelines.md` section 9 as the name of that control, so M5 builds it under that name.
  6. `docs/site-model.md`: "A test gives every other section content that throws when read and applies each kind of operation": the test covers 9 of 17 types. Extend the test to every type, including the five added here.
Accept:
- For each of the five operations: a test that applies it, applies the inverse, and gets a site strictly equal (`toStrictEqual`) to the original; `touches` is tested for each.
- For every error kind: a test that triggers it and checks the message is a sentence a non-technical person could act on, with the field path where the mistake is in a field.
- The input site is never mutated (tests freeze it deeply).
- For each rule above about starting values, layouts and facts: a test, including the inverse.
- For each of the five operations, the result and the inverse are the same for the owner and for the AI (a test over both actors); the function that lists the facts an edit clears is tested for edits at, above, below and beside a fact, and applying its operations after the edit and then the inverses restores the site strictly.
- Applying the same operation twice to equal sites gives strictly equal results.
- A value that throws when read gives a plain error; tested for each of the five.
- `docs/site-model.md` describes all the operations as built.
- `confirmFact` from the AI, and a second fact at the same place, are refused with plain messages; tested. Each of the six findings is closed; those that change code have a test that fails without the change.
Not here: grouping operations, invariants across the whole site, persistence.

### M1-T03 · Invariants, the walker and scope
Owns: `packages/site-model/src/invariants.ts`, `packages/site-model/src/walk.ts`, `packages/site-model/src/scope.ts`, `packages/site-model/src/color.ts`, the test files beside them, `packages/site-model/src/registry.ts` and `packages/site-model/src/create-registry.test.ts` (the one check on starting values and starting content below), `packages/site-model/src/index.ts` (exports), `docs/site-model.md` (Invariants, Scope and locality, and the sentences under Blocks and the registry about starting values), `docs/decisions.md` (entries)
Depends on: M1-T02, M1-T09
Parallel: no
Read first: `docs/site-model.md` in full (Invariants, Scope and locality and Operations most closely); `packages/site-model/src/ops/` as M1-T09 left it; the `docs/decisions.md` entries marked M1-T02 and M1-T09
Goal: A way to say, for any site, whether it is whole; a way to find every link, picture and piece of formatted text in it; and a way to say whether an operation stays inside what was selected. M1-T10 builds transactions on these.
Deliver:
- **One schema-directed walker**, exported for the invariants, the checks (M6) and the harness (M3): every link, picture, bare address and piece of formatted text in a section's props, each with its path, found from the block's schema and never by guessing at shapes.
- **`checkInvariants(site, registry)`**, returning every broken invariant as a plain-language problem that names things the way a person knows them. The invariants: ids are unique across the site; slugs are unique and exactly one page has the empty slug; every section's block exists in the registry, its layout exists on that block, its props pass that layout's schema and its placement fits where it sits (the header slot holds a header block, the footer slot a footer block, pages hold page blocks); every link to a page or a section points at one that exists (decide and document whether a link may point at the shared header or footer); every picture's asset exists in `assets`; every unconfirmed fact points at a section and a path that exist, no two facts point at one place and none at a whole section; the brand's fonts are in the registry's list. A link to a page or section that is gone is reported with a message naming where the links are.
- What `applyOp` already guarantees for its own result is listed in `docs/site-model.md` (Operations); `checkInvariants` checks everything, because a site also arrives from disk. Say what it costs on the bakery fixture and on a site with 200 pages, and whether M1-T10 can afford it after every transaction or needs a way to check only what a transaction touched; if the second, build it.
- **Starting values and starting content name nothing in a site.** `createRegistry` uses the walker to refuse a starting value (`start`) or starting content (`defaults()`) holding a link to a page or a section, or a picture with an asset id: no site has them yet, so the invariants would refuse the section the moment a person pressed "Add an item" (found in M1-T06's review). The message names the block, the layout and the field.
- **`Scope` and `isWithinScope(op, scope, site)`** on top of `touches`: a section, a page, or the whole site. The brand, the brief, the site's name and language and the pictures are outside every section and page scope. Replacing the shared header gives it a new id, so a scope on the header or footer is decided by place, not only by id. Decide and document what a section scope and a page scope let the AI do beyond content (hide or show the section, flag facts in it, change its layout; change a page's title, description and address; add, remove, move and copy sections on the page). It never throws, and gives the error `touches` gives for an operation that cannot be read.
- **`contrastRatio(a, b)` and `passesAA(...)`** for colours in the model's notation (pure; the harness and the checks both use them).
Accept:
- The walker is tested on every kind of field the toy blocks have, at depth (in list entries and optional groups), and finds every link, picture, address and formatted text in both fixture sites with its path.
- Each invariant has a test that breaks it and checks the message is a sentence a non-technical person could act on; both fixture sites and every site `applyOp` produces in the tests pass.
- A registry whose starting value or starting content names a page, a section or a picture is refused when created; tested for each of the three, in a list item and in an optional field.
- `isWithinScope` is tested for section, page and site scopes for every operation type, treats the brand as outside section and page scopes, and handles the shared header and footer by place.
- The colour functions are tested against known values (black on white is 21; the WCAG thresholds at their boundaries).
- Nothing here reads a clock or a random source, mutates its input or throws for input that throws when read; tested.
- `docs/site-model.md` describes all of it as built.
Not here: transactions, undo, redo and versions (M1-T10); disk, HTTP, the editor.

### M1-T10 · Transactions and history
Owns: `packages/site-model/src/history/**`, `packages/site-model/src/ops/apply.ts`, `packages/site-model/src/ops/read-op.ts`, `packages/site-model/src/ops/touches.ts` and `packages/site-model/src/ops/clears.ts` (only what reading an operation once needs, see below) with the test files beside them, `packages/site-model/src/index.ts` (exports), `packages/site-model/package.json` (a property-testing dev dependency), `package-lock.json`, `docs/site-model.md` (Transactions and history, and the sentences under Operations, Invariants and Unconfirmed facts this task changes), `docs/decisions.md` (entries)
Depends on: M1-T03
Parallel: no
Read first: `docs/site-model.md` in full (Transactions and history, Invariants, Unconfirmed facts most closely); `docs/architecture.md` (State and persistence, The AI harness); the `docs/decisions.md` entries marked M1-T02, M1-T09 and M1-T03, and "An accepted operation does the same thing whoever sends it"
Goal: Undo that cannot fail, and a site that cannot become invalid.
Deliver:
- **`applyTransaction`**: all of a transaction's operations or none. It applies them in order with `applyOp`, checks the invariants on the result (M1-T03), and returns the new site with the stored `Transaction` (its operations as applied and their inverse), or a plain-language error that says which operation failed and why, with the site unchanged. A transaction that breaks an invariant half-way is accepted if a later operation in it repairs it; one that ends broken is rejected whole.
- **Undo and redo** as new transactions that replay inverses, never rewriting the log; a history cursor that says what undo and redo would do next; named versions (snapshots of the whole model) with restore, which is itself a transaction that undo can reverse. Decide and document how restoring a version is expressed without a back door around the operation layer.
- Transaction ids, version ids and the time are passed in; nothing here reads a clock or a random source.
- **A build stopped half-way** keeps the operations already applied, as one transaction the owner can undo: give the harness a way to apply operations one at a time and close what it has as a transaction, with the invariants holding at the close.
- **An owner's edit clears the facts it covers, as operations.** `applyOp` does the same thing whoever sends an operation. `applyTransaction` for an owner's own transaction adds, after each edit inside a section, the `confirmFact` operations `factsClearedBy` returns for it, so the stored transaction holds them and undo and redo replay them exactly. The browser and the server run the same function and get the same transaction. An AI's transaction gets none, and undo and redo transactions get none.
- **Undo and redo replay as the owner** (otherwise undoing an AI's brand change after the owner locked the look is refused).
- **The AI cannot make a flag disappear while the value stays.** A removed value takes its facts with it, so an AI could drop a flag by removing an entry and inserting the same entry, or by switching a field off and on (found in M1-T09's review). Only the owner clears a flag: decide the rule for an AI's transaction (for example, it is rejected if a fact that existed before is gone while a strictly equal value is still in that section), with a message the harness's repair loop can act on, and say what it costs.
- **An operation is read once.** The same private copy goes to the scope check (through `touches`), to `factsClearedBy` and to `applyOp`, so a value that reads differently a second time cannot pass one check as one operation and be applied as another, and the operation is not copied and parsed three times. Change the functions in `ops/` only as far as that needs (for example a way to pass an operation that has already been read), keeping what they do for an unread operation.
- **A block that changed.** Undo of a removed section re-checks it against the registry of the day. Decide and document what happens when a block's definition changed between a change and its undo (the undo is refused with a plain message, and the history stays usable), and test it.
- **From M1-T03's reviews.** `checkInvariants(after, registry, { since: before })` equals the full check only when `before` passed the full check against the same registry and `after` was made from it by `applyOp`. So: a site loaded from disk gets the full check before it is used as a `before` (decide and document what a person can do with a site that fails it: the full check would otherwise reject every transaction until everything is fixed); when the registry may differ from the one the site was last checked against, use the full check; never pass `since` a site changed by any other route. Keep a comparison of the two checks in the property test. Three sentences in `docs/site-model.md` to correct: line about "undo and redo do, M1-T03" under Operations and "M1-T03's `applyTransaction`" under Unconfirmed facts (both are this task now), and the sentence under Invariants that tells review history ("That second way was missed in the first version…"), which belongs in `docs/decisions.md` only.
Accept:
- A property-based test (fast-check): from a fixture, apply at least 200 random valid transactions over every operation type, by the owner and by the AI, undo them all, and reach the original site strictly; 1,000 runs pass in `npm run test`, and the run count can be raised from the command line for the gate (5,000).
- A transaction whose third operation fails leaves the site unchanged and says which operation failed.
- Removing a page that another page links to fails with a message naming the links; removing it together with a fix in the same transaction succeeds.
- An owner's edit of flagged text clears the flag, undo brings the flag back, redo clears it again, each strictly equal to the site at that point before; an AI's edit of the same text leaves the flag. Tested.
- An AI's transaction that removes a flagged value and puts the same value back is rejected; the same transaction from the owner is accepted. Tested for a list entry and for an optional field.
- Undo then redo any number of times returns to strictly equal sites; undo after a new change does what the document says about the redo side; restoring a version and undoing it are exact.
- A stopped build's operations become one transaction that undo reverses exactly.
- Nothing mutates its input or throws for input that throws when read; the same inputs give strictly equal results in two runs.
- `docs/site-model.md` (Transactions and history) describes it as built.
Not here: disk, HTTP, the editor.

### M1-T11 · A section that does not fit and shares its id (what M1-T10's fifth review left open)
Owns: `packages/site-model/src/history/wholeness.ts`, `packages/site-model/src/history/versions.ts`, the test files under `packages/site-model/src/history/` (added tests only, and expected words that this task changes), `docs/site-model.md` (Transactions and history), `docs/decisions.md` (entries)
Depends on: M1-T10 (its work is in the working tree, uncommitted: five reviews, the fifth with one major left; this task closes it and the two are committed together once this task's review approves)
Parallel: no
Read first: `docs/site-model.md` (Transactions and history: "A site that is not whole", Versions); `packages/site-model/src/history/wholeness.ts` in full; the `docs/decisions.md` entry "M1-T10 stopped after five review rounds"
Goal: On a damaged site, a person who follows the builder's own advice is never sent between two refusals, including when the section that does not fit shares its id with another.
Deliver (the fifth reviewer's words, shortened; each code change needs a test that fails without it):
1. **Major.** `history/wholeness.ts` (the ids used twice dropped from the exempt set), with `docs/site-model.md` ("a person is never sent between the section's problem and its link's") and the `docs/decisions.md` bullet "A site with problems". When a section that does not fit shares its id with another section and comes first in the site, round 3's loop is back: a bakery where a stacked section on "Find us" reuses the hero's id and the hero's split layout is withdrawn; remove the cake page with every visible link fixed (accepted; the hero's link "Order a cake" is hidden); choose a layout for the hero, as its problem asks: refused, naming the link; remove the link: refused, "doesn't have that layout". Smallest fix, in `wholeness.ts` only: for an id used twice, key the exemption by the place of the copy that does not fit (`["pages", p, "sections", s]`, the first four parts of the place's path) and do not drop the id. Every operation by id reaches the first copy, so a fix that keeps the id lands at that place, while the other copy stays counted. The reviewer's prototype, about ten lines, is in the scratch directory named in the brief; it passed the history unit tests and both damaged walks. One case stays open by design and is documented: a page move in the same change that puts the copy that fits at the place of the one that does not.
2. `history/versions.ts`, `docs/site-model.md` (Versions): "First remove one of the two pages;" is refused when the first of the two is the home page ("No page is set as the home page…"). It works once another page is made the home page in one change, or when one change removes the page and makes the other copy the home page. Say so in the message ("…remove one of the two pages (if one is the home page, first make another page the home page);" or better words) and in the document.
3. `history/problems.test.ts`: no test covers a header that does not fit whose id a page section also uses; the mutation "an id used twice also clears the slot exemption" survives. The code is right; add the test.
4. `history/versions.ts`: "First make each of them its own:" is awkward for a person who has never made a website. Reword (for example "First deal with each pair:"), keeping every step it names true.
Accept:
- A test for the major in both orders (the copy that does not fit first in the site; the copy that fits first), each walked to a whole site by accepted changes that follow each problem's own message, with every step that is not final undone exactly.
- A link to a missing page set in the copy that fits is still refused without the owner's confirmation, for the owner and for the AI (round 4's finding stays closed); tested.
- The page step of the id-used-twice message is true when one of the two pages is the home page: the step it names is accepted and the version then comes back exactly; tested.
- The header test of item 3 exists and fails under the mutation named there.
- Nothing else changes: the history tests M1-T10 left pass untouched apart from expected words this task changes; the property test passes at 1,000 runs in `npm run test` and at 5,000 with `HISTORY_RUNS=5000`.
- `docs/site-model.md` and the decisions entries say what the code does, including the case left open in item 1.
Not here: anything else in `history/`; `findSection` (M1-T08); the property test's generator.

### M1-T04 · Project store on files (split in three before it started: this, M1-T12 and M1-T13)
Owns: `packages/site-model/src/store.ts` (the interface only), `apps/builder/src/server/store/**` (except `assets/**` and `images/**`, which are M1-T12's), `packages/site-model/src/index.ts` (exports), `apps/builder/package.json` (dependencies, if one is needed), `package-lock.json`, `eslint.config.mjs` and `tooling/boundaries/**` (only if the boundary table needs a row for `apps/builder/src/server/**`; say why), `.gitignore` (the data directory), `docs/site-model.md` (Versioning; "What M1-T04 stores" if the store departs from it), `docs/architecture.md` (State and persistence), `docs/decisions.md` (entries)
Depends on: M1-T10, M1-T11
Parallel: no
Read first: `docs/architecture.md` (State and persistence); `docs/site-model.md` (Transactions and history to the end, and "Key order" under Operations: undo does not restore the order of an object's keys, so nothing may compare or hash a saved site as text; write keys in a fixed order if a stable file is wanted)
From M1-T10 and M1-T11 (read `docs/site-model.md`, Transactions and history, to the end; "What M1-T04 stores" is written for this task):
- Store each `Transaction` and `Version` exactly as returned; read them back with `parseTransaction` and `parseVersion`. The undo and redo cursor comes from the log alone (`historyCursor(log)`); store nothing else for it.
- Order of writes: append the log line, then write the site atomically, then answer. The person is told a change succeeded only after both. On start, if the site is behind the log, bring it forward with `replayTransaction`; a last line that cannot be replayed was never confirmed to anyone: move it to a side file kept for inspection (do not delete it) and carry on from the saved site.
- Give every transaction and version an id the log does not hold (`undo` and `redo` refuse a reused id; `applyTransaction`, `closeTransaction` and `restoreVersion` are not handed the log, so the store must check).
- A site read from disk may have problems. It is still served and can be changed (a change is accepted when it adds no problem); the routes pass the history's errors on as they are. `final` (the owner's word that a change can't be undone) is an input of the transaction and restore routes, accepted only from the owner; no route sets it by itself.
- Keep the site and the registry object in memory between requests where you can: a site the history has not seen gets a full check (up to about 175 ms on the largest site) before its first change.
- An error's `problems` list is complete (not cut at 100); cut what a route returns to a sensible number and say how many more there are.
- The log is the server's own file and is trusted as such: `parseTransaction` checks shape, not truth.
- `npm run verify` now takes about four minutes (the site model's property test is about two and a half of them).
Goal: Projects that persist on disk, behind an interface a database can replace later.
Deliver:
- `ProjectStore` interface in `packages/site-model` (types only: no Node, no files): list, create, read and delete projects; apply a transaction; undo; redo; the undo and redo cursor; list, create and restore versions. It is written so M1-T12 can add pictures and M3 can add AI runs (an open transaction the harness adds to and closes or stops) without changing what is there. Every method that can fail returns a plain-language error a route can pass on; nothing throws for a missing or damaged project.
- A file implementation in the app, under `BUILDER_DATA_DIR` (default `.data`, ignored by git), with the layout in the architecture doc: atomic writes (temporary file, then rename), the order of writes and the recovery on start that "What M1-T04 stores" describes (including the side file for a last line that cannot be replayed), and migration on read by `schemaVersion`.
- The block registry, the clock and the source of ids are passed in when the store is made; the store itself names no block. Ids come from the site model's `newId` with a random source from the app.
- A per-project lock so two writes cannot interleave (one process; say what a second process would do).
- A limit on the size of every file read from disk, applied before anything is parsed (the site model's limits on lists and records run only after every entry has been read; M1-T01's reviews measured 120,000 problems from one malformed file), and a limit on how long a history may grow before the store says so in plain words (decide and document; do not truncate).
- A project id that is not one this store made is refused before any path is built from it.
Accept:
- Tests against a temporary data directory for every method: success, and each failure (unknown project, damaged `site.json`, damaged line in `history.jsonl`, a file over the size limit, a refused transaction leaves the files untouched).
- Apply three transactions, undo twice, redo once, save a version, make one more change, restore the version (restoring it with nothing changed since is refused as no change, by the site model's rule; test that too), then make a new store on the same directory: the site, the cursor and the versions are what they were, and the files are what `docs/architecture.md` and `docs/site-model.md` say.
- A test stops a write half-way at each step (log line appended but site not written; temporary file written but not renamed; a torn last log line) and the project loads in a state the document names, with nothing the person was told had succeeded lost.
- A last log line that cannot be replayed on start is moved to the side file and the project works; tested.
- A path-traversal attempt in a project id is refused; tested with `..`, a separator, an absolute path, an empty id and a very long id.
- Loading a saved site with an older `schemaVersion` runs the (test) migration, and the migrated site is what is served and saved next.
- A project file over the size limit is refused with a clear message before it is parsed.
- Two writes to one project started together do not interleave (the second sees the first's result); tested.
- No test writes outside its temporary directory; the repository has no `.data` after `npm run verify`.
Not here: pictures (M1-T12); HTTP (M1-T13); AI runs (M3); any UI.

### M1-T14 · Store hardening (the small points M1-T04's reviews left)
Owns: `apps/builder/src/server/store/file-store.ts`, `apps/builder/src/server/store/fs-seam.ts`, `apps/builder/src/server/store/messages.ts`, `apps/builder/src/server/store/index.ts`, the test files beside them, `packages/site-model/src/store.ts` (comments only), `docs/architecture.md` (State and persistence), `docs/site-model.md` ("What M1-T04 stores"), `docs/decisions.md` (entries)
Depends on: M1-T04
Parallel: no
Read first: `apps/builder/src/server/store/` in full; `docs/architecture.md` (State and persistence); the `docs/decisions.md` entries for M1-T04
Goal: Close what two reviews of the file store left, before pictures and routes are built on it. No new feature.
Deliver (each code change needs a test that fails without it):
- **From M1-T04's first review** (the reviewer's words, shortened):
  1. `file-store.ts`: notices about a change set aside or a history reset are lost if loading fails after the recovery step but before returning (the final stat, or the site write after a set-aside); the next opening finds a clean log, so the person is never told. Tell from the state on disk (a side file or damaged file newer than the last telling), or keep the notices in memory until they have been returned once.
  2. `file-store.ts`: a create stopped part-way leaves a folder in `tmp/` for good; nothing clears it. Clear old `tmp/` entries on start or on the next create; (M1-T12 extends this to `assets/`.)
  3. Creating `projects/`, `trash/` and `tmp/` for the first time is not followed by a flush of the data folder; add it.
  4. The store's process memory is shared across stores on one folder even when their limits, migrations or registry differ (only tests build stores like this). Key the memory by what differs, or refuse the second store plainly, or document it; decide.
  5. The cache checks only `history.jsonl` for changes behind the store's back; a `site.json` replaced from a backup is served stale and overwritten by the next change. v0 assumes no outside writer: document it under State and persistence, or check `site.json` too if that is cheap.
- **From M1-T04's second review** (approved with minors; the reviewer's words, shortened; point 6 is the one that matters):
  6. `file-store.ts` (rebuilding `project.json`): one read error (EIO, EMFILE, EACCES) on a good `project.json` counts as "unreadable", so the record is rebuilt and written over the good file; `createdAt` moves to the first log line's time, or to now when the history is empty or was reset. A newer builder's record is overwritten the same way, and whenever it is over 64 KiB, against the document's "One from a newer builder is refused, not overwritten". Only the creation time is lost today because settings are always `{}`; it becomes a major the day settings hold real data. Fix: on a read error or an over-limit file, serve the rebuilt record from memory and do not write it; write back only a file that was read and found missing, not JSON, the wrong shape, or naming another project.
  7. Listing now opens, and recovers, a project whose record cannot be read, and the change-set-aside or history-reset notice is then held only in memory: a restart between listing and opening loses it. The fix for point 1 above ("tell from the state on disk") must cover this path too.
  8. `messages.ts`: the list says "This site couldn't be read just now… Try again in a moment" for conditions that never pass (a folder in place of `site.json`, permissions, a read-only disk). Add what to do when it keeps happening.
  9. `createProject` and `deleteProject` still flush the projects folder inside the step whose failure they report: with a file system whose `syncDir` rejects after the rename, create says a new site couldn't be made although it exists (a retry makes a second), and delete says nothing was changed although the site is in the trash. Treat these flushes as `writeAtomic` now does. The decisions sentence "neither reports a change or a creation as failed when it stands" must hold for any `StoreFs`.
  10. Tests for three surviving mutations: listing without the lock (the lock is needed: a listing's recovery beside a commit could cut back a line being appended); the three untested places that use the "couldn't be opened just now" message (the reset, the site rewrite after replay, stray temporary files); fixing a stale name when a project is opened.
  11. `packages/site-model/src/store.ts`: three stale comments (a project with a damaged description is rebuilt, not listed as damaged; the damaged-project code no longer covers a damaged description; a damaged site with a readable description is listed as ready and refused when opened).
  12. When the rebuilt record cannot be written back (a folder in its place, a read-only disk): every listing reopens all such projects once there are more than eight; `createdAt` changes at every restart for an empty or reset history; after a rename the cached record keeps the old name. Make the three consistent, or document them as what a read-only data folder costs.
  13. `fs-seam.ts`: a FIFO in place of `project.json`, or of any file the store reads, makes `listProjects` hang for good. Open without blocking and refuse anything that is not a regular file.
- Say in `docs/architecture.md` what survives a power cut and what may not (from the same review): where flushing a folder works (Linux), a change, a saved version, a new site and a delete are durable before the answer; where it is not supported, changes survive through the flushed log line, except the first change after a history reset, and a confirmed version or new site can vanish and a delete can come back.
Accept:
- Each of points 1 to 13 is closed as its text says, or decided otherwise with the reason in `docs/decisions.md`; each code change has a test that fails without it.
- Point 6: after a read of a good `project.json` fails once, the file on disk is byte-identical and the project is served; a record from a newer builder, or one over its limit, is never written over; tested.
- A file that is not a regular file in place of any file the store reads (a FIFO, a folder, a socket) is refused without waiting; tested with a FIFO and a time limit.
- The crash walks of M1-T04's reviewers (in the scratch directories named in the brief) are rerun: nothing confirmed is lost, and "notice lost after a failed open" no longer fails.
- Every test of M1-T04 still passes, changed only where this task changes expected words.
- `docs/architecture.md` says what survives a power cut and what may not.
Not here: pictures (M1-T12); HTTP (M1-T13); keeping the readable lines after a damaged history line (recorded as "revisit"); emptying or restoring from the trash.

### M1-T12 · Pictures in the store
Owns: `apps/builder/src/server/store/assets/**`, `apps/builder/src/server/images/**`, `apps/builder/src/server/store/file-store.ts`, `apps/builder/src/server/store/index.ts`, `apps/builder/src/server/store/messages.ts` and `apps/builder/src/server/store/fs-seam.ts` (the picture methods, their messages, and the seven points from M1-T14's review below) with the test files beside them (including `test-support.ts`), `packages/site-model/src/store.ts` (the picture methods only), `packages/site-model/src/index.ts` (exports), `apps/builder/package.json` (a dependency, if one is chosen), `package-lock.json`, `docs/architecture.md` (State and persistence), `docs/site-model.md` ("What M1-T04 stores", if pictures change it), `docs/decisions.md` (entries)
Depends on: M1-T14
Parallel: no
Read first: `docs/site-model.md` (the `Asset` shape, `addAsset` and `removeAsset` under Operations); `apps/builder/src/server/store/` as M1-T04 left it; the `docs/decisions.md` entry for M1-T04
Goal: An uploaded picture is checked, stored once, and enters the site through an operation like everything else.
Deliver:
- Store methods to add a picture from bytes and to read a picture's file. Adding is a transaction with an `addAsset` operation (undo removes the asset from the site); nothing reaches `site.assets` by another route.
- The picture's type is decided from its content, never from a name or a declared type: decide and document which types v0 accepts (at least PNG, JPEG, WebP and GIF; say what happens with SVG and why), and refuse everything else in plain words.
- Width and height are read from the file's header by a small reader in the app, or by a pinned dependency there; not in `site-model`. A file whose header lies or is cut short is refused.
- The hash is computed in the app's store. A file is stored once per hash under `assets/`, written atomically, and is not deleted while any asset in the site, in a saved version, or reachable by undo still uses it (decide and document when, if ever, v0 deletes a file).
- A limit on a picture's size in bytes and in pixels, applied before the whole file is held twice in memory.
- `clearStoppedWork()` and `removeStrayTemps()` in `file-store.ts` are where `assets/` is added, so a picture write stopped half-way leaves nothing behind. The marker files beside the log need no change for pictures.
- **Seven small points from M1-T14's review** (approved with minors; the reviewer's words, shortened; this task owns these files next):
  1. `file-store.ts` (where the markers are written): nothing in the tests checks that a marker is written before the step it stands for, which the whole mechanism rests on; moving it after the set-aside or after the reset passes every unit test. Add a test where the marker's append fails once: the opening fails, and the next opening must tell. One for a set-aside, one for a reset.
  2. `hardening.test.ts` ("…and the pipe is left"): it only checks that the name `project.json` is still in the folder; counting not-a-file as "wrong", so the pipe is replaced by a rewritten file, survives. Assert it is still a FIFO.
  3. `file-store.ts` (the reset): the flush the documents call required (between moving a damaged log aside and writing `after: null`) can be made best effort without any test failing. Test: a flush rejecting for the project folder during a reset fails the opening with the "couldn't be opened just now" message, and the next opening tells.
  4. Documents that say more than the code: `docs/architecture.md` says "a view and the list never show a stale name" (the list can, after two failed reads of the record in a row and a rename, or after a rename whose record write fails, until the project is next opened); "told twice" (a removal that keeps failing tells at every read from disk; `docs/site-model.md`'s "told again later" is right); "the one flush the store insists on" and the `syncDir` contract in `fs-seam.ts` (the working folder's flush before its rename also fails a creation; the decisions entry rightly says two); the cache drops a project when "the log" changes (now the log or the site); the power-cut paragraph leaves out that a marker is a new file only a folder flush makes durable, and that the data folder's own first creation is not flushed in its parent.
  5. `file-store.ts` (development only): a dev server running since before M1-T14 keeps the old store memory on `globalThis`, which has no `creating`; every create then fails with "Something went wrong" until the server restarts. Create it when missing.
  6. `messages.ts`: the last step of the "couldn't be opened just now" message ("if you saved a version of this site, you can carry on from that") follows "may be damaged or locked against changes", where starting a new site from a version would fail too. M1-T13 revisits the wording when it adds that route; note it there if you do not change it.
  7. `file-store.ts` (`settleRecord`): when a cached record was unread and a later read finds it wrong, `createdAt` is rebuilt from the log in memory (now, after a reset), while loading deliberately keeps the damaged log's first time. Make the two agree.
Accept:
- Tests against a temporary data directory: each accepted type is stored with the right type, width, height and hash; the same bytes uploaded twice give one file and two assets (or one: decide and test); a non-image, an image with a false extension, a cut-short file, an oversized file and a file with enormous declared dimensions are each refused with a clear message, and nothing is written.
- Adding a picture, undoing it and redoing it leaves the site and the files as the document says; the file is still there after the undo.
- The file a picture is read back from is byte-identical to what was uploaded, and reading a hash the project does not have is refused without building a path from the request.
- A test stops the write half-way and no asset points at a missing or partial file.
Not here: HTTP (M1-T13); resizing or re-encoding pictures; generating pictures.

### M1-T13 · Project API routes
Owns: `apps/builder/src/app/api/projects/**`, `apps/builder/src/server/origin.ts`, `apps/builder/src/server/http/**` (shared request and response helpers), `apps/builder/src/server/blocks.ts` (the one place the routes get their block registry from), `apps/builder/package.json` (dependencies, if one is needed), `package-lock.json`, `docs/architecture.md` (State and persistence: the API), `docs/decisions.md` (entries)
Depends on: M1-T04, M1-T12
Parallel: no
Read first: `docs/architecture.md` (State and persistence); `apps/builder/src/server/store/` as M1-T04 and M1-T12 left it; `docs/site-model.md` (Transactions and history: Errors); the Next.js documentation for route handlers in the installed version (16.4.6: look it up, do not rely on memory)
From M1-T04's review: a Vitest test that imports `@/server/store` fails with "Cannot find package 'server-only'"; `vi.mock("server-only", () => ({}))` in the test file fixes it (the guard itself works: a client component importing the store fails the build). A `StoreError`'s `detail` is for the server log only and is never sent. The store's messages for a full history, a damaged project and a long history tell the person they can start a new site from a saved version: this task adds that route (read the version, create a project from its site; pictures must come across with it), so the messages are not dead ends. Store methods are not re-entrant on one project: never call the store from inside another store call's callback. A notice (`notices` on a project view and a change result) counts as told once the store returns it: every route passes notices on, or they are lost for good. The "couldn't be opened just now" message offers carrying on from a saved version even where the disk refuses writes; revisit its wording when the route exists.
Goal: The API the editor will use, over the store.
Deliver:
- Route handlers: list, create, read and delete projects; post a transaction; undo; redo; list, create and restore versions; upload and serve a picture.
- Every route validates its input with Zod, returns plain-language errors in one shape (decide and document it; a refusal from the history is passed on with its message, the operation it names, and a cut list of problems with a count of the rest), and refuses requests from another origin (`server/origin.ts`; say what counts as the same origin in development and behind a proxy).
- A limit on the size of a request body, applied before it is parsed.
- A transaction posted over HTTP is the owner's: a client cannot claim to be the AI (M3 calls the store on the server). `final` is accepted only as an explicit field of the transaction and restore routes.
- The block registry the routes use comes from one module. Until M2 delivers real blocks it is the site model's test registry from `@builder/site-model/fixtures`; record that in `docs/decisions.md`, and M2 replaces that one module.
- Served pictures carry their real content type, `nosniff`, and a caching header that fits a file named by its hash.
Accept:
- Integration tests cover each route's success and failure cases against a temporary data directory: bad JSON, a body that fails validation (the message names what is wrong), an unknown project, a refused transaction (status and body as documented, files untouched), a request from another origin, a wrong method.
- A request body over the size limit is refused with a clear message before it is parsed; tested with a body that would be valid if read.
- A path-traversal attempt in a project id, a version id or a picture name in the URL is refused; tested.
- Uploading a non-image, or an oversized file, fails with a clear message.
- No route's error body contains a file path, a stack trace or an id the client did not send; tested for each failure above.
- With the app running (`npm run dev` or the production build) and `curl`: create a project, post three transactions, undo twice, redo once, save a version, restore it, upload a picture and read it back. The commands and their output are in the report, and the files under the data directory are what the documents say. Stop the server afterwards and leave no data directory in the repository.
Not here: any UI; AI runs; sign-in (there is none in v0).

### M1-T08 · Site-model clean-up before the gate
Owns: `packages/site-model/src/registry.ts`, `packages/site-model/src/schema/**`, `packages/site-model/src/ops/**`, `packages/site-model/src/invariants.ts`, `packages/site-model/src/scope.ts`, `packages/site-model/src/walk.ts`, the test files beside them (including `packages/site-model/src/create-registry.test.ts`), `docs/site-model.md`, `docs/decisions.md`
Depends on: M1-T13
Parallel: no
Read first: the `docs/decisions.md` entries marked M1-T07; `packages/site-model/src/schema/fields.ts` (the `when` rule)
Goal: One pass over the small points reviews leave in the site model's schema files after M1-T07, so they are closed before the gate and no task after M1 has to edit these files for them. The orchestrator adds to this list as M1-T02 to M1-T04 are reviewed and from the gate's own reading.
Deliver (the reviewer's words, shortened; each code change needs a test that fails without it):
1. `docs/decisions.md` (the M1-T07 entry), `schema/fields.ts` (the comment above `zodsOwnWhen`), `schema/fields.test.ts` (the comment over the pattern row): they say Zod's length `when` copied onto another kind of check "switches it off". That is true only where the value has no length (numbers, on/off, groups, pictures, links); on text and lists the check still runs, and the `when` is refused only because it is not Zod's own for that kind. Say that.
2. `docs/decisions.md`, `docs/site-model.md`, `schema/fields.ts`: a falsy `when` on a list's length check is said to be refused "where Zod calls it". Zod calls it only on a leading `.max()` or `.length()`; the code refuses it on every list length check. Say so.
3. `schema/fields.ts`: a size check on an accepted kind (`z.string().max(9).check(z.maxSize(3))`, a list's `z.maxSize(2)`) now gets the `when` reason, which is false and tells the author to do something impossible; before M1-T07 it got "uses a check this package does not accept (max_size)…". Judge the kind of check before its `when`, or teach `zodsOwnWhen` the size checks; add a row.
4. `schema/fields.test.ts`: the falsy-`when` rows for a list cover only `.max()`; narrowing the rule to `max_length` passes every test yet would let `z.array(x).max(5).length(2, { when: false })` through, and reading a 3-item list then throws. Add rows for a list's `.length()` and `.min()`.
5. `create-registry.test.ts`, "createRegistry and a borrowed when": its `validateSection` assertion cannot fail (the registry is built without the block). Drop it or say what it shows.
6. `schema/fields.ts`: the rewrapped comment on `startingValueAt` has a ragged line.
7. `schema/fields.ts`, `findFieldProblems` (noted in M1-T07's first review, there since M1-T01): a text or list limit of `Infinity`, or a number too large to be a limit, passes as "an upper limit". Refuse a limit that is not a finite whole number, with a reason that ends with what to use instead; say in the report whether anything accepted before is refused after.
8. The readers' message for a number far past a limit (noted in M1-T02's review): a list position of 2^53 is refused with "Use 9007199254740991 or less" although the limit is 30. Name the field's own limit.
9. `docs/site-model.md` (from M1-T09's review, decided by M1-T10 and M1-T11): `setLayout` is accepted on a section whose current layout the registry no longer has, and its inverse is then refused by the same registry. That stays: it is the fix for such a section ("Choose one of its layouts"), and the history accepts it only with the owner's `final`, because it could not be undone. Do not refuse it in `applyOp`. Make the Operations text exact (it says such a section is refused) and point to "A site that is not whole".
10. `ops/content-ops.ts`, `goesWithSetProp` (from M1-T09's review): `setProp` with no value removes the facts at the path even when the starting value written equals what is there, so the AI can clear a flag with one accepted operation that changes no content. Keep the facts when the value written is strictly equal to the old one; add a test.
11. Four test gaps from M1-T09's review (the behaviour is right; a mutation survives): inserting an entry whose own inner list is too long (`withListMessage`'s path guard); `factsClearedBy` giving applying's error for a list operation and for an operation outside a section; `setLayout` with `props` on the section's current layout; a block rule that throws at run time during a content operation giving `fault`.
12. The readers' message for formatted text over the shared limit (noted in M1-T09's review): a field with its own `.max(200)`, given more than 5,000 characters, says "Shorten it to 5000 characters or fewer"; the person shortens and is refused again. Name the field's own limit.
13. `invariants.ts` (from M1-T03's second review): `earlier()`'s `after` parameter is unused; drop it. And nothing tests that an unchanged header or footer is not read again (comparing a shared slot with the wrong slot survives every test; it costs time, never correctness): give the header a throwing getter in "does not read the content of a section a transaction did not change".
14. `docs/site-model.md` (Operations, "What applyOp refuses, and what it leaves to the invariants", from M1-T03's first report): the list names only links broken by removals. `applyOp` also accepts content that names a missing page, a missing section, a shared section or a missing picture (`setProp`, `insertItem`, `setLayout` with content, `addSection`, `addPage`, `replaceShared`); the invariants catch these. Add the line.
15. `invariants.ts` (messages), with tests in `ops/` (from the reviews of M1-T10 and M1-T11): when a damaged site uses a section id or a page id more than once, every operation by id reaches the first copy in site order (for sections: header, footer, then pages top to bottom), whichever the person meant. So the advice of a problem in a later copy ("Choose one of its layouts", "Choose another page for it, or remove the link", the same for a picture; for a page, "make another page the home page" when the only other page is its twin) lands on the first copy and is accepted without effect, and only the id problem's own advice leads out; no message says it must come first. In a reviewer's walk that followed section advice first, 18 of 140 damaged sites never reached a whole site (926 such accepted changes). Do not refuse edits by id on a shared id: the history's tests rely on "Choose one of its layouts" being accepted, with `final`, for the first copy, and nothing accepted before may be refused after. Instead make the messages lead out: a problem located in a section or page that is not the first to use its id says that this part can't be changed until the other part the builder can't tell apart from it is removed or replaced (in plain words, with that step named), and the shared-id problem is listed before the others. Tests for a section, a page, and a header or footer sharing an id with a page section; a test that pins which copy each operation that takes a section id or page id reaches; one line under Operations and under Invariants. The history's messages and `docs/site-model.md` already describe the search order; keep them true. The reviewers' walks with ids used twice and a repair phase are in the scratch directories named in the brief; rerun them and report how many damaged sites now reach a whole site by following the messages.
16. `docs/site-model.md` ("A site that is not whole", the open-case sentence) and the `docs/decisions.md` M1-T11 entry (from M1-T11's second review; documents only): the open case is wider than written. With three or more sections using one id and a page move in the same change that puts a copy that fits into the rank of the one that does not, that copy is left out of the count after the change while its earlier link or picture problems still count before it; so the same missing page or picture can then be added to another section using the id (the first copy, or the header) and is accepted for the AI without `final`. It shows as an ordinary problem and undo is exact. Say so in both places, and correct the decisions sentence "before it, the section that did not fit has no link or picture problems to count" (true only while the ranks stay put). Do not change `history/wholeness.ts`.
Accept:
- Each item is closed; those that change code have a test that fails without the change, and the mutation is named in the report.
- Nothing accepted before this task is refused after it, except what item 7 names; the toy blocks and both fixture sites still pass.
- `npm run verify` passes.
Not here: anything new for a block author; operations, history and the store.

---

## Gate M1

**Read yourself, in full:** the `Site` schema, the `Op` union, `applyOp`'s signature and error type, `Transaction`, the invariants, `BlockDefinition` and `BlockRegistry`, the `ProjectStore` interface. Ask of each: will blocks (M2), the harness (M3), the editor (M4, M5), checks and export (M6) all be able to do their job through this, without a back door?

**Run:** `npm run verify`; the property test at 5,000 runs once.

**Demo:** with `curl`, create a project, post three transactions, undo twice, redo once, save a version, restore it; read the files under `.data/` and confirm they are what the doc says.

**Check:** `docs/site-model.md` describes the code as built.
