# @builder/blocks

The sections a site is made of. `@builder/blocks/definitions` has no React (definitions, registry, fonts, `brandToCss`); `@builder/blocks/components` has the components, CSS, renderers and primitives. Copy the `hero` block, or the `header`. Reasons are in `docs/decisions.md` (M2-T01).

## A block is six files in `src/blocks/<type>/`

- `definition.ts`: each layout's schema, then `defineBlock({ type, label, description, placement, layouts, defaults, tweaks?, needs?, structuredData? })`. No React. `defaults` holds each layout's starting content as a value written inline; a value two layouts share is a `const` typed as the layout's content.
- `Component.tsx`: `export function <Name>Block({ layout, props, sectionId, context, headingLevel }: BlockComponentProps<typeof <type>Definition.layouts>)`. A plain function: no hooks, no state, no `document` or `window`. Call helpers as functions, not as JSX components. `switch (layout)` narrows `props`.
- `styles.ts`: ``export const <type>Styles = css`…` ``.
- `fixtures.ts`: `BlockFixtures`. `full` gives every layout with every optional field and an item in every list; `examples` gives real businesses and edge cases (a removed page, a picture still to add). The longest words are generated from the schema; for a field with a pattern or a `.refine()`, add `longest: { <layout>: (generated, kind) => ({ ...generated, <field>: <a valid value at its limit> }) }` (`checkBlock` names the field). The hook may only make the sample valid, and never shorter: change a value that fails its schema, or the fields under a failing rule (only the field it names, if it names one with `path`), with no text shorter and no list shorter than generated; everything else comes back exactly as generated (return `generated` for a kind that already passes), or `checkBlock` fails and the generated sample is used. So give a patterned field the `.max()` of the longest value its pattern matches.
- `index.tsx`: `defineBlockComponent(definition, Component, styles, fixtures)`.
- `<type>.test.tsx`: `checkBlock(<type>Block)`, then the block's own behaviour.

Register it with one line in `blockDefinitions` (`src/definitions.ts`) and one in `blockComponents` (`src/components.ts`).

## Schemas

- Every field is `field(schema, { label, help })` or `choice({ … }, { label, help })`, in the owner's words (`docs/ui-guidelines.md`, section 9).
- Text needs `.max()`, lists `.max()` up to 100, numbers `.min()`/`.max()`. Optional fields use `.exactOptional()` and rules `.refine()` with a message. Prices are text. Nothing may change a value.
- Links, pictures, formatted text and addresses use the shared `linkSchema`, `imageSchema`, `richTextSchema.max(n)`, `webAddressSchema` and `emailAddressSchema`.
- Every list item and optional field has a `start` that names no page, section or picture: `https://example.com`, `0113 496 0000`, `{ alt: "", wanted: "…" }`.
- The allow-list is `findFieldProblems` (`packages/site-model/src/schema/fields.ts`).

## Markup

- Use `SiteLink`, `SiteImage` and `SiteRichText`, never a bare `<a>` or `<img>`, for content.
- Mark each field edited in place with `{...editable(context, path)}`; the primitives take `field`.
- In an export, leave out what leads nowhere (`linkHref(…) === undefined`).
- `headingLevel`: 1 for the page's first shown section, else 2. With a heading, write it at that level and items one below; without, items at that level, but at 1 `<PageTitleHeading>` then items at 2. At 1, load pictures `eager`.
- Classes start with `sb-<type>`; the shared ones are `sb-button` and `sb-visually-hidden`. Ids come from `sectionId`. Words visitors read come from fields.
- Use HTML first: `<details>` for anything that opens and closes.
- Builder markup renders in a client component; export markup renders anywhere.

## Styles

- Use only `--site-*` variables for colour, font, text size, space and corners (`siteVariableNames`):
  - `--site-color-{background,surface,text,muted-text,primary,on-primary,accent,border}`
  - `--site-font-{heading,body}`
  - `--site-text-{sm,base,lg,xl,2xl,3xl,4xl}`
  - `--site-leading-{body,heading}`
  - `--site-space-{1…8,section,gutter}`
  - `--site-width-{content,text}`
  - `--site-radius-{sm,md,lg,pill}`
- Write narrow screens first. Only `@media`, `@supports` and `@container` wrap rules: no nesting, no `@font-face`, no variables of your own, no `url()`.
- Use logical directions: `padding-inline-start`, `inset-inline`, `text-align: start`.
- Long words wrap. Give a flex or grid child that holds text `min-width: 0`, and a button or link that may be one long word `overflow-wrap: anywhere`. A child holding a control, such as the menu button, keeps its width (`flex-shrink: 0`) but is capped at the line (`max-width: 100%`), and the control's words may break (`overflow-wrap: anywhere`); the cap holds only in a row that wraps or beside a child that shrinks, so in a row that cannot wrap, give a neighbour room to give. A picture placeholder's box must grow with a 300-character note (the hero's `.sb-hero__picture` rules).
- Words over a picture need a scrim whose contrast a test computes; the scan cannot (`hero/scrim.ts`).
- Look at the block in `/dev/blocks?block=<type>` (`npm run dev`): every layout and sample, its longest words included, at 390 and 1440 wide, in each brand. jsdom cannot see layout.

## Checks

`checkBlock` covers every layout:

- the starting content and the full sample render with no accessibility problems, in builder and export markup;
- the full sample is full and passes `validateSection`;
- an export writes no editing attributes;
- every example passes and renders;
- every field has a label and help text;
- the stylesheet passes its check;
- each layout's longest-words samples (every field at its limit, in wide letters, Japanese, and Korean, Thai and emoji; and wide letters with every optional field left out), after `longest`, pass `validateSection` and render.

The browser scan (`apps/builder/e2e/blocks.spec.ts`, in `npm run e2e`) finds a new block in the catalogue by itself and lays out every sample at 320, 390, 768, 900 and 1440 wide, closed and open: that it drew its block, sideways scrolling, clipping, overlapping or covered controls, and (in builder markup) the accessibility tree's names; accessibility at 320 and 1440. It also lays each sample out on every brand at 390 in export markup, with accessibility. `BLOCK_SCAN=full` checks everything on every brand at every width. `npm run verify` and `npm run e2e` must pass.

## Services and structured data

Declare a service the block needs once downloaded in `needs: { service, note }`. Search-engine data goes in `structuredData(content, { site, page })`, returning plain JSON.
