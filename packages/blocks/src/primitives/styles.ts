import { css } from "../contract/css";

/** The primitives' own styles: pictures and their placeholders, links, formatted text. */
export const primitiveStyles = css`
  .sb-image {
    position: relative;
    display: block;
    max-width: 100%;
    overflow: hidden;
    border-radius: var(--site-radius-md);
  }

  .sb-image__file {
    display: block;
    width: 100%;
    height: auto;
  }

  .sb-image__fallback {
    display: none;
  }

  /* A picture whose file fails to load (builder markup only: SiteImage marks
     the file hidden). The file and the builder's panel share one cell: the
     file unseen, still taking its room, the panel over it, and the cell as
     high as the taller of the two (unless the block holds the box to a
     height, below). The unseen file can be taller than the picture's shape:
     Chromium lays out the file's description inside a file it cannot draw
     (280px wide, a 300-character description: 255.9px, and 186.7px without
     it). No block needs a rule of its own for it, except for a picture drawn
     behind other content, whose panel could not be read there: the block
     draws SiteImage's failedFileNote elsewhere and shows it while the file
     is hidden (the hero's two rules for its backdrop: the panel not drawn,
     the note shown).
     - A column that can shrink: without it a failed file can make the column
       wider than the picture's box, and the panel is cut off at the box's
       edge; hero.spec.ts's "a very wide picture whose file fails keeps its
       panel inside its box, …" fails.
     - A row that can shrink: in a box the block holds to a height (the hero's
       picture behind the words), the unseen file stays inside it; without it
       hero.spec.ts's "a picture behind the words whose file fails …" fails.
     - Unseen, not removed: with display: none in place of visibility the box
       loses the picture's shape, and hero.spec.ts's "a picture whose file
       fails keeps its shape and is read aloud once, …" fails.
     - The panel is never capped: with the box held to the picture's shape,
       the scan's "longest-file-fails" samples of the header and of the hero
       beside and below its words fail, and so does hero.spec.ts's "the
       description of a picture whose file fails stays inside its panel, …". */
  .sb-image:has(> .sb-image__file[hidden]) {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
  }

  .sb-image__file[hidden] {
    grid-area: 1 / 1;
    visibility: hidden;
  }

  .sb-image__file[hidden] + .sb-image__fallback {
    display: contents;
  }

  .sb-image__fallback > .sb-image__placeholder {
    grid-area: 1 / 1;
  }

  .sb-image__placeholder {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    min-height: 3rem;
    padding: var(--site-space-3);
    border: 2px dashed var(--site-color-border);
    border-radius: inherit;
    background-color: var(--site-color-surface);
    color: var(--site-color-muted-text);
    font-size: var(--site-text-sm);
    line-height: var(--site-leading-heading);
    text-align: center;
  }

  /* A note with an unbroken run (a web address, a long compound) wraps inside
     its box. Without it every "longest-picture-to-add" sample in blocks.spec.ts
     fails: the picture's box cuts its note off sideways. */
  .sb-image__placeholder-words {
    overflow-wrap: anywhere;
  }

  .sb-image--missing {
    width: 100%;
  }

  /* A picture still to add (builder markup only): its shape is its least height
     and it grows with its note, so no block needs a rule of its own for it.
     Without its display, flex-direction, overflow or height a
     "longest-picture-to-add" sample in blocks.spec.ts fails; without its flex,
     hero.spec.ts's "a short note for a picture still to add keeps the
     picture's shape and fills it, …". Clipped, not visible, so that a block
     holding the box to a height has the note cut off where the scan sees it:
     with visible, hero.spec.ts's "a picture still to add whose box a block
     holds to a height …" fails. A block's one-class display: none on such a
     picture loses to this two-class rule, as it does on a picture whose file
     failed to the failed-file rule above (its display: grid), so either
     stays drawn in the builder (no block hides one today). The note for a
     failed file drawn apart from its picture (SiteImage's failedFileNote) is
     drawn the same way: without it in these two rules the hero's
     image-behind "longest-file-fails" samples fail. */
  .sb-image.sb-image--missing,
  .sb-image.sb-image--note {
    display: flex;
    flex-direction: column;
    overflow: clip;
  }

  .sb-image--missing > .sb-image__placeholder,
  .sb-image--note > .sb-image__placeholder {
    flex: 1 0 auto;
    height: auto;
  }

  /* That note is drawn only once the block's stylesheet shows it, while the
     picture's file fails: without this rule hero.spec.ts's "a good file put
     into a picture whose file failed is shown, …" fails. */
  .sb-image.sb-image--note[hidden] {
    display: none;
  }

  .sb-link--inert {
    text-decoration: none;
  }

  .sb-rich-text > * + * {
    margin-block-start: var(--site-space-4);
  }

  .sb-rich-text :where(ul, ol) {
    padding-inline-start: var(--site-space-6);
  }

  .sb-rich-text :where(li + li) {
    margin-block-start: var(--site-space-1);
  }

  .sb-rich-text :where(a) {
    color: var(--site-color-primary);
    text-decoration-thickness: 1px;
    text-underline-offset: 0.15em;
  }
`;
