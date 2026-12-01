// From what screen width the header's menu fits in the bar beside the name (or
// logo) and the button. Narrower than that, the menu folds behind its button,
// which works at every width; a menu too long for even the widest bar always
// folds. HTML and CSS cannot tell whether a row of links fits, so the header
// estimates it from the words, generously (the largest text size and the widest
// side space a brand may choose, wide characters at 1em, and a margin on top),
// and picks one of the stylesheet's widths.

/** The widths, in rem, at which the stylesheet can show the menu in the bar. */
export const inlineWidths = { md: 48, lg: 64, xl: 80 } as const;
export type InlineFrom = keyof typeof inlineWidths;

/**
 * The widest the bar gets (`--site-width-content`), in rem: its own side space is
 * inside that width, so the room for content is this less the side space.
 */
const contentWidth = 72;
/** The page's side space at its widest (`--site-space-gutter` with roomy spacing), in rem, on both sides. */
const sideSpace = 2 * 3.5;
/** The largest text size a brand may choose, in rem: menu text and the button. */
const textSize = 1.125;
/** The business name at the largest text size (`--site-text-xl`, large), in rem. */
const nameSize = 1.5;
/** The button's inner space, in rem. */
const buttonSpace = 3;
/** The room between two links, and between the name, the menu and the button, in rem. */
const gap = 1.25;
/**
 * How much more room the estimate asks for than it adds up to. A menu folded that
 * would have fitted costs a press of the button; links wrapped onto a second row
 * look broken, so the estimate leans towards folding.
 */
const margin = 1.15;

/**
 * Wide characters, about 1em each: Chinese, Japanese and Korean scripts, the kana
 * block's shared marks (the long-vowel mark "ー" is in no script), CJK punctuation
 * and full-width forms.
 */
const wide =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u30ff\uff00-\uffef]/u;

/**
 * One character's width in em of its font, on the generous side for the shipped
 * fonts. Measured in Chromium on the three brands' extremes: with the margin, the
 * estimate is 6% (Japanese) to 18% (Latin) above the real row.
 */
function characterWidth(character: string): number {
  if (wide.test(character)) return 1;
  if (character === "W" || character === "M") return 0.88;
  if (character === "w" || character === "m") return 0.74;
  if (/\s/u.test(character)) return 0.28;
  if (/[\p{Lu}\p{Nd}]/u.test(character)) return 0.66;
  return 0.53;
}

/** A text's width in em of its font. */
const textWidth = (text: string): number =>
  [...text].reduce((sum, character) => sum + characterWidth(character), 0);

export interface MenuMeasure {
  layout: "simple" | "centred";
  /** The business name, when it is shown in words. */
  name: string;
  /** The logo's width in rem when it is shown instead of the name. */
  logoWidth?: number;
  links: readonly string[];
  action?: string;
}

/**
 * The room, in rem, the bar's row needs for the menu: the links, the button and
 * (in the simple layout) the name or logo, with the gaps between them and the
 * margin on top. The centred layout puts the name on its own row.
 */
export function menuRow(measure: MenuMeasure): number {
  const links =
    measure.links.reduce((sum, label) => sum + textWidth(label) * textSize, 0) +
    Math.max(0, measure.links.length - 1) * gap;
  const button =
    measure.action === undefined
      ? 0
      : textWidth(measure.action) * textSize * 1.05 + buttonSpace + gap;
  const name =
    measure.layout === "centred"
      ? 0
      : (measure.logoWidth ?? textWidth(measure.name) * nameSize * 1.05) + gap;
  return (links + button + name) * margin;
}

/** The room for the row at a stylesheet width, in rem: the bar's content, without its side space. */
export const roomAt = (step: InlineFrom): number =>
  Math.min(inlineWidths[step], contentWidth) - sideSpace;

/**
 * The narrowest width the menu fits in the bar from, or `undefined` when it never
 * does (or there is no menu).
 */
export function menuFitsFrom(measure: MenuMeasure): InlineFrom | undefined {
  if (measure.links.length === 0) return undefined;
  const row = menuRow(measure);
  return (["md", "lg", "xl"] as const).find((step) => row <= roomAt(step));
}
