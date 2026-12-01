// The fonts a site may use: the ones every device has (system stacks), and
// open-licence fonts shipped with the product as `@fontsource-variable` packages,
// whose files are served from the site's own address, never from another
// company's servers.
//
// The package names the files; the caller serves or copies them, as with
// pictures. `fontFiles` lists the files a set of fonts needs (the package and the
// path inside it, and the file name to publish it under); `fontFaceCss` writes
// the `@font-face` rules for them, with each file's address given by the caller.
// The rules are written here from the data below, which a test checks against
// each package's own stylesheet, so no code has to read a `.css` file at run time.

import type { FontChoice } from "@builder/site-model";

/** A subset of a shipped font: the characters one file covers. */
export type FontSubset =
  "latin" | "latin-ext" | "vietnamese" | "cyrillic" | "cyrillic-ext" | "math" | "symbols";

/**
 * The characters of each subset, as Fontsource (from Google Fonts) splits every
 * font, in the order its stylesheets list them. A browser downloads a file only
 * when the page uses a character in its range.
 */
export const subsetRanges: Readonly<Record<FontSubset, string>> = {
  "cyrillic-ext": "U+0460-052F,U+1C80-1C8A,U+20B4,U+2DE0-2DFF,U+A640-A69F,U+FE2E-FE2F",
  cyrillic: "U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116",
  math: "U+0302-0303,U+0305,U+0307-0308,U+0310,U+0312,U+0315,U+031A,U+0326-0327,U+032C,U+032F-0330,U+0332-0333,U+0338,U+033A,U+0346,U+034D,U+0391-03A1,U+03A3-03A9,U+03B1-03C9,U+03D1,U+03D5-03D6,U+03F0-03F1,U+03F4-03F5,U+2016-2017,U+2034-2038,U+203C,U+2040,U+2043,U+2047,U+2050,U+2057,U+205F,U+2070-2071,U+2074-208E,U+2090-209C,U+20D0-20DC,U+20E1,U+20E5-20EF,U+2100-2112,U+2114-2115,U+2117-2121,U+2123-214F,U+2190,U+2192,U+2194-21AE,U+21B0-21E5,U+21F1-21F2,U+21F4-2211,U+2213-2214,U+2216-22FF,U+2308-230B,U+2310,U+2319,U+231C-2321,U+2336-237A,U+237C,U+2395,U+239B-23B7,U+23D0,U+23DC-23E1,U+2474-2475,U+25AF,U+25B3,U+25B7,U+25BD,U+25C1,U+25CA,U+25CC,U+25FB,U+266D-266F,U+27C0-27FF,U+2900-2AFF,U+2B0E-2B11,U+2B30-2B4C,U+2BFE,U+3030,U+FF5B,U+FF5D,U+1D400-1D7FF,U+1EE00-1EEFF",
  symbols:
    "U+0001-000C,U+000E-001F,U+007F-009F,U+20DD-20E0,U+20E2-20E4,U+2150-218F,U+2190,U+2192,U+2194-2199,U+21AF,U+21E6-21F0,U+21F3,U+2218-2219,U+2299,U+22C4-22C6,U+2300-243F,U+2440-244A,U+2460-24FF,U+25A0-27BF,U+2800-28FF,U+2921-2922,U+2981,U+29BF,U+29EB,U+2B00-2BFF,U+4DC0-4DFF,U+FFF9-FFFB,U+10140-1018E,U+10190-1019C,U+101A0,U+101D0-101FD,U+102E0-102FB,U+10E60-10E7E,U+1D2C0-1D2D3,U+1D2E0-1D37F,U+1F000-1F0FF,U+1F100-1F1AD,U+1F1E6-1F1FF,U+1F30D-1F30F,U+1F315,U+1F31C,U+1F31E,U+1F320-1F32C,U+1F336,U+1F378,U+1F37D,U+1F382,U+1F393-1F39F,U+1F3A7-1F3A8,U+1F3AC-1F3AF,U+1F3C2,U+1F3C4-1F3C6,U+1F3CA-1F3CE,U+1F3D4-1F3E0,U+1F3ED,U+1F3F1-1F3F3,U+1F3F5-1F3F7,U+1F408,U+1F415,U+1F41F,U+1F426,U+1F43F,U+1F441-1F442,U+1F444,U+1F446-1F449,U+1F44C-1F44E,U+1F453,U+1F46A,U+1F47D,U+1F4A3,U+1F4B0,U+1F4B3,U+1F4B9,U+1F4BB,U+1F4BF,U+1F4C8-1F4CB,U+1F4D6,U+1F4DA,U+1F4DF,U+1F4E3-1F4E6,U+1F4EA-1F4ED,U+1F4F7,U+1F4F9-1F4FB,U+1F4FD-1F4FE,U+1F503,U+1F507-1F50B,U+1F50D,U+1F512-1F513,U+1F53E-1F54A,U+1F54F-1F5FA,U+1F610,U+1F650-1F67F,U+1F687,U+1F68D,U+1F691,U+1F694,U+1F698,U+1F6AD,U+1F6B2,U+1F6B9-1F6BA,U+1F6BC,U+1F6C6-1F6CF,U+1F6D3-1F6D7,U+1F6E0-1F6EA,U+1F6F0-1F6F3,U+1F6F7-1F6FC,U+1F700-1F7FF,U+1F800-1F80B,U+1F810-1F847,U+1F850-1F859,U+1F860-1F887,U+1F890-1F8AD,U+1F8B0-1F8BB,U+1F8C0-1F8C1,U+1F900-1F90B,U+1F93B,U+1F946,U+1F984,U+1F996,U+1F9E9,U+1FA00-1FA6F,U+1FA70-1FA7C,U+1FA80-1FA89,U+1FA8F-1FAC6,U+1FACE-1FADC,U+1FADF-1FAE9,U+1FAF0-1FAF8,U+1FB00-1FBFF",
  vietnamese:
    "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB",
  "latin-ext":
    "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
  latin:
    "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
};

/** The order Fontsource lists subsets in, which `fontFaceCss` keeps (the last match wins). */
const subsetOrder: readonly FontSubset[] = [
  "cyrillic-ext",
  "cyrillic",
  "math",
  "symbols",
  "vietnamese",
  "latin-ext",
  "latin",
];

export type FontStyle = "normal" | "italic";

/** A font shipped with the product, from a Fontsource variable-font package. */
export interface ShippedFont {
  readonly kind: "shipped";
  readonly id: string;
  /** What the owner sees. */
  readonly label: string;
  /** The family its `@font-face` rules declare, as the package's own stylesheet names it. */
  readonly family: string;
  /** The CSS `font-family` value: the family, then fallbacks every device has. */
  readonly stack: string;
  /** The npm package that holds the files and the licence. */
  readonly package: string;
  /** The weights the variable font covers, as `font-weight` writes them. */
  readonly weight: string;
  readonly subsets: readonly FontSubset[];
  /** The licence that must travel with the files (SIL Open Font Licence 1.1). */
  readonly licence: { readonly name: "OFL-1.1"; readonly path: "LICENSE" };
}

/** A font every device has: nothing to serve. */
export interface SystemFont {
  readonly kind: "system";
  readonly id: string;
  readonly label: string;
  readonly stack: string;
}

export type SiteFont = ShippedFont | SystemFont;

const sansFallback = `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
const serifFallback = `ui-serif, Georgia, Cambria, "Times New Roman", Times, serif`;

const shipped = (
  id: string,
  label: string,
  family: string,
  fallback: string,
  weight: string,
  subsets: readonly FontSubset[],
): ShippedFont =>
  Object.freeze({
    kind: "shipped",
    id,
    label,
    family,
    stack: `"${family}", ${fallback}`,
    package: `@fontsource-variable/${id}`,
    weight,
    subsets: Object.freeze([...subsets]),
    licence: Object.freeze({ name: "OFL-1.1", path: "LICENSE" }),
  });

/**
 * Every font a brand may name, in the order the owner sees them. The first is the
 * fallback for a font id the list does not have (a brand read with problems).
 */
export const siteFonts: readonly SiteFont[] = Object.freeze([
  Object.freeze({
    kind: "system",
    id: "system-sans",
    label: "Plain everyday font",
    stack: sansFallback,
  }),
  Object.freeze({
    kind: "system",
    id: "system-serif",
    label: "Classic everyday font",
    stack: serifFallback,
  }),
  shipped("lora", "Lora", "Lora Variable", serifFallback, "400 700", [
    "cyrillic-ext",
    "cyrillic",
    "math",
    "symbols",
    "vietnamese",
    "latin-ext",
    "latin",
  ]),
  shipped("work-sans", "Work Sans", "Work Sans Variable", sansFallback, "100 900", [
    "vietnamese",
    "latin-ext",
    "latin",
  ]),
  shipped("fraunces", "Fraunces", "Fraunces Variable", serifFallback, "100 900", [
    "vietnamese",
    "latin-ext",
    "latin",
  ]),
  shipped("dm-sans", "DM Sans", "DM Sans Variable", sansFallback, "100 1000", [
    "latin-ext",
    "latin",
  ]),
] satisfies SiteFont[]);

/** Two fonts that go together: one for headings, one for everything else. */
export interface FontPairing {
  readonly id: string;
  readonly label: string;
  readonly heading: string;
  readonly body: string;
}

/** The pairings the presets choose from (M2-T06 adds six). */
export const fontPairings: readonly FontPairing[] = Object.freeze([
  Object.freeze({
    id: "lora-work-sans",
    label: "Warm and clear",
    heading: "lora",
    body: "work-sans",
  }),
  Object.freeze({
    id: "fraunces-dm-sans",
    label: "Friendly and modern",
    heading: "fraunces",
    body: "dm-sans",
  }),
]);

/** The fonts a brand may name, as the registry offers them (`BlockRegistry.fonts()`). */
export const fontChoices: readonly FontChoice[] = Object.freeze(
  siteFonts.map((font) => Object.freeze({ id: font.id, label: font.label })),
);

const byId = new Map<string, SiteFont>(siteFonts.map((font) => [font.id, font]));

/** The font with this id, or `undefined`. */
export const fontById = (id: string): SiteFont | undefined =>
  typeof id === "string" ? byId.get(id) : undefined;

/** The first font of the list, used for an id the list does not have. */
const fallbackFont = siteFonts[0] as SiteFont;

/** The CSS `font-family` value for a font id; an id the list does not have gets the first font's. */
export const fontStack = (id: string): string => (fontById(id) ?? fallbackFont).stack;

/** One file of a shipped font, to serve (the preview) or copy (the exports). */
export interface FontFile {
  readonly fontId: string;
  readonly family: string;
  /** The npm package that holds it. */
  readonly package: string;
  /** Where it is inside the package: "files/lora-latin-wght-normal.woff2". */
  readonly path: string;
  /** The name to publish it under, unique across every font: "lora-latin-wght-normal.woff2". */
  readonly name: string;
  readonly style: FontStyle;
  readonly subset: FontSubset;
  readonly weight: string;
  readonly unicodeRange: string;
}

const styles: readonly FontStyle[] = ["normal", "italic"];

/**
 * The files the shipped fonts among `ids` need, normal and italic, every subset;
 * system fonts and ids the list does not have need none. Each font is listed once,
 * in the order of `ids`.
 */
export function fontFiles(ids: Iterable<string>): FontFile[] {
  const files: FontFile[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const font = fontById(id);
    if (!font || font.kind !== "shipped" || seen.has(font.id)) continue;
    seen.add(font.id);
    for (const style of styles) {
      for (const subset of subsetOrder) {
        if (!font.subsets.includes(subset)) continue;
        const name = `${font.id}-${subset}-wght-${style}.woff2`;
        files.push(
          Object.freeze({
            fontId: font.id,
            family: font.family,
            package: font.package,
            path: `files/${name}`,
            name,
            style,
            subset,
            weight: font.weight,
            unicodeRange: subsetRanges[subset],
          }),
        );
      }
    }
  }
  return files;
}

/** Every file of every shipped font: what the preview serves, whatever the brand. */
export const allFontFiles = (): FontFile[] => fontFiles(siteFonts.map((font) => font.id));

/**
 * A CSS string literal: double quotes, with every character that could end it or
 * the rule escaped, so an address from the caller cannot break out of `url()`.
 */
function cssString(text: string): string {
  let out = '"';
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (character === '"' || character === "\\" || code < 0x20 || code === 0x7f) {
      out += `\\${code.toString(16)} `;
    } else {
      out += character;
    }
  }
  return `${out}"`;
}

/**
 * The `@font-face` rules for the shipped fonts among `ids`, one for each file,
 * with each file's address from `fileAddress` (the preview's route, or the
 * export's `fonts/` folder). System fonts and unknown ids add nothing.
 */
export function fontFaceCss(
  ids: Iterable<string>,
  fileAddress: (file: FontFile) => string,
): string {
  return fontFiles(ids)
    .map(
      (file) =>
        `@font-face {\n` +
        `  font-family: ${cssString(file.family)};\n` +
        `  font-style: ${file.style};\n` +
        `  font-display: swap;\n` +
        `  font-weight: ${file.weight};\n` +
        `  src: url(${cssString(fileAddress(file))}) format("woff2-variations");\n` +
        `  unicode-range: ${file.unicodeRange};\n` +
        `}\n`,
    )
    .join("");
}
