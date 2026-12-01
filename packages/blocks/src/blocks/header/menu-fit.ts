// From what screen width the header's menu fits in the bar beside the name (or
// logo) and the button. Narrower than that, the menu folds behind its button,
// which works at every width; a menu too long for even the widest bar always
// folds. HTML and CSS cannot tell whether a row of links fits, so the header
// estimates it from the words and the site's own brand (its text sizes, its
// spacing, whether its fonts are shipped or the device's own), and picks one of
// the stylesheet's widths. The estimate is plain arithmetic on the content and
// the brand: the server and the browser give the same answer, and nothing is
// measured in the browser.
//
// Calibrated in Chromium (docs/decisions.md, M2-T07): the character widths are
// the widest of the six fonts a brand may choose, at the name's weight (700); the
// sizes and spaces are read from the brand's own `--site-*` values.

import type { Brand } from "@builder/site-model";

import { brandVariables } from "../../brand/brand-to-css";
import { fontById } from "../../brand/fonts";

/** The widths, in rem, at which the stylesheet can show the menu in the bar. */
export const inlineWidths = { md: 48, lg: 64, xl: 80 } as const;
export type InlineFrom = keyof typeof inlineWidths;

/**
 * Room a scroll bar may take from the page at a stylesheet width, in rem: a
 * media query's width includes the bar (17px on Windows), the page's does not.
 */
const scrollBar = 1.0625;

/** The two pixels of border on each side of the header's button, in rem. */
const buttonBorders = 0.25;

/**
 * How much more room the estimate asks for than it adds up to. A menu folded that
 * would have fitted costs a press of the button; links wrapped onto a second row
 * look broken, so the estimate leans towards folding, and more so with the
 * fonts every device has, whose widths differ from one device to the next.
 */
const margins = { shipped: 1.05, system: 1.12 } as const;

/**
 * The advance of each printable ASCII character (space to "~"), in hundredths of
 * an em: the widest of the six site fonts at weight 700, measured in Chromium
 * (the shipped fonts from their files; the system stacks as this computer draws
 * them). The links (weight 500) and the button (600) are a little narrower.
 */
const asciiWidths = [
  26, 34, 55, 87, 65, 102, 78, 34, 41, 41, 62, 63, 33, 58, 33, 66, 70, 49, 64, 65, 68, 64, 65, 61,
  65, 65, 33, 34, 68, 61, 68, 61, 105, 76, 74, 74, 82, 68, 63, 78, 88, 43, 61, 83, 65, 96, 77, 80,
  73, 80, 79, 65, 71, 76, 75, 104, 74, 73, 66, 38, 64, 38, 82, 83, 52, 58, 63, 58, 64, 56, 42, 61,
  66, 33, 33, 64, 34, 98, 66, 61, 64, 63, 51, 56, 44, 65, 60, 90, 59, 60, 57, 47, 37, 47, 64,
] as const;

/**
 * Wide characters, a little over 1em each (1.02em measured): Chinese, Japanese
 * and Korean scripts, the kana block's shared marks (the long-vowel mark "ー" is
 * in no script), CJK punctuation and full-width forms.
 */
const wide =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u30ff\uff00-\uffef]/u;
/** A picture character (emoji), drawn at about 1.25em whatever the font. */
const pictograph = /\p{Extended_Pictographic}/u;
/**
 * What adds no width of its own: marks drawn over or under the letter before
 * them (below), and, by code point, the zero-width space, non-joiner and joiner,
 * the word joiner, variation selectors, skin tones and tag characters.
 */
const zeroWidthRanges: readonly (readonly [number, number])[] = [
  [0x200b, 0x200d],
  [0x2060, 0x2060],
  [0xfe00, 0xfe0f],
  [0x1f3fb, 0x1f3ff],
  [0xe0020, 0xe007f],
];
const mark = /[\p{Mn}\p{Me}]/u;
const isZeroWidth = (character: string, code: number): boolean =>
  mark.test(character) || zeroWidthRanges.some(([from, to]) => code >= from && code <= to);
/** One of the two regional indicators a flag is written with. */
const regionalIndicator = /[\u{1f1e6}-\u{1f1ff}]/u;
const zeroWidthJoiner = "\u200d";

/** A character outside ASCII that is not wide, a picture or zero-width, in em. */
function otherWidth(character: string): number {
  // A Latin letter with an accent counts as the letter.
  const base = character.normalize("NFD").codePointAt(0) ?? 0;
  if (base >= 0x20 && base <= 0x7e) return (asciiWidths[base - 0x20] ?? 100) / 100;
  if (/\p{Script=Thai}/u.test(character)) return 0.7;
  if (/\p{Lu}/u.test(character)) return 0.82;
  if (/\p{L}|\p{Mc}|\p{Nd}/u.test(character)) return 0.72;
  // Dashes, quotes, ellipses and other signs: up to 1em.
  return 1;
}

/**
 * A text's width in em of its font. Characters are read one code point at a
 * time with regular expressions, so Node and every browser read them alike: a
 * picture joined to the one before it (a family) adds nothing, and a flag's two
 * regional indicators count once.
 */
export function textWidth(text: string): number {
  let width = 0;
  let previous = "";
  let openFlag = false;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code >= 0x20 && code <= 0x7e) {
      width += (asciiWidths[code - 0x20] ?? 100) / 100;
      openFlag = false;
    } else if (regionalIndicator.test(character)) {
      if (!openFlag) width += 1.3;
      openFlag = !openFlag;
    } else {
      openFlag = false;
      if (isZeroWidth(character, code)) width += 0;
      else if (pictograph.test(character)) width += previous === zeroWidthJoiner ? 0 : 1.3;
      else if (wide.test(character)) width += 1.05;
      else width += otherWidth(character);
    }
    previous = character;
  }
  return width;
}

/** What the estimate needs of a brand, in rem: read from its own `--site-*` values. */
export interface HeaderLook {
  /** The business name in the simple layout (`--site-text-xl`). */
  readonly nameSize: number;
  /** The links and the button (`--site-text-base`). */
  readonly textSize: number;
  /** Between two links, and between the name, the menu and the button (`--site-space-4`). */
  readonly gap: number;
  /** The button's own room beside its words: its inline padding and borders. */
  readonly buttonSpace: number;
  /** The widest the bar gets, side space included (`--site-width-content`). */
  readonly contentWidth: number;
  /** The page's side space (`--site-space-gutter`): `clamp(min, base + vw × screen, max)`. */
  readonly gutter: {
    readonly min: number;
    readonly base: number;
    readonly vw: number;
    readonly max: number;
  };
  /** How much more room to ask for than the words add up to. */
  readonly margin: number;
}

const remValue = (value: string | undefined): number | undefined => {
  const match = /^(\d+(?:\.\d+)?)rem$/u.exec(value ?? "");
  return match ? Number(match[1]) : undefined;
};

const clampValue = (value: string | undefined): HeaderLook["gutter"] | undefined => {
  const number = String.raw`(\d+(?:\.\d+)?)`;
  const match = new RegExp(
    `^clamp\\(${number}rem, ${number}rem \\+ ${number}vw, ${number}rem\\)$`,
    "u",
  ).exec(value ?? "");
  if (!match) return undefined;
  const [min, base, vw, max] = match.slice(1).map(Number) as [number, number, number, number];
  return { min, base, vw, max };
};

/**
 * The sizes and spaces of a brand, as the stylesheet uses them, or `undefined`
 * when a value is not in a form the estimate can read (then the menu folds). A
 * test reads every text size and spacing choice.
 */
export function headerLook(brand: Brand): HeaderLook | undefined {
  const variables = brandVariables(brand);
  const nameSize = remValue(variables["--site-text-xl"]);
  const textSize = remValue(variables["--site-text-base"]);
  const gap = remValue(variables["--site-space-4"]);
  const padding = remValue(variables["--site-space-5"]);
  const contentWidth = remValue(variables["--site-width-content"]);
  const gutter = clampValue(variables["--site-space-gutter"]);
  if (
    nameSize === undefined ||
    textSize === undefined ||
    gap === undefined ||
    padding === undefined ||
    contentWidth === undefined ||
    gutter === undefined
  ) {
    return undefined;
  }
  // A font the list does not have is drawn with the first, a system stack.
  const shipped = (id: unknown) => typeof id === "string" && fontById(id)?.kind === "shipped";
  const type = (brand as { type?: { heading?: unknown; body?: unknown } }).type;
  const margin = shipped(type?.heading) && shipped(type?.body) ? margins.shipped : margins.system;
  return {
    nameSize,
    textSize,
    gap,
    buttonSpace: 2 * padding + buttonBorders,
    contentWidth,
    gutter,
    margin,
  };
}

export interface MenuMeasure {
  layout: "simple" | "centred";
  /** The business name, when it is shown in words. */
  name: string;
  /** The logo's width in rem when it is shown instead of the name. */
  logoWidth?: number;
  links: readonly string[];
  action?: string;
}

/** The bar's content at a screen `width` rem wide: the bar's width less its side space. */
function contentAt(width: number, look: HeaderLook): number {
  const { min, base, vw, max } = look.gutter;
  const gutter = Math.min(max, Math.max(min, base + (vw * width) / 100));
  return Math.min(width - scrollBar, look.contentWidth) - 2 * gutter;
}

/**
 * The room for the row at a stylesheet width and every wider screen, in rem:
 * the narrowest the bar's content is from there on. It grows with the screen
 * until the bar stops widening, then shrinks while the side space still grows.
 */
export function roomAt(step: InlineFrom, look: HeaderLook): number {
  const widest = look.contentWidth - 2 * look.gutter.max;
  return Math.min(contentAt(inlineWidths[step], look), widest);
}

/**
 * The room, in rem, the bar's row needs for the menu: the links, the button and
 * (in the simple layout) the name or logo, with the gaps between them and the
 * margin on top. The centred layout puts the name on its own row. In the bar, the
 * name or logo takes at most half the row (the stylesheet's cap), wrapping onto
 * a second line beyond that; `undefined` when it would need a third.
 */
export function menuRow(measure: MenuMeasure, look: HeaderLook, room: number): number | undefined {
  const links =
    measure.links.reduce((sum, label) => sum + textWidth(label) * look.textSize, 0) +
    Math.max(0, measure.links.length - 1) * look.gap;
  const button =
    measure.action === undefined
      ? 0
      : textWidth(measure.action) * look.textSize + look.buttonSpace + look.gap;
  let home = 0;
  if (measure.layout === "simple") {
    const width = measure.logoWidth ?? textWidth(measure.name) * look.nameSize;
    if (width * look.margin > room) return undefined;
    home = Math.min(width, room / 2) + look.gap;
  }
  return (links + button + home) * look.margin;
}

/**
 * The narrowest width the menu fits in the bar from, or `undefined` when it never
 * does, there is no menu, or the brand cannot be read.
 */
export function menuFitsFrom(measure: MenuMeasure, brand: Brand): InlineFrom | undefined {
  if (measure.links.length === 0) return undefined;
  const look = headerLook(brand);
  if (!look) return undefined;
  return (["md", "lg", "xl"] as const).find((step) => {
    const room = roomAt(step, look);
    const row = menuRow(measure, look, room);
    return row !== undefined && row <= room;
  });
}
