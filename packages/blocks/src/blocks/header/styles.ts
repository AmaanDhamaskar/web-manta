import { css } from "../../contract/css";

/**
 * The header's stylesheet. Narrow screens first: the menu folds behind its button
 * and opens over the page below the bar, and in the simple layout the button
 * takes a row of its own, the width of the screen.
 *
 * The menu sits in the bar only from the width the component found it fits at
 * (`sb-header--inline-md`, `-lg`, `-xl`: 48, 64 and 80rem; no class, never), and
 * only where the browser can show a closed `<details>` element's content
 * (`::details-content`); elsewhere the button stays, and still works. The rules
 * that put it in the bar are the same for each class, written once at that class's
 * width; a wider screen keeps them, since each is a minimum width.
 */
export const headerStyles = css`
  .sb-header {
    position: relative;
    border-block-end: 1px solid var(--site-color-border);
    background-color: var(--site-color-background);
    color: var(--site-color-text);
  }

  .sb-header__inner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--site-space-3) var(--site-space-4);
    max-width: var(--site-width-content);
    margin-inline: auto;
    padding: var(--site-space-3) var(--site-space-gutter);
  }

  .sb-header__home {
    display: inline-flex;
    flex: 1 1 auto;
    align-items: center;
    min-width: 0;
    min-height: 2.75rem;
    color: inherit;
    text-decoration: none;
  }

  .sb-header__name {
    min-width: 0;
    font-family: var(--site-font-heading);
    font-size: var(--site-text-xl);
    font-weight: 700;
    line-height: var(--site-leading-heading);
    overflow-wrap: anywhere;
  }

  .sb-header__logo {
    width: auto;
    max-width: 12rem;
    border-radius: var(--site-radius-sm);
  }

  .sb-header__logo .sb-image__file {
    width: auto;
    max-width: 100%;
    height: 2.75rem;
    object-fit: contain;
  }

  /* A logo still to add (builder markup only): its words in full, the box growing
     past its 3:1 shape when the brand's text is large rather than cutting them off. */
  .sb-header__logo.sb-image--missing {
    width: 9rem;
    overflow: visible;
  }

  /* The nav holds the menu button: it keeps its width, so the name beside it wraps
     instead, but never more than the line, where the button's word breaks. The
     inline rules let it grow and shrink. */
  .sb-header__nav {
    flex-shrink: 0;
    max-width: 100%;
  }

  .sb-header__disclosure > .sb-header__toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--site-space-2);
    min-height: 2.75rem;
    padding: var(--site-space-2) var(--site-space-4);
    border: 1px solid var(--site-color-border);
    border-radius: var(--site-radius-md);
    background-color: var(--site-color-surface);
    color: var(--site-color-text);
    font-family: var(--site-font-body);
    font-size: var(--site-text-base);
    font-weight: 600;
    line-height: var(--site-leading-heading);
    max-width: 100%;
    list-style: none;
    cursor: pointer;
    overflow-wrap: anywhere;
  }

  .sb-header__toggle::-webkit-details-marker {
    display: none;
  }

  /* A chevron drawn with two borders: a shape, the same in either direction of writing.
     It keeps its size when the button's word wraps beside it. */
  .sb-header__toggle::after {
    content: "";
    flex-shrink: 0;
    width: 0.45em;
    height: 0.45em;
    border-right: 2px solid currentColor;
    border-bottom: 2px solid currentColor;
    transform: translateY(-0.15em) rotate(45deg);
  }

  .sb-header__disclosure[open] > .sb-header__toggle::after {
    transform: translateY(0.15em) rotate(-135deg);
  }

  .sb-header__menu {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .sb-header__disclosure[open] .sb-header__menu {
    position: absolute;
    inset-block-start: 100%;
    inset-inline: 0;
    z-index: 10;
    display: flex;
    flex-direction: column;
    padding: var(--site-space-2) var(--site-space-gutter) var(--site-space-4);
    border-block-end: 1px solid var(--site-color-border);
    background-color: var(--site-color-background);
  }

  .sb-header__link {
    display: flex;
    align-items: center;
    min-width: 0;
    min-height: 2.75rem;
    padding: var(--site-space-2) 0;
    color: var(--site-color-text);
    font-size: var(--site-text-base);
    font-weight: 500;
    text-decoration: none;
    overflow-wrap: anywhere;
  }

  .sb-header__link:hover,
  .sb-header__link[aria-current="page"] {
    text-decoration: underline;
    text-decoration-color: var(--site-color-primary);
    text-decoration-thickness: 2px;
    text-underline-offset: 0.35em;
  }

  .sb-header__action {
    flex: 0 1 auto;
  }

  .sb-header--simple .sb-header__action {
    flex: 1 1 100%;
  }

  .sb-header--centred .sb-header__inner {
    justify-content: center;
  }

  .sb-header--centred .sb-header__home {
    flex-basis: 100%;
    justify-content: center;
    text-align: center;
  }

  .sb-header--centred .sb-header__name {
    font-size: var(--site-text-2xl);
  }

  /* From 48rem the simple layout keeps the name, the menu button and the other
     button on one row while the name has a third of it; past that the other button
     moves to a row of its own, at the end, before the name is squeezed. */
  @media (min-width: 48rem) {
    .sb-header--simple .sb-header__home {
      flex: 1 1 33%;
    }

    .sb-header--simple .sb-header__action {
      flex: 0 1 auto;
      margin-inline-start: auto;
    }

    .sb-header--centred .sb-header__inner {
      padding-block-start: var(--site-space-5);
    }

    /* A folded menu opens as a panel under the bar's content, not across the page. */
    .sb-header__inner {
      position: relative;
    }

    .sb-header__disclosure[open] .sb-header__menu {
      inset-inline: auto var(--site-space-gutter);
      min-width: 16rem;
      padding: var(--site-space-2) var(--site-space-4);
      border: 1px solid var(--site-color-border);
      border-radius: var(--site-radius-md);
    }

    .sb-header--centred .sb-header__disclosure[open] .sb-header__menu {
      inset-inline: 0;
      width: fit-content;
      margin-inline: auto;
    }
  }

  @media (min-width: 48rem) {
    @supports selector(::details-content) {
      .sb-header--inline-md .sb-header__disclosure > .sb-header__toggle {
        display: none;
      }

      .sb-header--inline-md .sb-header__disclosure::details-content {
        display: contents;
        content-visibility: visible;
      }

      .sb-header--inline-md .sb-header__menu,
      .sb-header--inline-md .sb-header__disclosure[open] .sb-header__menu {
        position: static;
        min-width: 0;
        display: flex;
        flex-direction: row;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--site-space-1) var(--site-space-4);
        padding: 0;
        border: 0;
        background-color: transparent;
      }

      .sb-header--simple.sb-header--inline-md .sb-header__home {
        flex: 0 0 auto;
        max-width: 50%;
      }

      .sb-header--simple.sb-header--inline-md .sb-header__nav {
        flex: 1 1 0;
        min-width: 0;
      }

      .sb-header--centred.sb-header--inline-md .sb-header__nav {
        flex-shrink: 1;
        min-width: 0;
      }

      .sb-header--centred.sb-header--inline-md .sb-header__menu {
        justify-content: center;
      }
    }
  }

  @media (min-width: 64rem) {
    @supports selector(::details-content) {
      .sb-header--inline-lg .sb-header__disclosure > .sb-header__toggle {
        display: none;
      }

      .sb-header--inline-lg .sb-header__disclosure::details-content {
        display: contents;
        content-visibility: visible;
      }

      .sb-header--inline-lg .sb-header__menu,
      .sb-header--inline-lg .sb-header__disclosure[open] .sb-header__menu {
        position: static;
        min-width: 0;
        display: flex;
        flex-direction: row;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--site-space-1) var(--site-space-4);
        padding: 0;
        border: 0;
        background-color: transparent;
      }

      .sb-header--simple.sb-header--inline-lg .sb-header__home {
        flex: 0 0 auto;
        max-width: 50%;
      }

      .sb-header--simple.sb-header--inline-lg .sb-header__nav {
        flex: 1 1 0;
        min-width: 0;
      }

      .sb-header--centred.sb-header--inline-lg .sb-header__nav {
        flex-shrink: 1;
        min-width: 0;
      }

      .sb-header--centred.sb-header--inline-lg .sb-header__menu {
        justify-content: center;
      }
    }
  }

  @media (min-width: 80rem) {
    @supports selector(::details-content) {
      .sb-header--inline-xl .sb-header__disclosure > .sb-header__toggle {
        display: none;
      }

      .sb-header--inline-xl .sb-header__disclosure::details-content {
        display: contents;
        content-visibility: visible;
      }

      .sb-header--inline-xl .sb-header__menu,
      .sb-header--inline-xl .sb-header__disclosure[open] .sb-header__menu {
        position: static;
        min-width: 0;
        display: flex;
        flex-direction: row;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--site-space-1) var(--site-space-4);
        padding: 0;
        border: 0;
        background-color: transparent;
      }

      .sb-header--simple.sb-header--inline-xl .sb-header__home {
        flex: 0 0 auto;
        max-width: 50%;
      }

      .sb-header--simple.sb-header--inline-xl .sb-header__nav {
        flex: 1 1 0;
        min-width: 0;
      }

      .sb-header--centred.sb-header--inline-xl .sb-header__nav {
        flex-shrink: 1;
        min-width: 0;
      }

      .sb-header--centred.sb-header--inline-xl .sb-header__menu {
        justify-content: center;
      }
    }
  }
`;
