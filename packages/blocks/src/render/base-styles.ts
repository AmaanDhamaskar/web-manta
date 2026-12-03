import { css } from "../contract/css";

/**
 * What every site's markup needs before any block's own stylesheet: the root's
 * fonts and colours, long words that wrap rather than widen the page, headings,
 * the shared button, the placeholders the builder shows, and the visually hidden
 * text. Directions are logical (`inline`, `block`, `start`), so a site written
 * right to left mirrors. Everything is inside `.sb-site`, so none of
 * it reaches the builder's own interface around the preview, and the builder's own
 * reset is undone where a block depends on it.
 */
export const baseStyles = css`
  .sb-site {
    background-color: var(--site-color-background);
    color: var(--site-color-text);
    font-family: var(--site-font-body);
    font-size: var(--site-text-base);
    line-height: var(--site-leading-body);
    overflow-wrap: break-word;
    -webkit-text-size-adjust: 100%;
    text-size-adjust: 100%;
  }

  .sb-site *,
  .sb-site *::before,
  .sb-site *::after {
    box-sizing: border-box;
  }

  .sb-site :where(h1, h2, h3, h4) {
    margin: 0;
    font-family: var(--site-font-heading);
    font-weight: 700;
    line-height: var(--site-leading-heading);
    text-wrap: balance;
  }

  .sb-site :where(p, ul, ol, figure, blockquote) {
    margin: 0;
  }

  .sb-site :where(a) {
    color: inherit;
  }

  .sb-site :where(a, button, summary, input, select, textarea):focus-visible {
    outline: 3px solid var(--site-color-primary);
    outline-offset: 2px;
  }

  .sb-main {
    display: block;
  }

  .sb-section {
    scroll-margin-block-start: var(--site-space-6);
  }

  .sb-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    max-width: 100%;
    min-height: 2.75rem;
    padding: var(--site-space-2) var(--site-space-5);
    border: 2px solid var(--site-color-primary);
    border-radius: var(--site-radius-md);
    background-color: var(--site-color-primary);
    color: var(--site-color-on-primary);
    font-family: var(--site-font-body);
    font-size: var(--site-text-base);
    font-weight: 600;
    line-height: var(--site-leading-heading);
    text-align: center;
    text-decoration: none;
    overflow-wrap: anywhere;
  }

  .sb-button:hover {
    background-color: var(--site-color-text);
    border-color: var(--site-color-text);
    color: var(--site-color-background);
  }

  .sb-visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }

  .sb-placeholder {
    margin: var(--site-space-4) var(--site-space-gutter);
    padding: var(--site-space-4);
    border: 2px dashed var(--site-color-border);
    border-radius: var(--site-radius-md);
    background-color: var(--site-color-surface);
    color: var(--site-color-text);
  }

  .sb-placeholder__title {
    font-weight: 700;
  }

  .sb-placeholder__detail {
    color: var(--site-color-muted-text);
    font-size: var(--site-text-sm);
  }
`;
