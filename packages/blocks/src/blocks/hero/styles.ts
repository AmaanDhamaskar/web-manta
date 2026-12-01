import { css } from "../../contract/css";

/**
 * The hero's stylesheet. Narrow screens first: one column, the words then the
 * picture. Nothing has a fixed height: the image-behind layout has a smallest
 * height and grows with its words.
 *
 * Long words wrap anywhere (a heading of one unbroken word on a phone), every
 * column and the words' box can shrink below their content (`min-width: 0`),
 * and two long button labels wrap onto rows of their own.
 *
 * Pictures beside or below the words keep their own shape up to a cap
 * (24rem high on phones, 36rem from 48rem), past which a tall picture is
 * cropped, not squeezed, so a portrait photo never makes the section screens
 * tall. Behind the words, the picture covers the section, cropped to fill it.
 *
 * Over a picture, the words and the outlined button take the brand's lighter
 * colour of text and background, on a scrim of the darker (its opacity is set by
 * the component, see ./scrim.ts); focus rings and hovered buttons use the same
 * pair, so they keep their contrast too.
 */
export const heroStyles = css`
  .sb-hero {
    position: relative;
    background-color: var(--site-color-background);
    color: var(--site-color-text);
  }

  .sb-hero__inner {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
    gap: var(--site-space-7);
    max-width: var(--site-width-content);
    margin-inline: auto;
    padding: var(--site-space-section) var(--site-space-gutter);
  }

  .sb-hero__words {
    display: flex;
    flex-direction: column;
    gap: var(--site-space-5);
    min-width: 0;
    max-width: var(--site-width-text);
    text-align: start;
  }

  .sb-hero__heading {
    font-size: var(--site-text-4xl);
    overflow-wrap: anywhere;
  }

  .sb-hero__text {
    color: var(--site-color-muted-text);
    font-size: var(--site-text-lg);
    overflow-wrap: anywhere;
  }

  .sb-hero__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--site-space-3);
    min-width: 0;
    padding-block-start: var(--site-space-2);
  }

  /* On phones the buttons share a row and fill it, or take a row each when their
     words are long; at least 44px each way, the size of a fingertip. */
  .sb-hero__action {
    flex: 1 1 auto;
    min-width: 2.75rem;
    min-height: 2.75rem;
  }

  /* The second button is outlined, not filled: it stands out less by its shape,
     not by its colour alone. */
  .sb-hero__action--second {
    border-color: currentColor;
    background-color: transparent;
    color: inherit;
  }

  /* The picture's file and, when it fails, the builder's panel share one cell. */
  .sb-hero__picture {
    display: grid;
    /* A column that can shrink. Without this rule a failed file's description can
       make the column wider than the picture's box, and the panel holding the
       builder's note is then cut off at the box's edge. A test in hero.spec.ts
       fails without it, with a description of 300 Japanese characters on the
       largest brand, 320 wide, split and centred; its name begins
       "the description of a picture whose file fails stays inside its panel". */
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    width: 100%;
  }

  .sb-hero__picture .sb-image__file {
    grid-area: 1 / 1;
    max-height: 24rem;
    object-fit: cover;
  }

  /* A picture still to add (builder markup only): its shape is the box's least
     height, and the box grows with its note, so every word of a long note is
     inside it, on its own panel colour. */
  .sb-hero__picture.sb-image--missing {
    display: flex;
    flex-direction: column;
    overflow: visible;
  }

  .sb-hero__picture .sb-image__placeholder {
    flex: 1 0 auto;
    height: auto;
  }

  /* A file that failed (builder markup only): the file stays in its cell,
     unseen, holding the picture's capped shape, and the panel with its note lies
     over it in the same cell, which grows when the note needs more room. The
     primitive's fallback box (its shape held at the cap, so a long note was cut
     off) gives way to its panel. */
  .sb-hero__picture .sb-image__file[hidden] {
    visibility: hidden;
  }

  .sb-hero__picture .sb-image__file[hidden] + .sb-image__fallback {
    display: contents;
  }

  .sb-hero__picture .sb-image__fallback .sb-image__placeholder {
    grid-area: 1 / 1;
  }

  /* An unbroken run in the note (a web address) wraps rather than widening the
     page. Goes when M2-T08 gives the primitive's own words these rules. */
  .sb-hero__picture .sb-image__placeholder-words {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .sb-hero__picture--to-add {
    max-width: var(--site-width-text);
  }

  /* Words in the middle. */
  .sb-hero--centred .sb-hero__inner {
    justify-items: center;
  }

  .sb-hero--centred .sb-hero__words {
    align-items: center;
    text-align: center;
  }

  .sb-hero--centred .sb-hero__actions {
    justify-content: center;
  }

  /* Words over a picture: a band at least about half a screen high, the words
     centred in it top to bottom. */
  .sb-hero--image-behind {
    display: grid;
    align-items: center;
    min-height: 26rem;
    isolation: isolate;
  }

  .sb-hero--image-behind .sb-hero__inner {
    z-index: 1;
    width: 100%;
  }

  .sb-hero--image-behind .sb-hero__text {
    color: inherit;
  }

  .sb-hero__backdrop {
    position: absolute;
    inset: 0;
    max-width: none;
    border-radius: 0;
  }

  /* Cover the band, cropping rather than stretching. A file that fails to load
     shows no words of its own (its description stays for screen readers) under
     the hero's words; nor does the builder's placeholder for it. */
  .sb-hero__backdrop .sb-image__file,
  .sb-hero__backdrop .sb-image__fallback {
    width: 100%;
    height: 100%;
    object-fit: cover;
    color: transparent;
  }

  .sb-hero__backdrop .sb-image__placeholder-words {
    visibility: hidden;
  }

  /* A file that failed in the builder is hidden, uncovering the placeholder: the
     primitive's own display rule would otherwise keep the broken file drawn. */
  .sb-hero__backdrop .sb-image__file[hidden] {
    display: none;
  }

  .sb-hero__scrim {
    position: absolute;
    inset: 0;
  }

  /* The scrim and the band are the darker of the brand's text and background
     colours; the words the lighter. */
  .sb-hero--scrim-text {
    background-color: var(--site-color-text);
    color: var(--site-color-background);
  }

  .sb-hero--scrim-text .sb-hero__scrim {
    background-color: var(--site-color-text);
  }

  .sb-hero--scrim-background {
    background-color: var(--site-color-background);
    color: var(--site-color-text);
  }

  .sb-hero--scrim-background .sb-hero__scrim {
    background-color: var(--site-color-background);
  }

  /* Over a picture both buttons are edged in the words' colour, so the main one
     is a button whatever the main colour; it stays filled and the second does not. */
  .sb-hero--scrim-text .sb-hero__action {
    border-color: var(--site-color-background);
  }

  .sb-hero--scrim-background .sb-hero__action {
    border-color: var(--site-color-text);
  }

  .sb-hero--scrim-text .sb-hero__action:hover {
    border-color: var(--site-color-background);
    background-color: var(--site-color-background);
    color: var(--site-color-text);
  }

  .sb-hero--scrim-text .sb-hero__action:focus-visible {
    outline-color: var(--site-color-background);
  }

  .sb-hero--scrim-background .sb-hero__action:focus-visible {
    outline-color: var(--site-color-text);
  }

  @media (min-width: 30rem) {
    .sb-hero__action {
      flex: 0 1 auto;
    }
  }

  @media (min-width: 48rem) {
    .sb-hero--split .sb-hero__inner {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: var(--site-space-8);
    }

    .sb-hero--split.sb-hero--no-picture .sb-hero__inner {
      grid-template-columns: minmax(0, 1fr);
    }

    .sb-hero__picture .sb-image__file {
      max-height: 36rem;
    }

    .sb-hero--image-behind {
      min-height: 34rem;
    }
  }
`;
