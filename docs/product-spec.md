<!--
Exported on 2026-11-28 from the living document:
https://claude.ai/artifact/CnsXFg1DnUiqFwZpM1UY3X
That document is the source; this copy is for agents working in the repository.
Scope for the current build is docs/v0-scope.md, not this file. Where they differ, v0-scope.md wins.
Two diagrams in the original are not reproduced here.
Nine suggested edits were open on the document at export and are not included; the section
"Direction and build plan" states the decisions they follow from.
-->

# AI-Native Website Builder: Market Review & Product Spec

Nov 28, 2026 · @Mohammed Amaan Dhamaskar

## Introduction

Making a website is still split across three kinds of tool, and none of them takes a small business from a sentence of description to a live, on-brand, working site that it owns.

- **AI design canvases** (Claude Design, Google Stitch, Open Design) turn a prompt into polished screens in minutes. They stop at the mockup or prototype: the output is handed off to a coding agent, to Figma, or to a developer.
- **AI app generators** (v0, Lovable, Bolt, Figma Make) produce real React code. They are built for people who think in apps and prompts, so visual editing, brand control and business features (bookings, menus, payments) are thin.
- **Hosted site builders** (Wix, Squarespace, Framer, Webflow) have the templates, blocks, hosting and commerce. Their AI is added onto an older editor, and the site stays locked to their platform.

The idea reviewed here closes that gap: describe a site in chat and watch it take shape on a canvas, edit text and layout in place, apply the brand's design system, start from industry templates, drop in working blocks for forms, booking, menus and checkout, pass mobile and accessibility checks, and download clean React as a zip or static HTML.

The rest of this doc states the problem formally, maps the market feature by feature, specifies the product component by component, and ends with a critique of the idea and the changes I would make.

## Problem statement

**Small businesses, founders and the freelancers who serve them cannot turn a plain-language description into a live, on-brand, accessible website that they own and that actually does business: takes bookings, shows menus, collects leads and payments.**

Stated formally: for a non-technical owner who needs a marketing or transactional website, no single tool today (1) turns a brief into a complete multi-page site, (2) lets the owner refine it by direct manipulation as well as by chat, (3) holds every page to the brand's design system, (4) ships working business functions rather than visual placeholders, (5) checks mobile layout and accessibility before publishing, and (6) produces portable React code the owner can download, host anywhere or hand to a developer.

The review below found each of those six links broken somewhere:

- **Design canvases stop at the prototype.** Anthropic says it wants Claude Design to [stake a claim to the beginning of the design process](https://www.fastcompany.com/91561193/anthropics-updated-claude-design-gives-vibe-coders-more-control), not the end. A UX Pilot review found Stitch's exported HTML to be [design-spec quality that usually needs rewriting](https://uxpilot.ai/blogs/google-stitch-ai). Open Design does not export React directly; it [hands HTML to a coding agent to convert](https://raw.githubusercontent.com/nexu-io/open-design/main/README.md).
- **AI edits are unstable.** In Stitch, [small edits can trigger full-screen regenerations and consistency drifts across screens](https://uxpilot.ai/blogs/google-stitch-ai). Claude Design [has no version history yet](https://support.claude.com/en/articles/14604416-get-started-with-claude-design).
- **Brand consistency depends on setup most small businesses never do.** Anthropic's own rollout guide warns that without a design system, teams get [functional but generic output](https://support.claude.com/en/articles/14604406).
- **Generation is expensive.** One reviewer used [80% of a weekly Claude Pro allowance in about 25 minutes](https://pureai.com/articles/2026/06/17/anthropic-overhauls-claude-design.aspx) generating three variations of one webpage.
- **Accessibility is a legal exposure, not a nicety.** US plaintiffs filed [3,117 federal website accessibility lawsuits in 2025, up 27% on 2024](https://www.levelaccess.com/blog/web-accessibility-lawsuits). E-commerce drew 69% and food services 18% of first-half 2025 digital accessibility suits, and 659 suits in that half [named sites that already used an accessibility widget](https://blog.usablenet.com/2025-midyear-accessibility-lawsuit-report-key-legal-trends). The EU's Accessibility Act became [enforceable on June 28, 2025](https://blog.usablenet.com/why-eaa-compliance-and-legal-trends-are-shaping-accessibility-in-2025).
- **The users are first-timers.** Of over one million Hostinger AI Builder users studied, [93–95% had no prior paid web presence](https://www.hostinger.com/blog/ai-website-builder-statistics). They cannot be expected to fix generated code or debug an integration.

**A solution succeeds when** (targets proposed here, to be validated):

1. A first-time owner goes from brief to a publishable five-page site in one sitting, without touching code.
2. Any single edit changes only what was selected; nothing else on the site moves.
3. Every published page passes automated WCAG 2.2 AA checks and the brand's token rules.
4. Booking, menu, form and checkout blocks work on the live site on day one.
5. The exported React project builds with `npm install && npm run build` and no hand edits; the HTML export opens and works on any static host.

## State of the market

**By late 2026 the market has split into four camps, and none of them combines live-site output, portable React, working business blocks and editing a non-technical owner can use.** Design canvases (Claude Design, Stitch, Open Design) make the best first drafts but stop at the prototype. App generators (v0, Lovable, Figma Make) ship real React but assume a builder's mindset. Hosted builders (Wix, Framer, Webflow, Squarespace, Hostinger, Durable) have the business features and hosting, and keep the site on their platform. Code-first tools (Onlook, Puck, Agentation) solve pieces of the editing problem for developers.

### Size and momentum

| Measure | Value | Source |
| --- | --- | --- |
| Website builder market | $3.57B in 2026, projected $7.67B by 2031 (16.6% CAGR) | [Mordor Intelligence](https://www.researchandmarkets.com/reports/6260760/website-builders-market-share-analysis) |
| AI website builder market | $3.24B in 2026, projected $17.43B by 2035 | [Precedence Research, via Hostinger](https://www.hostinger.com/blog/ai-website-builder-statistics) |
| Wix | $1.99B revenue in 2025; 4.2% of all websites (Oct 2026) | [Colorlib / W3Techs](https://colorlib.com/wp/website-builder-market-share/) |
| Lovable | $100M ARR (Jul 2025), $200M (Nov 2025), about $600M run-rate (Sep 2026, estimate); valued at $13.3B | [Sacra](https://www.sacra.com/c/lovable) |
| Claude Design | Over one million users in its first week | [Anthropic](https://claude.com/resources/articles/claude-design-stays-on-brand-for-daily-work) |
| Open Design | 57.4K GitHub stars eight weeks after its first commit; now celebrating 100K | [Augment](https://www.augmentcode.com/learn/open-design-claude-design-alternative), [README](https://raw.githubusercontent.com/nexu-io/open-design/main/README.md) |
| Small businesses using generative AI | 58%, up from 23% in 2023 | [US Chamber, via Hostinger](https://www.hostinger.com/blog/ai-website-builder-statistics) |

Hostinger reports that its AI Builder users reach first publish in [0.8 days on average, against 1.9 days for its traditional builder](https://www.hostinger.com/blog/ai-website-builder-statistics).

### Claude Design (Anthropic)

**The most complete design-to-code loop on the market, built for teams that have a design system and aimed at the start of the design process rather than the live site.**

| Date | Change |
| --- | --- |
| Dec 14, 2026 | Standalone claude.ai/design [closes](https://support.claude.com/en/articles/17440474-move-from-standalone-claude-design-to-claude); designs, design systems and decks become artifacts inside Claude |
| Oct 15, 2026 | [Turns on by default](https://support.claude.com/en/articles/14604416-get-started-with-claude-design) for Enterprise plans |
| Sep 2026 | [Works inside any Claude conversation](https://claude.com/resources/articles/claude-design-stays-on-brand-for-daily-work), Claude Code and the Artifacts tab; decks split out to Claude Slides |
| Jun 17, 2026 | Overhaul: design system import with compliance checks, drag/resize/align editor, Claude Code round trip, new export partners, usage merged with the rest of Claude ([Anthropic](https://claude.com/resources/articles/claude-design-stays-on-brand-for-daily-work)) |
| Apr 17, 2026 | [Research preview launch](https://www.anthropic.com/news/claude-design-anthropic-labs) on Claude Opus 4.7 |

What it does, from [Anthropic's launch post](https://www.anthropic.com/news/claude-design-anthropic-labs) and [help center](https://support.claude.com/en/articles/14604416-get-started-with-claude-design):

- **Workspace:** chat on the left, canvas on the right. A design is a set of artboards holding nested layers, with a properties panel, layout guides and full keyboard controls.
- **Inputs:** prompts; images and DOCX, PPTX and XLSX files; screenshots and wireframes; a linked codebase; and a web capture tool that pulls elements from an existing website.
- **Design system:** built from a codebase and design files at onboarding, or imported from a GitHub repo, design files, uploads, or `/design-sync` in Claude Code. A team can keep several. Claude [checks its output against the system and corrects it before you see it](https://pureai.com/articles/2026/06/17/anthropic-overhauls-claude-design.aspx); an admin role can approve and lock one standard system.
- **Five ways to refine:**
  - chat, for broad changes and alternative layouts
  - inline comments pinned to an element
  - Tweaks: sliders and toggles Claude generates for spacing, colour and layout ([Builder.io review](https://www.builder.io/blog/claude-design) calls the panel promising but buggy)
  - drawings on the canvas, which Claude [reads as concrete instructions](https://www.tutkit.com/en/text-tutorials/26528-claude-design-tweaks-edits-adjust-elements-precisely)
  - direct editing (drag, resize, align, edit text) that [runs without a full model turn](https://pureai.com/articles/2026/06/17/anthropic-overhauls-claude-design.aspx), which cuts token use
- **Reviews on request:** accessibility, contrast ratios, information hierarchy and usability.
- **Collaboration:** private by default; share to view, comment or edit; colleagues can chat with Claude together.
- **Output:** download as .zip, PDF, PPTX, Google Slides or standalone HTML; send to Adobe, Base44, Canva, Gamma, HubSpot, Hyperframes, Lovable, Miro, Netlify, Replit, v0, Vercel and Wix; or hand off to Claude Code as a bundle of components, tokens, copy and interaction notes. `/design` in Claude Code imports a design into a codebase or turns code back into a live prototype.
- **Pricing:** included in Claude plans and drawn from the same usage pool as chat and Claude Code.
- **Known limits:** no version history; inline comments sometimes vanish; simultaneous multi-person editing is basic; very large repositories cause lag; import is only as good as its source.

**What to take from it:** make the design system the first step and check every generation against it; offer a ladder of refinement from conversation down to direct manipulation, with the cheap rungs needing no model call. Note also that Claude Design exports to Wix, Vercel and Netlify rather than hosting: it hands off the live-site job instead of doing it.

### Google Stitch (Google Labs)

**Free, fast and the most inventive on canvas interaction (voice, streaming, steering), but its output is a design spec, and Google is now pointing Stitch at post-launch product agents.**

| Date | Change |
| --- | --- |
| Nov 18, 2026 | [Stitch Loop](https://blog.google/innovation-and-ai/models-and-research/google-labs/stitch-loop/) waitlist: a long-running agent tied to the codebase and live metrics, with default security, latency and accessibility loops; it opens pull requests and nothing merges without review |
| May 19, 2026 | [I/O update](https://blog.google/innovation-and-ai/models-and-research/google-labs/stitch-updates/): the Stitch Agent streams work onto the canvas and can be steered mid-generation; voice input; import of codebases and design files; share via AI Studio, export to Antigravity, publish with Netlify |
| Mar 18, 2026 | ["Vibe design"](https://blog.google/innovation-and-ai/models-and-research/google-labs/stitch-ai-ui-design/): infinite AI-native canvas, project-wide design agent, Agent manager for parallel directions, voice critiques, design system extraction from any URL, DESIGN.md, interactive prototypes, MCP server and SDK; up to [five screens at once](https://siliconangle.com/2026/03/19/google-upgrades-stitch-ai-interface-development-tool/) |
| Late 2025 | Moves to [Gemini 3 models](https://uxpilot.ai/blogs/google-stitch-ai): Flash for quick iteration, Pro for complex layouts |
| May 2025 | Launches at I/O, built after Google [acquired Galileo AI](https://uxpilot.ai/blogs/google-stitch-ai) |

What it does, from Google's posts and [UX Pilot's hands-on review](https://uxpilot.ai/blogs/google-stitch-ai) (the user-supplied reference):

- **Starting points:** prompt, voice, image or wireframe, a URL in Redesign mode, or the Ideate agent, which turns a problem statement into product directions, a PRD-style breakdown and screens. Web or mobile.
- **Editing:** chat (shift-click applies a change across screens); Edit mode for text, images and icons, without custom asset uploads or component redesign; a design.md or theme for global colours, type and radius; predictive heatmaps; canvas annotations.
- **Prototyping:** Instant Prototype links screens by order; Play previews the flow; Stitch generates the logical next screen from a click.
- **Export:** copy one screen's HTML; .zip of HTML and images; Figma (layout frames, code lost); Google AI Studio; Jules to a GitHub repo; MCP; a generated project brief. The code is [static HTML, often styled with Tailwind](https://www.netlify.com/knowledge-base/deploy-your-google-stitch-app-to-netlify/).
- **Pricing:** free during the Labs beta with [400 daily credits and 15 redesign credits](https://uxpilot.ai/blogs/google-stitch-ai).
- **Weaknesses the review found:** generation lag; small edits regenerate whole screens; colours, type and navigation drift across screens; image, wireframe and URL inputs lose navigation logic; output defaults to generic Material styling with purple accents; exported HTML needs significant rewriting.

**What to take from it:** DESIGN.md as a portable brand file that other tools can read; brand extraction from a URL; streaming the build so the user can interrupt it; accessibility as a loop that keeps running after launch. And a warning: fast generation without a stable page model produces drift.

### Open Design (open source)

**The open-source answer to Claude Design: local-first, bring your own agent and model, with the largest library of brand files, but thin on direct editing and with no direct React export.** Details from its [README](https://raw.githubusercontent.com/nexu-io/open-design/main/README.md):

- **Model:** an Apache-2.0 workspace where your own coding agent (Claude Code, Codex, Cursor, Copilot, OpenCode, Kimi and others; 27 runtime definitions) turns a brief into a prototype, deck, dashboard or media asset. A BYOK proxy covers OpenAI, Anthropic, Azure, Gemini, Ollama and any OpenAI-compatible endpoint.
- **Architecture:** a local daemon (Express and SQLite on Node 24) spawns agent CLIs and streams over SSE; a Next.js 16 / React 18 web app holds chat, files and an iframe preview; Electron desktop builds for macOS and Windows; Docker Compose for self-hosting.
- **Content:** 100+ skills in the SKILL.md convention; templates grouped by scenario (marketing, product, finance, HR, sales and more); 151 brand packages built on DESIGN.md with optional tokens.css and components; 277 plugins managed with an `od plugin` CLI.
- **Output:** single-page HTML prototypes in a sandboxed iframe; export to HTML, PDF, PPTX, ZIP, Markdown and MP4. React, Next.js and Vue come only through export plugins or a coding-agent handoff.
- **Editing:** comment-based edits are partly shipped; the tweaks panel is listed on the roadmap as not yet built; inline editing is not described.
- **Interop:** a stdio MCP server exposes projects, files, plugins and skills to 16+ other agents.
- **Peer:** [Open CoDesign](https://alternativeto.net/software/open-codesign/about/), an MIT-licensed Electron app with multi-model BYOK.

**What to take from it:** demand for ownership and model choice is real; DESIGN.md is becoming a shared brand format across Stitch, Open Design and others; a brand and plugin library can be a growth loop. The weak spot is the one this product must win: editing by hand.

### Agentation (feedback layer)

**Not a builder, but the cleanest version of "point, don't describe": click an element on a running page, leave a note, and the agent receives selectors, source paths and component context instead of "the blue button in the sidebar".** From its [GitHub repo](https://github.com/benjitaylor/agentation) and [site](https://agentation.com/):

- **Capture:** a React toolbar (`npm install agentation -D`) for click-to-annotate, text selection, multi-select, area selection including empty space, animation pause, and elements inside shadow roots and same-origin iframes.
- **Payload:** structured Markdown with CSS selectors, positions, source file paths, the React component tree, computed styles and the note with intent and priority. It works with Claude Code, Codex, Gemini and Grok.
- **Agent loop:** through an MCP server, an agent lists annotations across pages, asks clarifying questions and resolves each with a summary; follow-ups stay attached to the annotation. A published schema (AFS 1.1), webhooks and an API support integrations.
- **Limits:** React 18+, desktop browsers only. The PolyForm Shield licence makes it free for internal use, but [redistributing it inside a product you sell needs a commercial licence](https://agentation.com/).

**What to take from it:** comments on the canvas should carry this payload, keyed to the element's id in the site model, and support the full thread: ask, clarify, resolve with a summary. Build it natively or license it; it cannot simply be bundled.

### The wider field

| Tool | Camp | How the AI edits | What you get out | Business features | 2026 signal |
| --- | --- | --- | --- | --- | --- |
| [v0](https://v0.app/faq) (Vercel) | App generator | Prompts plus Design Mode: select an element, edit visually | Next.js code, Git sync, Vercel deploy | [Stripe integration](https://v0.app/changelog), databases, auth | Rebuilt Feb 2026 on sandboxed VMs; [Design Systems 2.0](https://www.producthunt.com/products/v0/launches/the-new-v0) in Jun 2026 |
| [Lovable](https://www.sacra.com/c/lovable) | App generator | Agent, Visual Edits, code editing | React app, GitHub sync | Lovable Cloud hosting, database, auth | About $600M run-rate (est.); $13.3B valuation |
| [Figma Sites and Make](https://www.figma.com/blog/introducing-code-layers/) | Hosted builder / app generator | Figma canvas; React code layers written by chat | Site on Figma hosting; Make builds React apps | Custom domains, cookie banner | Code layers bring Make into Sites |
| [Framer](https://www.framer.com/wireframer/) | Hosted builder | Agents edit pages, copy and CMS; branches to review AI edits | Hosted site; export not described | CMS, SEO, analytics, staging; MCP for Claude Code and Codex | Pre-publish review flags contrast, typos, missing alt text |
| [Webflow](https://webflow.com/blog/ai-code-components) | Hosted builder | AI site builder (up to five pages plus a design system); AI code components | Hosted site | CMS, Webflow Cloud | Paused App Gen on Apr 30, 2026: users wanted reusable components |
| [Wix Harmony](https://www.wix.com/press-room/home/post/wix-launches-wix-harmony-the-ai-website-builder-that-merges-human-and-artificial-intelligence-rein) | Hosted builder | Aria agent plus drag and drop, on Wix's own architecture so edits don't break other areas | Hosted site; export not mentioned | Commerce, scheduling, payments, accessibility monitoring, SEO built in | Launched Jan 21, 2026 |
| [Hostinger AI Builder](https://ecommerce-platforms.com/?p=25364) | Hosted builder | Drag and drop merged with prompt-based Horizons | Hosted site | Ecommerce, email marketing | 93–95% of users are first-time builders |
| [Squarespace](https://tech-insider.org/best-ai-website-builders/) | Hosted builder | AI Website Builder replacing the guided Blueprint flow | Hosted site | Commerce, templates | Curated design over freedom |
| [Durable](https://ecommerce-platforms.com/?p=25364) | Hosted builder | One-shot generation in about 30 seconds | Hosted site | CRM and invoicing in paid plans | Speed and back-office bundle |
| [Onlook](https://onlook.com/for/react) | Code-first editor | Visual editing of a real React codebase, synced to code | Your own repo | None | Apache 2.0; hosted version in early access |
| [Puck](https://www.github.com/measuredco/puck) | Code-first editor | Drag and drop over your own React components | JSON data plus your renderer | None | MIT; Next.js and React Router recipes |

### Feature comparison

| Capability | Claude Design | Google Stitch | Open Design | v0 / Lovable | Wix Harmony / Framer |
| --- | --- | --- | --- | --- | --- |
| Prompt to multi-page site | Artboards, prototype | Up to 5 screens, prototype | Single-page prototypes | Full app | Full hosted site |
| Direct in-place editing | Drag, resize, align, text | Text, images, icons only | Not described | Design Mode, Visual Edits | Full drag and drop |
| Comments pinned to elements | Yes, plus drawings | Canvas annotations | Partly shipped | Select element in chat | Chat with agent |
| Brand design system | Import, compliance check, admin lock | From URL, DESIGN.md | 151 DESIGN.md brands | Design Systems 2.0, Themes | Site styles, components |
| Industry templates | Not a focus | Sample projects | Scenario templates | Community templates | Large libraries |
| Forms, booking, menus, checkout | No | No | No | Via integrations | Built in (Wix) |
| Mobile and accessibility checks | Review on request | Accessibility loop (waitlist) | Not described | Not documented | Monitoring (Wix), pre-publish review (Framer) |
| Code you own | HTML, .zip, Claude Code handoff | HTML/Tailwind .zip | HTML, .zip; React by plugin | React, GitHub sync | None documented |
| Hosting | Hands off to Vercel, Netlify, Wix | Netlify publish | Self-host | Vercel, Lovable Cloud | Built in |
| Price to start | In Claude plans | Free, 400 credits a day | Free plus model costs | Free tier (v0); about $25/mo (Lovable) | About $10/site/mo up (Framer) |

Pricing for Lovable and Framer is from [UX Pilot's comparison](https://uxpilot.ai/blogs/google-stitch-ai); v0's free tier is from [its listing](https://yespress.io/products/v0.md).

### Where the gap is

**No product holds all five of the rows that matter most to a small business at once: in-place editing, brand enforcement, working business blocks, publish-time quality checks and code the owner keeps.** Design canvases have the first two and hand off the rest. App generators have code ownership and integrations but expect a technical user. Hosted builders have editing, blocks and checks but no exit. That leaves one open position: a builder that produces a live, working site and portable code from the same model.

*(Diagram in the original document: market map · output reach against ownership.)*

Design canvases hold the top-left and hosted builders the bottom-right. v0 and Lovable reach the top-right but serve technical builders, which leaves room for a live business site that a non-technical owner keeps.

## What it takes to make this work

**Nine things decide whether this product works. The first three are where every product reviewed still struggles, and none of them depends on having a better model.**

1. **A typed site model as the source of truth.** The AI edits a tree of pages, sections and blocks with typed properties and design tokens; React code is compiled from that tree. Free-form code generation is why [Stitch regenerates whole screens for small edits](https://uxpilot.ai/blogs/google-stitch-ai). Wix built Aria [on its own architecture so a change in one area does not break another](https://www.wix.com/press-room/home/post/wix-launches-wix-harmony-the-ai-website-builder-that-merges-human-and-artificial-intelligence-rein). Puck shows the pattern in open source: [a config of React components plus JSON page data](https://docsearch.algolia.com/mcp/docs/repo/puckeditor/puck). This one decision makes local edits, in-place editing, brand checks and clean export tractable.
2. **The design system as an enforced contract.** Colour, type, spacing, radius and motion tokens plus voice rules, stored in a portable format (DESIGN.md and a tokens file), linted on every generation and auto-fixed before the user sees it, as [Claude Design now does](https://claude.com/resources/articles/claude-design-stays-on-brand-for-daily-work).
3. **Edits that stay local and can be undone.** Every change is a diff to the site model, scoped to the selection, so versions, checkpoints and branches come almost free. Claude Design [still has no version history](https://support.claude.com/en/articles/14604416-get-started-with-claude-design); Framer added [branches for reviewing agent edits](https://www.framer.com/wireframer/).
4. **A refinement ladder, cheapest rung first.** Direct manipulation needs no model call; a prompt scoped to a selection can use a small model; only site-wide changes need a frontier model. Claude Design's June update moved drag, resize and align [off the model to cut token use](https://pureai.com/articles/2026/06/17/anthropic-overhauls-claude-design.aspx).
5. **Point, don't describe.** Selections and pinned comments resolve to an element id and carry context to the agent, with a clarify-and-resolve thread, as in Claude Design's inline comments and [Agentation](https://agentation.com/).
6. **Business blocks that really work.** Bookings, menus, forms and checkout need data, back ends and integrations, not just layouts. Wix's advantage is that [commerce, scheduling and payments are built in](https://www.wix.com/press-room/home/post/wix-launches-wix-harmony-the-ai-website-builder-that-merges-human-and-artificial-intelligence-rein). Webflow's [pause of App Gen](https://webflow.com/blog/ai-code-components) in favour of reusable components shows how hard general full-stack generation is inside a site builder.
7. **Quality gates at publish.** Real-breakpoint rendering, automated WCAG 2.2 AA scans, a performance budget, SEO and structured data, run before every publish and anchored to elements on the canvas. Framer runs a [pre-publish review](https://www.framer.com/wireframer/); Google made accessibility a [default loop in Stitch Loop](https://blog.google/innovation-and-ai/models-and-research/google-labs/stitch-loop/). Overlay widgets are no substitute: [659 suits in the first half of 2025](https://blog.usablenet.com/2025-midyear-accessibility-lawsuit-report-key-legal-trends) named sites that had one.
8. **Unit economics.** A cost budget per site and per edit, met through model routing, caching and deterministic transforms. Token burn [nearly made Claude Design impractical](https://pureai.com/articles/2026/06/17/anthropic-overhauls-claude-design.aspx) for sustained use before June.
9. **Ownership and interop.** React that builds, HTML that runs, and plain notes on which blocks need a hosted back end. An MCP server so Claude Code, Codex and Cursor can work on a site, which Framer, Stitch, Claude Design and Open Design all now offer. Open Design's star count shows that ownership sells.

## The product: what the AI-native website builder looks like

**The builder is a chat-and-canvas editor over a typed site model, with a brand engine, a library of working blocks, publish-time quality gates and two export paths. Fourteen components follow, each with its features and sub-features; the critique proposes which to ship first.**

*(Diagram in the original document: architecture · nine parts around one site model.)*

The AI never edits code directly: agents, imports, brand tools and the canvas all write to the site model, and the canvas, the quality gates and every export read from it.

### 1. Brief and onboarding

- **Conversational brief**
  - Asks for business type, location, goals (calls, bookings, orders, leads), audience, tone and must-have pages; at most five clarifying questions, all skippable
  - Accepts typed or pasted text, voice, or a link to an existing site
- **Import what already exists**
  - Existing website: copy, page structure, images, logo, colours and fonts (as Claude Design's web capture and Stitch's Redesign mode do)
  - Google Business Profile: name, address, hours, phone, categories, photos and real reviews
  - Menu or price list from a PDF or photo, read into structured data
  - Logo upload, which seeds palette and type suggestions
- **Industry detection** picks the template pack and its required blocks (a restaurant gets menu, hours, reservations and map)
- **Sitemap approval:** proposed pages and section outlines shown as a tree before anything is generated; add, drop or reorder
- **Content sourcing:** copy grounded in the brief; every invented fact (prices, awards, staff names, statistics) flagged as a placeholder until the owner confirms it; images from uploads, licensed stock with its metadata, or generation

### 2. Chat and generation agent

- **Plan, build, review:** each step shown in the chat as it happens
- **Streaming build:** sections render on the canvas as they are made; the owner can stop or redirect mid-build, as in Stitch since May 2026
- **Selection-aware chat:** a prompt applies to whatever is selected; @-mentions for pages, sections and blocks ("@pricing make the middle plan stand out")
- **Variations:** two or three alternatives for a section, page or palette, laid side by side on the canvas to pick, mix or discard
- **Site-wide operations:** restyle, rewrite in a new tone, add a page, translate, apply a new brand
- **Explain and undo:** every AI turn is one undoable step with a plain summary of what changed and why
- **Voice mode (later):** talk to the canvas, ask for a critique, let the agent interview you

### 3. Canvas

- Infinite canvas with each page as an artboard, shown at desktop, tablet and mobile widths side by side
- Live React render in a sandboxed iframe: what the owner sees is the code that exports
- Site-map view with links drawn between pages; click-through preview mode
- Layers panel mirroring the site model (page, section, block)
- Pan, zoom, minimap and full keyboard navigation (Claude Design's artboard and layer keys are a good model)
- Multiplayer cursors and presence (later)

### 4. In-place editing

- **Text:** click to edit inline with basic rich text (bold, links, lists); AI actions on a selection: shorten, expand, rewrite in brand voice, translate
- **Images:** replace, crop, set focal point, apply brand-approved treatments; AI-suggested alt text the owner confirms; generate or edit by prompt
- **Layout:**
  - drag to reorder sections and blocks
  - swap a section between layout variants (split, centred, grid, carousel)
  - spacing, alignment and column count in design-token steps, not pixels
  - hide or reorder per breakpoint
  - free pixel positioning only in an advanced mode, so the design system holds
- **Properties panel:** schema-driven fields per block (links, button style, item count, data source), as in Puck
- **Comments and annotations:** pin to an element or an area, or draw a mark; assign to the AI or a teammate; the AI asks when unclear, then resolves with a summary (the Agentation pattern)
- **Tweaks:** on request the AI generates sliders and toggles for the selection (density, emphasis, image treatment); moving them runs deterministic transforms, not new generations
- **History:** per-edit undo, named checkpoints, branches to try a direction, side-by-side compare, restore

### 5. Brand engine (design system)

- **Sources:** website URL, logo, brand-guide PDF, Figma file, DESIGN.md, or an existing React component library (agency and developer tier)
- **Tokens:** semantic colours with light and dark themes; type scale and font pairing; spacing scale; radius; shadows; motion; voice and tone rules; imagery style; logo usage
- **Themed components:** every block renders from tokens, so a brand change restyles the whole site at once
- **Enforcement:** a linter runs on every generation and edit (off-token colours, failed contrast, wrong fonts, banned words) and auto-fixes before display
- **Locking:** an owner or agency locks tokens so neither clients nor the AI can drift
- **Several brands per workspace** for agencies and multi-location businesses
- **Export:** DESIGN.md, CSS variables, a Tailwind theme and design-token JSON, so the brand travels to Stitch, Open Design, Claude Design and plain code

### 6. Templates and industry packs

- **Proposed launch packs:** restaurants and cafés; salons and spas; fitness and wellness studios; home services; clinics and dental practices; professional services; real estate agents; photographers and creatives; nonprofits; startups
- **Each pack holds:** a sitemap, section recipes, copy prompts, required blocks, schema.org types (Restaurant, LocalBusiness, Dentist), imagery direction and compliance notes (for example, no health details in a clinic's contact form)
- **Style variants** per pack, so two salons on the builder don't look alike
- **Pack marketplace (later):** designers and agencies publish and sell packs

### 7. Block library

Every block follows one contract: a React component, a JSON schema for its properties, accessibility requirements, responsive rules, data bindings, and an export adapter that says whether it needs a server.

- **Content blocks:** hero, features, gallery, testimonials (bound to real reviews only), FAQ with schema markup, pricing table, team, logo wall, call to action, blog list, map, opening hours, contact, footer
- **Forms**
  - Field types, validation, conditional fields, multi-step forms
  - Accessible labels, error messages and focus handling by default
  - Spam protection (honeypot, Cloudflare Turnstile), consent checkbox, privacy-respecting storage
  - Submissions inbox, email and SMS alerts, CSV export, webhooks and Zapier
- **Booking**
  - Native simple scheduler: services, durations, staff, availability, buffers, time zones, reminders, cancellation and rescheduling links
  - Deposits and no-show fees through Stripe
  - Or connect Cal.com, Calendly, Square Appointments or Acuity and show their availability in the brand's style
- **Menus**
  - Structured items: sections, prices, variants, dietary and allergen tags, photos
  - Import from a PDF or photo; several menus (lunch, dinner, drinks); daily specials; time-of-day scheduling
  - schema.org Menu markup; links to online ordering and delivery partners
- **Checkout and commerce**
  - Small catalogues: products, variants, inventory, Stripe Checkout, Stripe Tax, shipping rates, digital goods, donations, gift cards
  - Larger catalogues: Shopify Buy Button or Storefront API
  - Order notifications and a simple orders view
- **Also:** newsletter signup (Mailchimp, Klaviyo), events and tickets, live Google reviews, social feeds, cookie consent, chat widget, embeds

### 8. Content and CMS

- Collections with schemas (posts, menu items, services, staff, products, locations) and a table view for bulk edits away from the canvas
- Blocks bind to collections; one dynamic page per item (a page per service or location)
- Localization: several locales, AI translation with human review, per-locale URLs, hreflang tags
- Media library with automatic AVIF and WebP conversion, responsive sizes and lazy loading

### 9. Quality gates: mobile, accessibility, performance, SEO

- **Mobile:** render every page at 360, 390, 768, 1024 and 1440 px; catch horizontal scroll, overflow, clipped text, tap targets under 24×24 px (the WCAG 2.2 minimum target size) and body text under 16 px; offer one-click fixes
- **Accessibility (WCAG 2.2 AA):**
  - an automated scan (axe-core class) on every publish
  - contrast checked at the token level, so a palette that fails is caught before any page uses it
  - heading order, landmarks, alt text, form labels, link purpose, page language, reduced motion
  - focus order and visible focus, tested by simulated keyboard tabbing
  - AI review of what automation can't judge (is the alt text meaningful, does the link text make sense), confirmed by a person
- **Performance:** a Lighthouse-style run in a headless browser; image weight, JavaScript budget, layout shift
- **SEO and AI search:** titles, descriptions, Open Graph images, sitemap.xml, robots.txt, canonical URLs, schema.org from the industry pack, redirects
- **Report:** a score and an issue list pinned to elements on the canvas; critical issues block publishing unless the owner overrides; an accessibility statement drafted from the results
- **Ongoing:** checks re-run on a schedule and after every edit, a small-site version of Stitch Loop's idea

### 10. Publish and hosting

- One-click publish to a global CDN with SSL; preview links; staging and production; instant rollback
- Domains: connect one, or buy through a registrar API; email forwarding
- Managed back ends for forms, bookings and checkout
- Privacy-friendly analytics, uptime monitoring, form and order alerts
- Or deploy to Vercel, Netlify or Cloudflare Pages by Git push

### 11. Export

- **React project (.zip):** Vite, React and TypeScript; Tailwind with the brand tokens as its theme; React Router; one readable component per file; every page pre-rendered to static HTML for SEO; integration keys in environment variables; a README; the site-model JSON for re-import. Every export is tested in CI with `npm install && npm run build`.
- **Next.js variant (later)** for developer handoff
- **Static HTML (.zip):** pre-rendered HTML and CSS with small JavaScript islands for interactive blocks. Forms post to the hosted endpoint or a URL the owner sets; booking and checkout fall back to provider embeds or Stripe Payment Links. Runs on any static host.
- **What travels, stated plainly:** the export lists every block that still depends on the builder's hosted back end and how to replace it
- **GitHub sync:** push to a repo on every publish (two-way later)
- **Ownership:** the owner owns the code; the block runtime is MIT-licensed, so exported sites carry no licence trap

### 12. Collaboration, roles and agency mode

- Roles: owner, editor, client reviewer (comment only), developer
- Share links with comment access; an approval step before publishing
- Agency workspace: many client sites, one brand per client, white-label editor and client portal, transfer of site ownership to the client

### 13. Integrations and API

- An MCP server exposing the site model and its operations, so Claude Code, Codex or Cursor can edit a site without breaking it
- Import of Claude Design and Stitch exports and DESIGN.md files: finish here what was designed elsewhere
- Payments (Stripe, Square), scheduling (Cal.com, Calendly), email (Mailchimp, Klaviyo), Google Business Profile, Zapier and webhooks
- Migration from Wix, Squarespace and WordPress by crawling the live site

### 14. AI platform and cost controls (internal)

- **Model routing:** a frontier model for planning and new pages; a small fast model for scoped edits; no model at all for direct manipulation and tweaks
- **Structured diffs:** every AI edit is a patch to the site model, validated against block schemas before it renders
- **Caching:** section recipes, brand-applied components and prompts
- **Evaluation suite:** brand-compliance rate, accessibility pass rate, edit locality (nothing outside the selection changed), export build success, cost per site
- **Metering:** usage credits with a cost ceiling per plan

## Critique and recommended changes

**The idea is sound and the gap is real, but as written it is too broad and competes where Anthropic and Google are strongest. Compete on the last mile instead: working business blocks, quality gates and code the owner keeps, for a few industries, sold first to the freelancers and agencies who build sites for small businesses.**

### Where the idea is weak

1. **"Describe it and watch it build" is table stakes, not a moat.** Stitch is free with 400 credits a day. Claude Design is included in Claude plans, now runs in any conversation, and already exports to Wix, Vercel and Netlify. Generation quality will keep rising for everyone, paid for by the model vendors; the difference has to come from what happens after generation.
2. **Incumbents are converging on the same hybrid.** Wix Harmony pairs an agent with drag and drop and built-in commerce, scheduling and accessibility monitoring; Hostinger merged its builder with Horizons; Framer runs agents with branch review and pre-publish checks. Wix alone has [over 304 million registered users](https://colorlib.com/wp/wix-statistics/). The opening is not "an AI website builder"; it is ownership plus quality plus working blocks.
3. **Export works against hosting revenue.** If an owner can download the React and leave, recurring revenue has to come from what only works while hosted: form, booking and checkout back ends, domains, AI edits and monitoring. Treat export as a trust feature that lowers the fear of signing up, and charge for the hosted functions rather than for lock-in.
4. **Static HTML cannot run bookings or checkout by itself.** Interactive blocks need a server or a provider embed. The product must say plainly which blocks keep working after export, and how (component 11), or support tickets and refunds will follow.
5. **Round-tripping after export is unsolved.** Once a developer edits the exported code, the canvas cannot safely read it back unless the code stays inside the block contract. Decide early: the site model as source with a clear "ejected" state (simpler; recommended), or code as source in the style of Onlook (much harder to keep safe for non-technical owners).
6. **Each business block is a company in its own right.** Booking, commerce and restaurant ordering are mature categories with entrenched players. Build forms and menus natively; integrate the rest at first. Webflow [paused its general App Gen](https://webflow.com/blog/ai-code-components) in April 2026 after users asked for reusable components instead, a sign to scope tightly.
7. **Accessibility claims are legal claims.** Automated scans catch only part of WCAG, so never market a site as "ADA compliant". Offer checks, fixes, an accessibility statement and an optional human audit partner. Overlay widgets don't protect owners either: [659 suits in the first half of 2025](https://blog.usablenet.com/2025-midyear-accessibility-lawsuit-report-key-legal-trends) named sites that had one.
8. **AI-written content carries trust risk.** Invented testimonials, review counts, awards or credentials mislead customers and expose owners. Review blocks should bind only to real sources, and invented facts should stay flagged until confirmed (component 1).
9. **Cost per site can sink the business.** Claude Design's early token burn shows how fast generation costs add up against small-business price points. Set a cost budget per site and per edit from day one, and keep direct edits off the model.

### Changes I'd make

1. **Make the site model the product.** JSON pages, sections and blocks, compiled to React; the canvas, the agents, the checks, the exports and the MCP server all work on it.
2. **Position it as "from AI design to live business site".** Import Claude Design and Stitch exports and DESIGN.md files, and accept handoffs from coding agents. Ride the generators instead of fighting them.
3. **Sell first to freelancers and small agencies who build sites for small businesses.** They value multi-brand workspaces, client review links, white-labelling and handing over code, and each brings many sites. Owners can self-serve later on the same product.
4. **Launch three industry packs, not ten:** restaurants and cafés (menus, reservations, ordering links), salons and wellness (booking, deposits) and home services (quote forms, service areas, reviews). Food services drew [18% of first-half 2025 digital accessibility suits](https://blog.usablenet.com/2025-midyear-accessibility-lawsuit-report-key-legal-trends), so the quality gate is a selling point there.
5. **Make the quality gate a visible product:** a publish report with a score per page, issues pinned on the canvas, and re-checks after every edit.
6. **Price around outcomes that need hosting:** free to build and preview; pay to publish; add-ons per live function (bookings, checkout) and per brand for agencies; export included on paid plans.
7. **If it sits beside your Marketing OS idea, make the builder that system's first module.** The Marketing OS already plans its own CMS, hosting and domains, and a website is where its campaigns land.

### What to build first

| Component | Version 1 | Later |
| --- | --- | --- |
| Brief and onboarding | Chat brief, URL and Google Business Profile import, sitemap approval | Voice, brand-guide PDFs |
| Chat agent | Streaming build, selection-aware edits, variations | Voice mode, interviews |
| Canvas and editing | Desktop and mobile artboards, inline text and image edits, section reorder and layout swap, comments to the AI, history | Free positioning, tweaks, multiplayer |
| Brand engine | Tokens from URL or logo, linter with auto-fix, DESIGN.md import and export | React component-library import |
| Industry packs | Three packs | Marketplace |
| Blocks | Content blocks, forms, menus, Stripe Payment Links, Cal.com booking | Native scheduler, catalogue commerce, Shopify |
| Quality gates | Mobile render checks, automated accessibility scan, token-level contrast, SEO basics | AI-assisted review, scheduled re-checks |
| Publish and export | Hosting, custom domains, React .zip, HTML .zip | Next.js export, two-way GitHub sync |
| Collaboration | Client comment links, approval before publish | White-label client portal |
| Interop | MCP server that reads and writes the site model | Plugin API |

### Open questions

- Who pays first: agencies and freelancers, or owners directly?
- Native booking or integration only in version 1?
- Is the source of truth the site model or the code, and what happens after a developer edits an export?
- Which hosting partner, and what does a hosted site cost to serve each month?
- What is the target AI cost per site generated and per month of edits?

## Direction and build plan

**The builder will be all-inclusive, taking a non-technical owner from a first prompt to a finished, editable website in one place, and it will be built in stages, starting with a working model-agnostic harness on Next.js.** Where this section and the critique above differ, this section is the decision.

### Decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Audience | The non-technical owner first; agencies and freelancers later, on the same product | Every screen has to work without design or code vocabulary; that constraint shapes the editor more than any feature does |
| Scope | All fourteen components, delivered in stages | The vision is one place from first prompt to finished site; staging answers the breadth risk without dropping features |
| Source of truth | The typed site model. The AI writes validated patches to it and never edits files | Local edits, undo, brand checks and clean export all depend on it. A project a developer edits after export counts as ejected and does not round-trip |
| Platform stack | Next.js 16 (App Router), React and TypeScript | Your requirement; one app holds the editor, the preview and the server routes that call the models |
| Models | One harness over Anthropic and OpenAI API keys. Roles (planner, builder, editor, copywriter) map to models in configuration, and a mock provider runs the tests | No feature may depend on one vendor; the same evaluation suite has to pass on both |
| Generated sites | React components styled with plain CSS over brand token variables; exported as a Vite React project or static HTML | The preview and the export render the same components, and the HTML export needs no build step |
| Platform UI | Follows [Stageshow](https://benji.org/stageshow): it reads as a real product, simplified to what the person needs, with one accent and a cause for every motion | Stageshow is a skill for building illustrative product UI, so its craft rules become the house style and the skill itself builds the onboarding demo and template previews |
| Left out of v0 | Sign-in, accounts, billing, hosting, domains, collaboration, and working back ends for booking and checkout | You asked for a working builder first; none of these is needed to prove the core loop |

### The v0 harness

**The v0 harness is the core loop, end to end, for one person on one machine: brief, build, edit, check, export.** It comes before the Version 1 column in the table above, which describes the first public release.

| Component | In the v0 harness | Waits |
| --- | --- | --- |
| 1. Brief and onboarding | Chat brief with at most five skippable questions; sitemap approval | Imports from a URL, Google Business Profile, menu or logo; voice |
| 2. Chat and generation agent | Plan, streaming build, selection-aware edits, variations, explain and undo, on either provider | Voice mode, translation |
| 3. Canvas | Desktop and mobile artboards rendered live from the site model; page switcher, zoom, layers list | Site-map view, multiplayer |
| 4. In-place editing | Inline text; image replace with alt text; section reorder, layout swap, duplicate, hide; plain-language properties panel; deterministic tweaks; undo, redo, checkpoints | Comments and annotations, branches, AI-generated tweak panels, free positioning |
| 5. Brand engine | Colour, type, spacing and radius tokens; a brand proposed from the brief; presets; token-level contrast check; lock; DESIGN.md and CSS variable export | Import from a URL, logo, PDF or Figma; several brands |
| 6. Templates | Three starter packs as data: restaurants and cafés, salons and wellness, home services | Remaining packs, style variants, marketplace |
| 7. Block library | Content blocks; forms that post to an address the owner sets; structured menus; booking and payment as provider links or embeds | Native scheduler, catalogue commerce, custom AI-written blocks |
| 8. Content and CMS | Nothing | Collections, localisation, media pipeline |
| 9. Quality gates | Checks on the site model (alt text, heading order, contrast, links, unconfirmed facts) and a rendered check at mobile and desktop widths with an automated accessibility scan; issues pinned to elements | Performance budget, full SEO pack, scheduled re-checks |
| 10. Publish and hosting | Local preview only | All of it |
| 11. Export | React project .zip and static HTML .zip, each build-tested | Next.js variant, GitHub sync |
| 12. Collaboration | Nothing | All of it |
| 13. Integrations and API | Nothing | MCP server, imports, migrations |
| 14. AI platform | Provider-agnostic harness; role-to-model configuration; patches validated before they render; usage meter per project; evaluation suite run on both providers | Caching, credits and plan ceilings |

### Stages

**Every feature in the spec arrives, in four stages, and each stage ends only when a first-time owner can finish its tasks unaided.**

1. **Stage 0, the v0 harness (now).** The loop in the table above, for a single user with their own API keys.
2. **Stage 1, a site that goes live.** Sign-in and projects; publish, hosting and domains; managed form handling; imports from a URL, Google Business Profile and a logo; comments to the AI; the SEO pack. This is the Version 1 column.
3. **Stage 2, a site that does business.** Working booking, menus with ordering links and checkout; CMS collections; the remaining industry packs; scheduled quality re-checks; custom AI-written blocks.
4. **Stage 3, the platform.** Collaboration and agency mode; the MCP server and integrations; the pack marketplace; localisation; credits and plans.

The critique's risks still apply to Stages 1 to 3: export against hosting revenue, the cost of each business block, and cost per site. Staging postpones them; it does not remove them.

### How it gets built

**One Claude Code cloud session builds v0 as a team of three roles, and no task is committed until a separate agent has checked it by running it.** The project repository, `ai-native-website-builder`, holds the rules, the agent definitions and the task files the session follows.

| Role | Model and effort | Job |
| --- | --- | --- |
| Orchestrator | Fable, high | Briefs each task, commits reviewed work, reviews the key changes itself at every milestone, writes the reports. Writes no product code |
| Implementer | Opus, high | Builds exactly one task and reports what it did and how it checked |
| Reviewer | Opus, extra high | Checks one finished task against its acceptance list by running it; approves or sends it back, up to three rounds |

The build is 44 tasks in eight milestones, each ending in a gate the orchestrator must pass before going on:

| Milestone | Outcome |
| --- | --- |
| M0 Foundation | Workspace, tooling, interface tokens and base components; Stageshow and AI SDK skills installed |
| M1 Site model | Schema, operations, undo history, file store and API |
| M2 Blocks and rendering | Fourteen blocks, brand variables, live preview, three starter packs |
| M3 AI harness | Anthropic, OpenAI and a mock behind one interface; every run kind; evaluation suite |
| M4 Builder shell | Home, settings, brief, plan approval, canvas, chat, streaming build |
| M5 Editing | Selection, in-place edits, inspector, history, scoped AI edits, brand panel |
| M6 Checks and export | Model and rendered checks; React and HTML export |
| M7 Finish | Home demo, resilience, accessibility and language pass, final acceptance |

v0 is finished when eight acceptance scenarios pass, among them: brief to a five-page site, an edit that changes only the selected section on both providers, hands-on editing with no API key, and exports that build and run unedited. Every test runs against the mock AI, so the build needs no keys; with keys in the build environment, the session also verifies both live services and reports cost per site and per edit.

## Sources

Pages opened for this review (other pages are linked inline where they are cited):

- [Introducing Claude Design by Anthropic Labs](https://www.anthropic.com/news/claude-design-anthropic-labs) (Anthropic)
- [Get started with Claude Design](https://support.claude.com/en/articles/14604416-get-started-with-claude-design) (Claude Help Center)
- [Claude Design now stays on brand for daily work](https://claude.com/resources/articles/claude-design-stays-on-brand-for-daily-work) (Anthropic)
- [Anthropic overhauls Claude Design](https://pureai.com/articles/2026/06/17/anthropic-overhauls-claude-design.aspx) (PureAI)
- [Introducing "vibe design" with Stitch](https://blog.google/innovation-and-ai/models-and-research/google-labs/stitch-ai-ui-design/) (Google)
- [Stitch updates at I/O 2026](https://blog.google/innovation-and-ai/models-and-research/google-labs/stitch-updates/) (Google)
- [Introducing Stitch Loop](https://blog.google/innovation-and-ai/models-and-research/google-labs/stitch-loop/) (Google)
- [Google Stitch review](https://uxpilot.ai/blogs/google-stitch-ai) (UX Pilot)
- [Agentation repository](https://github.com/benjitaylor/agentation) and [agentation.com](https://agentation.com/)
- [Open Design README](https://raw.githubusercontent.com/nexu-io/open-design/main/README.md)
- [Framer AI website builder](https://www.framer.com/wireframer/)
- [Wix launches Wix Harmony](https://www.wix.com/press-room/home/post/wix-launches-wix-harmony-the-ai-website-builder-that-merges-human-and-artificial-intelligence-rein) (Wix)
- [Build code components with AI, right inside Webflow](https://webflow.com/blog/ai-code-components) (Webflow)
- [Lovable company profile](https://www.sacra.com/c/lovable) (Sacra)
- [Web accessibility lawsuits](https://www.levelaccess.com/blog/web-accessibility-lawsuits) (Level Access)
- [2025 midyear accessibility lawsuit report](https://blog.usablenet.com/2025-midyear-accessibility-lawsuit-report-key-legal-trends) (UsableNet)
- [AI website builder statistics 2026](https://www.hostinger.com/blog/ai-website-builder-statistics) (Hostinger)
