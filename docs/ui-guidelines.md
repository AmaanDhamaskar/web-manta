# UI guidelines

**The builder's interface follows [Stageshow](https://benji.org/stageshow), Benji Taylor's skill for building product UI that reads as real: simplified to what the person needs, framed on purpose, and moving only when something caused it.**

Stageshow is a skill for *illustrative* product UI (hero demos, feature cards, product stills), not a component library for applications. So this project uses it in two ways:

1. **As the house style.** Its craft rules for restraint, type, spacing, icons, colour and motion are adopted for the builder's own interface, adapted below from a staged demo to a working app.
2. **As a tool.** The skill itself builds every illustrative surface in the product: the animated demo on the home screen, empty states, starter-pack previews, and images for the README.

The skill is installed into this repository in task M0-T04. Its files are the authority: `SKILL.md`, then `references/craft.md`, `references/motion.md`, `references/looks.md` and `references/framing.md`. Read `craft.md` in full before any UI task. Where this page and the skill disagree about an illustrative surface, the skill wins; for the working interface, this page wins.

The second half of this page is about the person using the builder, who has never made a website. Those rules carry the same weight as the visual ones.

## 1. The subject is the owner's site

In a Stageshow scene one thing is the subject and everything else is quiet. In the builder the subject is always the site on the canvas. The chrome around it (chat, layers, inspector, toolbar) is support.

- The canvas gets the most room and the only strong colour on screen that is not the accent: the owner's own brand.
- Chrome is one neutral family. No panel competes with the canvas for attention.
- One primary action per view. In the workspace it changes with the stage: **Build**, then **Check**, then **Export**.
- Say it once. A state shown in the toolbar is not repeated in the chat, a badge and a toast.

## 2. Tokens

The builder's tokens mirror Stageshow's groups, so a Stageshow scene placed inside the app matches it with a direct mapping (the skill's `looks.md` describes mapping a product's tokens onto the kit).

| Group | Builder tokens | Maps to kit | Default (light) |
| --- | --- | --- | --- |
| Surfaces | `--ui-canvas`, `--ui-surface`, `--ui-chrome`, `--ui-well`, `--ui-raised` | `--ss-canvas`… | Warm grays; white surface |
| Lines | `--ui-line`, `--ui-line-faint` | `--ss-line`… | Translucent black |
| Text | `--ui-text-strong`, `--ui-text`, `--ui-text-faint` | `--ss-text-*` | Three grays |
| Icons | `--ui-icon`, `--ui-icon-faint` | `--ss-icon*` | Opaque grays |
| Accent | `--ui-accent`, `--ui-accent-soft`, `--ui-accent-text` | `--ss-accent*` | One colour: a blue, `#2a5bd7` (chosen in M0-T05; reasons and measured contrast in `docs/decisions.md`) |
| Status | `--ui-success`, `--ui-danger`, `--ui-warning`, each with `-soft` and `-text` | `--ss-success`… | Green, red, amber |
| Type | `--ui-font`, `--ui-mono` | `--ss-font`, `--ss-mono` | The system stack |
| Shape | `--ui-radius-sm` 6, `-md` 8, `-lg` 10, `-window` 12, `-pill` 999 | `--ss-radius-*` | px |
| Density | `--ui-control` 34, `--ui-row` 26 | `--ss-control`, `--ss-row` | px |
| Shadow | `--ui-shadow-card`, `-float`, `-window` | `--ss-shadow-*` | Soft and long, never hard |

Rules:

- **Five inks and one accent.** Status colours mean status and nothing else.
- **No purple as "the AI colour", and no sparkle, wand or star icons for AI features.** Show what the AI is doing in words ("Writing your About page").
- **Try the fill alone before adding a border.** A border is for separation, state, or focus.
- **Quiet is not faint.** Every text and control colour meets WCAG AA contrast against its real background.
- **Light theme first.** A dark theme is a second look built from the same tokens, where depth comes from a lighter surface, not from shadow. Build once, then check every look.
- **The token file is the list.** `apps/builder/src/ui/tokens.css` holds every token and is the only place a raw colour, radius or shadow value appears; it adds a few tokens to the table above (a stronger line, hover and press fills, the focus ring, type sizes, durations). Tests keep components to tokens and measure the contrast of every pair in use, including state and focus indicators, which an automated scan cannot judge.
- **Site tokens are separate.** `--site-*` variables belong to the owner's brand and exist only inside the preview. Builder chrome never reads them, and the site never reads `--ui-*`.

## 3. Type

- One family for the interface: the system stack, unless M0 records a reason to choose another.
- Real sizes: 12 to 15px for interface text, a line height of at least 1.3 for small text.
- Sentence case everywhere. Hierarchy comes from spacing and one step of weight, not from size jumps or capitals.
- Monospace appears only where the owner would expect it. In this product that is almost nowhere.

## 4. Spacing and alignment

- Words keep a 12px inset from the edge of any panel, card or hovered row. Never under 8px.
- Rows pad 12px; 8px in a dense list. A one-line row is not three times the height of its text.
- A button keeps 8 to 12px from the field or line above it.
- Gaps between neighbours are a fixed 8 to 12px, not leftover space.
- No near-tangents: two edges 1 to 3px apart look like a mistake. Line them up, or part them by at least 8px.
- Nested shapes pad evenly, and an outer radius equals the inner radius plus the padding between them.
- A control hugs its content. Centre labels on their letters, not their line box.
- Whitespace groups: a title sits closer to its own detail than to the next item.
- Hover and selection fills are inset and rounded.

## 5. Icons

- One set (Lucide), one stroke weight, one size (16px) across the interface. No hand-drawn glyphs.
- At 14px and under, use a filled style; thin outlines turn wiry.
- Emoji are content, never icons.
- An icon alone is not a label. Every icon-only button has a tooltip and an accessible name, and the main actions carry words.

## 6. Motion

The rule from Stageshow that matters most in a working app: **nothing moves without a cause, and nothing pops.**

- **Cause.** Motion answers the owner's action or reports something the system did. No ambient loops, no shimmer for decoration, no animation on load for its own sake.
- **Things arrive whole and in place.** While a site builds, each section arrives at its real height with its content, pushing the sections below it down. No empty box that fills in later, no layout jump.
- **Keep things mounted and move them.** Reordering a section slides it and its neighbours make room. A panel that changes content changes in place. Never unmount and remount where a move would tell the truth.
- **Change only what changed.** A button whose label changes crossfades the label and eases its width. A number that changes rolls only the digits that differ.
- **Feedback is fast; arrival is unhurried.** Hover, press and selection respond within about 150ms. Larger moves use the skill's two curves: travel `cubic-bezier(0.45, 0, 0.1, 1)`, arrival `cubic-bezier(0.25, 0.8, 0.25, 1)`. Groups stagger in reading order, 40 to 80ms apart.
- **Selection follows.** The selection outline on the canvas travels from one element to the next; it does not blink off and on.
- **Reduced motion.** With `prefers-reduced-motion`, moves become short fades and nothing travels. The interface must be fully usable this way.
- **The AI at work.** Progress is words that change with what is happening, placed where the work will land. Not a spinner over the whole canvas.

## 7. The workspace

```
┌────────────────────────────────────────────────────────────────────────┐
│  Site name ▾   Page: Home ▾        Desktop · Mobile     ↶ ↷   Check  Export │
├───────────────┬──────────────────────────────────────────┬─────────────┤
│               │                                          │             │
│   Chat        │               Canvas                     │  Inspector  │
│               │      ┌────────────────┐  ┌──────┐        │  (appears   │
│   what you    │      │   desktop      │  │mobile│        │  when some- │
│   asked and   │      │   artboard     │  │      │        │  thing is   │
│   what changed│      │                │  │      │        │  selected)  │
│               │      └────────────────┘  └──────┘        │             │
│  [ Describe a change…            ]                       │             │
└───────────────┴──────────────────────────────────────────┴─────────────┘
```

- Chat on the left, canvas in the middle, inspector on the right only when something is selected. Panels collapse; the canvas never drops below 60% of the width on a laptop.
- The chat input says what it will act on: "Change this section…", "Change this page…", "Change the whole site…".
- The inspector shows what the selected thing *is* in the owner's words ("Welcome banner"), then its content, then its layout choices as small pictures, then tweaks. Advanced options sit behind one disclosure.
- Windows and panels use the token radii and one shadow family. Columns run the full height of the window.

## 8. Where the Stageshow skill is used directly

| Surface | Kind | Notes |
| --- | --- | --- |
| Home screen, first visit | Animated hero, about 720 × 340, loops | Three to five beats: a brief is typed, sections arrive on a canvas, a heading is edited in place. Uses the builder's real tokens |
| Empty states | Stills | The project list with no projects; the canvas before a build |
| Starter-pack cards | Stills at card size | A believable page for a café, a salon, a plumber; real words only where the eye lands |
| README and docs | Stills | Filmed from the same scenes |

For each: follow the skill's workflow from plan to rehearsal, start from its closest gold example, and do not hand over until its filming check passes (`film.mjs --gate`). Keep its rehearsal notes beside the component.

The skill's repository includes other companies' app icons and brand marks for its example studies. **Do not ship those in this product.** Use only this product's own assets.

## 9. Plain language

The owner is not a designer or a developer. The interface never asks them to think like one.

| Say | Not |
| --- | --- |
| section | block, component, module |
| layout | variant |
| look, style, brand colours, fonts | design system, tokens, theme variables |
| page | route |
| picture, picture description | asset, alt text (explain once: "read aloud to people who can't see the picture") |
| versions | checkpoints, snapshots, commits |
| undo | revert, roll back |
| download your site | export, eject |
| AI | model, LLM (except in Settings) |
| "The AI service" | provider names, outside Settings |
| check my site | lint, audit, validate |
| works on phones | responsive, breakpoint |

- Never show JSON, a property name, a file path, a stack trace or an HTTP status code.
- Colours are shown as swatches with names ("Main colour", "Button text"). A hex value is available on request, not by default.
- The switch that stops the AI changing the look (the brand lock) is called **Keep my look**, in the look's settings and wherever it is mentioned; messages from the builder already point to it by that name.
- Every AI change is followed by one or two sentences on what changed, and an **Undo** beside it.
- Every error says what happened and what to do next, in that order. See the table in `docs/harness.md`.
- Buttons say what they do ("Build my site", "Download"), not "Submit" or "OK".
- Numbers a person does not need are not shown: no token counts outside Settings, no ids anywhere.

## 10. Behaviour

- **Nothing the owner can click produces a broken page.** A control that cannot apply is disabled and says why on hover and focus.
- **Defaults over decisions.** The builder chooses; the owner changes it if they care. A question is asked only when the answer changes what gets built.
- **Everything is undoable**, and the interface says so before a large change.
- **Progressive disclosure.** The first screen of any panel holds what most people need. The rest is one step away, never three.
- **Empty states teach.** They show what will appear there and the one thing to do next.
- **The builder is accessible too.** Every action is reachable by keyboard with a visible focus ring; dialogs trap focus and return it; the interface meets WCAG 2.2 AA.

## 11. Checking UI work

Stageshow's discipline is to film the result and look at it, not to trust the code. The same applies here.

1. Run the app and take screenshots at 1440 and 390 wide, in every state the task touches (empty, loading, full, error).
2. Look at them the way an exacting designer would: find the single wrong thing. An uneven inset, a label sitting low in its pill, two edges almost touching, a gray box where the eye lands, a word from the "Not" column above.
3. Tab through the screen. Turn on reduced motion and repeat any animated interaction.
4. Fix the largest fault first: layout, then hierarchy, then motion, then polish.

Reviewers do this themselves; they do not accept a screenshot they did not take.
