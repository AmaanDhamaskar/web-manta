# v0 scope: the builder harness

**v0 is the core loop, end to end, for one person on one machine: brief, build, edit, check, export.** It runs locally on Next.js with the owner's own Anthropic or OpenAI API key. It is the first of four stages; the full product is described in `docs/product-spec.md`.

The person it is built for has never made a website. That holds in v0 as much as later.

## In

| Area | What v0 includes |
| --- | --- |
| Brief | A chat brief: what the business is, what the site is for, tone, must-have pages. At most five clarifying questions, each skippable. A proposed sitemap (pages and section outlines) to approve, add to, drop from or reorder before anything is built |
| Build | The site streams onto the canvas section by section. The owner can stop it. Either provider can do it |
| Canvas | The current page shown live at desktop and mobile widths side by side; page switcher; zoom; a layers list of the page's sections |
| Chat edits | A request applies to whatever is selected (a section, a page, or the whole site). Two or three variations of a section on request. Every AI change is one undoable step with a plain summary of what changed |
| Direct edits | Click text to edit it. Replace an image and set its description. Reorder, duplicate, hide and delete sections. Swap a section's layout. A properties panel generated from each block's schema, in plain language. Tweaks (spacing, emphasis, alignment) that are instant and use no model |
| History | Undo and redo for every change, AI or manual. Named versions to return to |
| Brand | Colour, type, spacing and radius tokens. A brand proposed from the brief; presets; edit by hand. A contrast check on the tokens themselves. A lock so the AI cannot change the brand |
| Starter packs | Three, as data: restaurants and cafés, salons and wellness, home services. Each supplies a sitemap, section recipes and copy guidance |
| Blocks | Header and navigation, hero, features, gallery, testimonials, FAQ, pricing, team, call to action, contact with form, map and opening hours, menu (structured items), booking (link or embed to a provider), footer. Each with at least two layouts |
| Checks | On the model: missing image descriptions, heading order, contrast, broken internal links, facts the AI invented that the owner has not confirmed. On the rendered pages at mobile and desktop widths: an automated accessibility scan, horizontal overflow, small tap targets. Issues listed in plain language, pinned to the element, with one-click fixes where the fix is certain |
| Export | A React project as a .zip (Vite, React, TypeScript, React Router) that builds with `npm install && npm run build`. Static HTML as a .zip that works on any static host. The brand as DESIGN.md and CSS variables. A note listing anything that needs a service to work |
| AI harness | Anthropic and OpenAI behind one interface; roles mapped to models in configuration; a mock provider; keys from `.env.local` or entered in Settings; usage shown per project; an evaluation suite that both providers must pass |
| Projects | Several projects stored on local disk; a home screen that lists them |

## Out, and not to be added in v0

Sign-in and accounts. Billing, credits and plans. Publishing, hosting and domains. Collaboration, comments and roles. A CMS and collections. Working back ends for forms, booking and checkout (forms post to an address the owner sets; booking and payment are provider links or embeds). Imports from a URL, Google Business Profile, PDF, Figma or a logo. Image generation and stock photo search (v0 uses uploads and neutral placeholders). Voice. Localisation. An MCP server. Custom AI-written blocks. GitHub sync. A Next.js export variant. Multiplayer.

Anything on this list that a task appears to need is a reason to stop and report, not to build it.

## Acceptance scenarios

v0 is finished when these pass as browser tests on the mock provider, and S1 to S4 have also been run by hand on each live provider with the result recorded in the final report.

**S1. Brief to site.** From the home screen, a person types "A neighbourhood bakery in Leeds that takes cake orders by phone", answers or skips the questions, approves a five-page sitemap, and watches the site build. Every page renders at both widths with no validation errors and no empty sections.

**S2. Edits stay local.** With one section selected, the person asks for a change. Only that section changes: a comparison of the model before and after shows no difference outside the selection. This holds for twenty different requests in the evaluation suite, on both providers, with zero violations.

**S3. Hands-on editing without the AI.** With no API key present, the person edits a heading in place, swaps a section's layout, reorders two sections, changes the brand colour and undoes all four. Each step takes effect at once and the undo restores the earlier state exactly.

**S4. Switch providers.** In Settings the person switches from one provider to the other and repeats an edit. Nothing else in the interface changes.

**S5. Check and fix.** The person runs the check. A missing image description and a low-contrast colour are reported in plain language, each pinned to its element. One click fixes the contrast. The description is fixed by typing it.

**S6. Export.** The person downloads the React project and the HTML site. The React project builds with `npm install && npm run build` and no edits. The HTML site opens from a plain static server with every page, style and image working. Both look the same as the canvas.

**S7. Nothing breaks.** A wrong API key, a rate limit, a model reply that fails validation, a build stopped half-way, and a reload in the middle of a build each leave the project intact and show a message that says what happened and what to do.

**S8. A first-timer can do it.** Nowhere in S1 to S7 does the interface show JSON, a property name, a stack trace, an HTTP status code or a term from the avoid list in `docs/ui-guidelines.md`.

## Targets

From the product spec, to be measured in the final report:

- Brief to a five-page site ready to export in one sitting, without touching code.
- Any single edit changes only what was selected.
- Every exported page passes the automated accessibility scan and the brand's token rules.
- Exports build and run with no hand edits.
- Tokens and time per site and per edit are recorded for each provider, so a cost budget can be set in the next stage.
