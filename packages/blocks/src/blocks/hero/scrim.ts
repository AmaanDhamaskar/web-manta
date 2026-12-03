// How the words over a picture stay readable whatever the picture shows: the
// picture is covered by a scrim, a layer of one of the brand's colours, see-through
// enough to show the picture and solid enough that the words keep their contrast
// over the whitest and the blackest picture alike. No React here.

import type { Brand } from "@builder/site-model";

import { brandVariables } from "../../brand/brand-to-css";

/**
 * The contrast the words must keep over the scrim, whatever is behind it: WCAG
 * AA for ordinary text (4.5), plus a margin for the browser rounding each
 * colour channel when it blends the scrim.
 */
export const scrimContrast = 4.6;

/** What the scrim is made of, for one brand. */
export interface Scrim {
  /**
   * The brand colour the scrim (and the band, when no picture is shown) is made
   * of: the darker of the text and background colours; the words take the lighter.
   */
  readonly color: "text" | "background";
  /** How solid the scrim is, from 0 to 1: the least that keeps the words readable, in hundredths. */
  readonly opacity: number;
}

type Rgb = readonly [number, number, number];

const rgb = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

/** WCAG 2.x relative luminance of a colour whose channels may lie between whole values. */
export function luminance([red, green, blue]: Rgb): number {
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

/** The colour the browser draws for `top` at `opacity` over `under` (blended channel by channel, as CSS does). */
export const blend = (top: Rgb, opacity: number, under: Rgb): Rgb => [
  opacity * top[0] + (1 - opacity) * under[0],
  opacity * top[1] + (1 - opacity) * under[1],
  opacity * top[2] + (1 - opacity) * under[2],
];

/**
 * The contrast of `words` over `behind`, counted as positive only when the words
 * are the lighter: a scrim the words are darker than has failed, even if the
 * ratio is high, since some picture between would then match the words exactly.
 */
export function wordsContrast(words: Rgb, behind: Rgb): number {
  const light = luminance(words);
  const dark = luminance(behind);
  return light > dark ? (light + 0.05) / (dark + 0.05) : 0;
}

export const white: Rgb = [255, 255, 255];
export const black: Rgb = [0, 0, 0];

/**
 * The scrim for a brand: its darker colour of text and background, at the least
 * opacity (in hundredths) at which the lighter colour keeps `scrimContrast` over
 * the scrim on a pure white picture and on a pure black one. Every colour of a
 * picture lies channel by channel between the two, and so does every colour the
 * scrim makes over it, so the words keep their contrast over any picture, over
 * the band shown when there is none, and over a picture that fails to load. A
 * brand whose two colours cannot get there gets a solid scrim (1). The colours
 * are the ones the page is drawn with (`brandVariables`), so a brand read with
 * problems is measured as drawn.
 */
export function heroScrim(brand: Brand): Scrim {
  const variables = brandVariables(brand);
  // brandVariables writes every colour (a fallback for one it cannot read).
  const text = rgb(variables["--site-color-text"] ?? "#000000");
  const background = rgb(variables["--site-color-background"] ?? "#ffffff");
  const color = luminance(text) <= luminance(background) ? "text" : "background";
  const [scrim, words] = color === "text" ? [text, background] : [background, text];
  for (let hundredths = 0; hundredths <= 100; hundredths += 1) {
    const opacity = hundredths / 100;
    if (
      wordsContrast(words, blend(scrim, opacity, white)) >= scrimContrast &&
      wordsContrast(words, blend(scrim, opacity, black)) >= scrimContrast
    ) {
      return { color, opacity };
    }
  }
  return { color, opacity: 1 };
}
