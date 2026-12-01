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

  .sb-image--missing,
  .sb-image__fallback {
    width: 100%;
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
