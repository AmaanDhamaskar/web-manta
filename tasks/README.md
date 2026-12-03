# Build plan and status

**Eight milestones take the repository from empty to the v0 harness described in `docs/v0-scope.md`.** The orchestrator keeps this board current; it is the first thing a new session reads.

Status values: `todo`, `in progress`, `in review`, `done`, `blocked`. When a task is done, add its commit hash.

## How to read a task

```
### M1-T02 · Title
Owns:        paths this task may change
Depends on:  tasks that must be done first
Parallel:    yes | no    (may run beside other "yes" tasks with separate owned paths)
Read first:  documents and code to read before starting
Goal:        one or two sentences
Deliver:     what must exist afterwards
Accept:      the checks a reviewer will run; all must hold
Not here:    what this task must not do
```

The **Accept** list is the contract. If a task turns out to be wrong, the orchestrator changes the task file and records why in `docs/decisions.md`; an implementer does not reinterpret it.

## Milestones

| | Milestone | Outcome | Gate checks |
| --- | --- | --- | --- |
| M0 | [Foundation](M0-foundation.md) | The workspace builds, tests and lints; UI tokens and base components exist; agent skills installed | Clean clone verifies |
| M1 | [Site model](M1-site-model.md) | Schema, operations, history and a file store, with an API | Undo property tests |
| M2 | [Blocks and rendering](M2-blocks.md) | Fourteen blocks, brand tokens, a live preview route, three starter packs | Every block scans clean at both widths |
| M3 | [AI harness](M3-harness.md) | Anthropic, OpenAI and mock behind one interface; every run kind; evals | Eval suite; no provider leaks |
| M4 | [Builder shell](M4-shell.md) | Home, settings, brief, sitemap approval, canvas, chat, streaming build | Scenarios S1, S4 |
| M5 | [Editing](M5-editing.md) | Select, edit in place, inspect, reorder, history, scoped AI edits, brand panel | Scenarios S2, S3 |
| M6 | [Checks and export](M6-checks-export.md) | Model and rendered checks; React and HTML export | Scenarios S5, S6 |
| M7 | [Finish](M7-finish.md) | Home demo, resilience, accessibility and language pass, final acceptance | Scenarios S1 to S8 |

## Status board

### M0 · Foundation
| Task | Status | Commit |
| --- | --- | --- |
| M0-T01 Workspace scaffold | done | 7759dab |
| M0-T02 Tooling and verify | done | 13483a4 |
| M0-T03 Continuous integration | done | f710908 |
| M0-T04 Agent skills: Stageshow and AI SDK | done | 9c989c8 |
| M0-T05 UI tokens, Tailwind and form controls | done | b7cde3d |
| M0-T06 Boundary guard hardening (split from M0-T02) | done | 7a52bbe |
| M0-T07 Overlays and the workspace shell (split from M0-T05) | done | 03c08dd |
| **Gate M0** | done: report in `docs/reports/M0.md` | |

### M1 · Site model
| Task | Status | Commit |
| --- | --- | --- |
| M1-T01 Schemas, ids, registry interface | done | 2f26eb9 |
| M1-T05 A registry that refuses faulty definitions (added after M1-T01's review; runs before M1-T02) | done | 8e8a21a |
| M1-T06 Block definition additions (added after M1-T01's review; runs before M1-T02) | done | 4cb2607 |
| M1-T07 What M1-T06's review left (runs before M1-T02) | done | 53060cc |
| M1-T02 Operations on the site, its pages and its sections | done | 7aab7a8 |
| M1-T09 Operations inside a section (split from M1-T02 before it started) | done | fa6e713 |
| M1-T03 Invariants, the walker and scope | done | 4f10aac |
| M1-T10 Transactions and history (split from M1-T03 before it started) | done (five review rounds without approval; finished by M1-T11) | `0c4e50b` |
| M1-T11 A section that does not fit and shares its id (what M1-T10's fifth review left open) | done | `0c4e50b` |
| M1-T04 Project store on files (split in three before it started) | done | `e249525` |
| M1-T14 Store hardening (thirteen small points from M1-T04's reviews) | done | `47b7acf` |
| M1-T12 Pictures in the store (split from M1-T04) | done | `39ef12a` |
| M1-T13 Project API routes (split from M1-T04) | done | `627b881` |
| M1-T08 Site-model clean-up: schema and registry (items 1 to 8 and 12) | done | `4e9ff67` |
| M1-T16 Site-model clean-up: operations, invariants and history (items 9 to 11 and 13 to 17; split from M1-T08) | done | `e235fba` |
| M1-T15 App server clean-up (five small points from M1-T13's review, one message from M1-T16's) | done | `307c064` |
| **Gate M1** | done: report in `docs/reports/M1.md` | |

### M2 · Blocks and rendering
| Task | Status | Commit |
| --- | --- | --- |
| M2-T01 Block contract, registry, brand variables, renderer, primitives, the header block (split in two before it started) | done | `143c057` |
| M2-T07 The block gallery page, the browser scan, and the header tuned by it (split from M2-T01, then in three) | done | `2f9bf4f` |
| M2-T09 The hero block (split from M2-T07) | done (five review rounds without approval; finished by M2-T11) | `1835a96` |
| M2-T11 The comment on the hero's shrinking column (what M2-T09's fifth review left open) | done | `1835a96` |
| M2-T12 The sample helpers' own entry point, and the gallery (split from M2-T10 before it started) | done | `6fbbb5c` |
| M2-T13 The longest-words hook: its messages, its guard's small points, the README's length (split from M2-T10 before it started) | done | `bd6ae5f` |
| M2-T10 The browser scan: what it wrongly reports and what it costs (from M2-T07's first review; split in three before it started) | done | `edd9964` |
| M2-T14 A picture still to add: its note in every block, and the scan that checks it (from M2-T10's first run of the long-note sample, and M2-T08 point 9) | done | `33aa49c` |
| M2-T15 A picture whose file fails to load, in the primitive (from M2-T08 points 3 and 9) | done | `679a483` |
| M2-T16 A picture whose file failed before the page's scripts ran, and the picture code's comments (from M2-T15's review) | done | `035c97d` |
| M2-T08 Small points from M2-T01's reviews: addresses, formatted text, structured data, the M0 placeholders (split from M2-T07; split in four before it started) | done | `7d67596` |
| M2-T17 The checks' small points: a test's own dependencies, the stylesheet check, `checkBlock`'s export scan and heading levels (split from M2-T08 before it started) | done | `ba2f4ef` |
| M2-T20 Each check `checkBlock` registers is held by a test (from M2-T17's first review) | done | `907a7eb` |
| M2-T18 The longest-words guard's small points and its messages; one test of the scan (split from M2-T08 before it started) | done | `eeef30b` |
| M2-T19 A text the owner must fill, and long words in headings (split from M2-T08 before it started) | done | `f3c93aa` |
| M2-T21 A space hidden in a link's address, and one README line (from the reviews of M2-T08 and M2-T17; split from M2-T19, then in three before it started) | done | `6d6156b` |
| M2-T24 The sample generator: a crash, a slow search, a number with no stated maximum (from M2-T18's reviews; split from M2-T21 before it started) | done | `c5f19fb` |
| M2-T22 The site model: a link's words with nothing a person can see, and the test for it under its own name (from M2-T19's first review; its point 2 moved to M2-T26) | done | `f16b9cc` |
| M2-T31 A browser test of the shell that pressed a button before the page could take presses (failed once on GitHub with no code change) | in progress | |
| M2-T02 The features block (Content blocks A, split in five before it started: this, M2-T27, M2-T28, M2-T29 and M2-T30) | todo | |
| M2-T27 The gallery block (split from M2-T02 before it started) | todo | |
| M2-T28 The testimonials block (split from M2-T02 before it started) | todo | |
| M2-T29 The faq block (split from M2-T02 before it started) | todo | |
| M2-T30 The pricing block (split from M2-T02 before it started) | todo | |
| M2-T03 Content blocks B | todo | |
| M2-T04 Menu and booking blocks | todo | |
| M2-T05 Preview route and bridge | todo | |
| M2-T06 Brand presets and starter packs | todo | |
| M2-T23 Long compounds in headings: hyphenate from a high limit, or not (from M2-T19's reviews) | todo | |
| M2-T25 The guard and a picture's file; the advice's rare cases (from M2-T18's reviews; split from M2-T21 before it started) | todo | |
| M2-T26 A page's title and a site's name with nothing a person can see (M2-T22's point 2, moved after its first run) | todo | |
| **Gate M2** | todo | |

### M3 · AI harness
| Task | Status | Commit |
| --- | --- | --- |
| M3-T01 Providers, models, keys, errors | todo | |
| M3-T02 Catalogue, context and prompts | todo | |
| M3-T03 Transport and guard | todo | |
| M3-T04 Planning runs: interview, sitemap, brand | todo | |
| M3-T05 Working runs: build, edit, variations, copy | todo | |
| M3-T06 Run route, streaming, metering | todo | |
| M3-T07 Evaluation suite | todo | |
| **Gate M3** | todo | |

### M4 · Builder shell
| Task | Status | Commit |
| --- | --- | --- |
| M4-T01 Editor store, API client, home | todo | |
| M4-T02 Settings | todo | |
| M4-T03 Brief and sitemap approval | todo | |
| M4-T04 Canvas and streaming build | todo | |
| M4-T05 Chat panel | todo | |
| **Gate M4** | todo | |

### M5 · Editing
| Task | Status | Commit |
| --- | --- | --- |
| M5-T01 Selection | todo | |
| M5-T02 Text and pictures in place | todo | |
| M5-T03 Inspector: properties, layouts, tweaks | todo | |
| M5-T04 Section and page actions | todo | |
| M5-T05 History and versions | todo | |
| M5-T06 AI edits, variations, copy actions, unconfirmed facts | todo | |
| M5-T07 Brand panel | todo | |
| **Gate M5** | todo | |

### M6 · Checks and export
| Task | Status | Commit |
| --- | --- | --- |
| M6-T01 Model checks and fixes | todo | |
| M6-T02 Rendered checks | todo | |
| M6-T03 Check panel | todo | |
| M6-T04 Export: static HTML and brand files | todo | |
| M6-T05 Export: React project | todo | |
| M6-T06 Download flow | todo | |
| **Gate M6** | todo | |

### M7 · Finish
| Task | Status | Commit |
| --- | --- | --- |
| M7-T01 Home demo, empty states, pack cards | todo | |
| M7-T02 Resilience | todo | |
| M7-T03 Accessibility and language pass | todo | |
| M7-T04 Acceptance, guide, final report | todo | |
| **Gate M7** | todo | |
