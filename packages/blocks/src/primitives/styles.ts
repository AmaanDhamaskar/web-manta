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

  .sb-image__file[hidden] + .sb-image__fallback {
    display: block;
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

  .sb-image--missing,
  .sb-image__fallback {
    width: 100%;
  }

  /* A picture still to add (builder markup only): its shape is its least height
     and it grows with its note, so no block needs a rule of its own for it.
     Without its display, flex-direction, overflow or height a
     "longest-picture-to-add" sample in blocks.spec.ts fails; without its flex,
     hero.spec.ts's "a short note for a picture still to add fills the
     picture's shape". Clipped, not visible, so that a block holding the box to
     a height has the note cut off where the scan sees it: with visible,
     hero.spec.ts's "a picture still to add whose box a block holds to a
     height …" fails. */
  .sb-image.sb-image--missing {
    display: flex;
    flex-direction: column;
    overflow: clip;
  }

  .sb-image--missing > .sb-image__placeholder {
    flex: 1 0 auto;
    height: auto;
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
