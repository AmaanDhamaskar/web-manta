# @builder/blocks

The sections a site is made of. `@builder/blocks/definitions` has no React (definitions, registry, fonts, `brandToCss`); `@builder/blocks/components` has the components, CSS, renderers and primitives. Copy the `header` block. Reasons are in `docs/decisions.md` (M2-T01).

## A block is six files in `src/blocks/<type>/`

- `definition.ts`: each layout's schema, then `defineBlock({ type, label, description, placement, layouts, defaults, tweaks?, needs?, structuredData? })`. No React. `defaults` holds each layout's starting content as a value written inline; a value two layouts share is a `const` typed as the layout's content.
- `Component.tsx`: `export function <Name>Block({ layout, props, sectionId, context }: BlockComponentProps<typeof <type>Definition.layouts>)`. A plain function: no hooks, no state, no `document` or `window`. Call helpers as functions, not as JSX components. `switch (layout)` narrows `props`.
- `styles.ts`: ``export const <type>Styles = css`…` ``.
- `fixtures.ts`: `BlockFixtures`. `full` gives every layout with every optional field and an item in every list; `examples` gives real businesses and edge cases (longest words, a removed page, a picture still to add).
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
- In an export, leave out what leads nowhere.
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
- Long words wrap. Give a flex or grid child that holds text `min-width: 0`, and a button or link that may be one long word `overflow-wrap: anywhere`. A child holding a control, such as the menu button, keeps its width (`flex-shrink: 0`) but is capped at the line (`max-width: 100%`), and the control's words may break (`overflow-wrap: anywhere`).
- Render the block at 320 wide with its longest words and look. jsdom cannot see layout.

## Checks

`checkBlock` covers every layout:

- the starting content and the full sample render with no accessibility problems, in builder and export markup;
- the full sample is full and passes `validateSection`;
- an export writes no editing attributes;
- every example passes and renders;
- every field has a label and help text;
- the stylesheet passes its check.

M2-T07's browser scan runs at 320, 390, 768, about 900 and 1440 wide, and checks that no two controls overlap. `npm run verify` must pass.

## Services and structured data

Declare a service the block needs once downloaded in `needs: { service, note }`. Search-engine data goes in `structuredData(content, { site, page })`, returning plain JSON.
