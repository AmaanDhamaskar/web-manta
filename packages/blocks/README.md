# @builder/blocks

The sections a site is made of. `@builder/blocks/definitions` has no React (definitions, registry, fonts, `brandToCss`); `@builder/blocks/components` has the components, CSS, renderers and primitives; `@builder/blocks/samples` has the gallery's and the browser scan's samples, for tests and the gallery only. Copy `hero` or `header` (why: `docs/decisions.md`, M2-T01).

## A block is six files in `src/blocks/<type>/`

- `definition.ts`: each layout's schema, then `defineBlock(…)` with the fields of `BlockSpec`, among them `needs: { service, note }` for a service the block needs once downloaded and `structuredData(content, { site, page })` for search-engine data, one JSON object; no React. `defaults` gives each layout's starting content inline; a value layouts share is a `const` typed as the layout's content.
- `Component.tsx`: `export function <Name>Block({ layout, props, sectionId, context, headingLevel }: BlockComponentProps<typeof <type>Definition.layouts>)`, a plain function: no hooks, state, `document` or `window`. Call helpers as functions, not as JSX. `switch (layout)` narrows `props`.
- `styles.ts`: ``export const <type>Styles = css`…` ``.
- `fixtures.ts`: `BlockFixtures`, documented in `src/contract/types.ts`. Where a pattern or `.refine()` makes the generated longest words invalid, `checkBlock` names the field and what to add to `longest`, a hook that may only make the sample valid, never shorter than generated (a field it adds: than the sample with every optional field present).
- `index.tsx`: `defineBlockComponent(definition, Component, styles, fixtures)`.
- `<type>.test.tsx`: `checkBlock(<type>Block)`, then the block's own behaviour.

Register it with one line in `blockDefinitions` (`src/definitions.ts`) and one in `blockComponents` (`src/components.ts`).

## Schemas

- Each field is `field(schema, { label, help })`, `choice({ … }, { label, help })` or, for required text, `textToFill(max, …)`, in the owner's words (`docs/ui-guidelines.md`, section 9).
- Text and lists need `.max()` (lists up to 100), numbers `.min()` and `.max()`; optional fields use `.exactOptional()`, rules `.refine()` with a message. Prices are text. Nothing may change a value.
- Links, pictures, formatted text and addresses use `linkSchema`, `imageSchema`, `richTextSchema.max(n)`, `webAddressSchema` and `emailAddressSchema`.
- Each list item and optional field has a `start` naming no page, section or picture.
- The allow-list is `findFieldProblems` (`packages/site-model/src/schema/fields.ts`).

## Markup

- Content goes through `SiteLink`, `SiteImage` and `SiteRichText`, never a bare `<a>` or `<img>`.
- Mark each field edited in place with `{...editable(context, path)}`; the primitives take `field`.
- In an export, leave out what leads nowhere (`linkHref(…) === undefined`).
- Headings follow `HeadingLevel` (`src/contract/renderable.tsx`); at 1, load pictures `eager`.
- Classes start with `sb-<type>` (shared: `sb-button`, `sb-visually-hidden`); ids come from `sectionId`; words visitors read come from fields.
- HTML first: `<details>` for anything that opens and closes.
- Builder markup renders in a client component; export markup anywhere.

## Styles

- Colour (or `transparent`, `currentColor`), font: `--site-*` variables. Text size, leading, space (or `0`/`auto`), corners (or `0`): own `--site-*` family, also in `calc()`/`min()`/`max()`/`clamp()` with plain numbers. Free: sizes, positions, letter spacing.
- Narrow screens first. Only `@media`, `@supports` and `@container` wrap rules: no nesting, `@font-face`, own variables, `url()`, unquoted escapes.
- Logical directions: `padding-inline-start`, `inset-inline`, `text-align: start`.
- Long words wrap: a flex or grid child holding text gets `min-width: 0`, a button or link that may be one long word `overflow-wrap: anywhere`. A child holding a control (the menu button) keeps its width (`flex-shrink: 0`), capped at the line (`max-width: 100%`), its words breaking (`overflow-wrap: anywhere`); the cap holds only in a row that wraps or beside a child that shrinks. A picture still to add or whose file fails grows with its words; a block may set only its width.
- Words over a picture need a scrim whose contrast a test computes; the scan cannot (`hero/scrim.ts`).
- Look at `/dev/blocks?block=<type>` at 390 and 1440 wide in each brand: jsdom cannot see layout.

## Checks

`checkBlock`'s doc comment lists its checks, `apps/builder/e2e/blocks.spec.ts` the browser scan's. `npm run verify` and `npm run e2e` must pass.
