// The check every block's stylesheet passes: every colour, font, text size, line
// height, space and corner comes from a `--site-*` variable, every variable it
// names exists, every spelling measured to make Chromium 158 fetch a file is
// refused, and it styles only its own markup. A small reader of the CSS the
// blocks write (rules, `@media`, `@supports` and `@container`, declarations);
// anything it does not know is a problem.

import { siteVariableNames } from "../brand/brand-to-css";

/** One declaration and where it is. */
export interface CssDeclaration {
  readonly selectors: readonly string[];
  readonly property: string;
  readonly value: string;
}

export interface ParsedCss {
  readonly declarations: readonly CssDeclaration[];
  /** Every selector of every rule. */
  readonly selectors: readonly string[];
  /** What the reader could not read, or refuses (an at-rule other than `@media`, `@supports` or `@container`). */
  readonly problems: readonly string[];
}

/** The at-rules a block's stylesheet may hold: they only wrap rules. */
const groupingAtRules = new Set(["media", "supports", "container"]);

/** Text with its comments taken out (strings kept). */
function stripComments(text: string): string {
  let out = "";
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] as string;
    if (character === '"' || character === "'") {
      const end = endOfString(text, index);
      out += text.slice(index, end);
      index = end - 1;
    } else if (character === "/" && text[index + 1] === "*") {
      const end = text.indexOf("*/", index + 2);
      index = end === -1 ? text.length : end + 1;
      out += " ";
    } else {
      out += character;
    }
  }
  return out;
}

/**
 * The quoted string that starts at `start`, read as a browser reads it, the one
 * string reader every scan here uses: a backslash escapes the next character, and
 * a backslash before a line break (LF, CR, CR LF or form feed) continues the string
 * on the next line. An unescaped line break ends the string where it is, unclosed
 * (`brokenByLine`), and the browser reads what follows as CSS again. `end` is the
 * position just past the string (at the line break, for a broken one).
 */
function readString(text: string, start: number): { end: number; brokenByLine: boolean } {
  const quote = text[start];
  for (let index = start + 1; index < text.length; index += 1) {
    const character = text[index];
    if (character === "\\") {
      index += text[index + 1] === "\r" && text[index + 2] === "\n" ? 2 : 1;
    } else if (character === quote) {
      return { end: index + 1, brokenByLine: false };
    } else if (character === "\n" || character === "\r" || character === "\f") {
      return { end: index, brokenByLine: true };
    }
  }
  return { end: text.length, brokenByLine: false };
}

/** The position just past the string that starts at `start` (see `readString`). */
const endOfString = (text: string, start: number): number => readString(text, start).end;

/**
 * The position of the first `wanted` character at the top level (outside strings
 * and brackets), or -1. A closing bracket with nothing open is passed over, so
 * what follows is still read; `parseCss` reports it, in a declaration's value and
 * in a rule's selectors or an at-rule's prelude (`bracketFault`).
 */
function findTop(text: string, wanted: string, from = 0): number {
  let depth = 0;
  for (let index = from; index < text.length; index += 1) {
    const character = text[index] as string;
    if (character === '"' || character === "'") {
      index = endOfString(text, index) - 1;
    } else if (character === "(" || character === "[") {
      depth += 1;
    } else if (character === ")" || character === "]") {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && wanted.includes(character)) {
      return index;
    }
  }
  return -1;
}

/**
 * What is wrong with the brackets of a piece of CSS (a value, or a rule's
 * prelude), or null: a `)` or `]` with nothing open to close, or a `(` or `[`
 * still open at the end. Brackets in strings do not count; a `(` closed by a `]`
 * is not noticed.
 */
function bracketFault(
  text: string,
):
  | { readonly kind: "closes nothing"; readonly bracket: string }
  | { readonly kind: "left open" }
  | null {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] as string;
    if (character === '"' || character === "'") {
      index = endOfString(text, index) - 1;
    } else if (character === "(" || character === "[") {
      depth += 1;
    } else if (character === ")" || character === "]") {
      depth -= 1;
      if (depth < 0) return { kind: "closes nothing", bracket: character };
    }
  }
  return depth > 0 ? { kind: "left open" } : null;
}

/** `text` split at every top-level `separator`. */
function splitTop(text: string, separator: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (
    let index = findTop(text, separator);
    index !== -1;
    index = findTop(text, separator, start)
  ) {
    parts.push(text.slice(start, index));
    start = index + 1;
  }
  parts.push(text.slice(start));
  return parts;
}

/** The position of the `}` that closes the block opened just before `from`. */
function closingBrace(text: string, from: number): number {
  let depth = 1;
  for (let index = from; index < text.length; index += 1) {
    const character = text[index] as string;
    if (character === '"' || character === "'") index = endOfString(text, index) - 1;
    else if (character === "{") depth += 1;
    else if (character === "}" && --depth === 0) return index;
  }
  return -1;
}

/** Reads a stylesheet into its declarations and selectors. */
export function parseCss(source: string): ParsedCss {
  const declarations: CssDeclaration[] = [];
  const selectors: string[] = [];
  const problems: string[] = [];

  const readBlock = (text: string) => {
    let rest = text;
    while (rest.trim() !== "") {
      const open = findTop(rest, "{;");
      if (open === -1) {
        problems.push(`unreadable CSS near "${rest.trim().slice(0, 40)}"`);
        return;
      }
      const prelude = rest.slice(0, open).trim();
      if (rest[open] === ";") {
        problems.push(`a statement outside any rule: "${prelude}"`);
        rest = rest.slice(open + 1);
        continue;
      }
      const close = closingBrace(rest, open + 1);
      if (close === -1) {
        problems.push(`a rule that is never closed: "${prelude}"`);
        return;
      }
      const body = rest.slice(open + 1, close);
      rest = rest.slice(close + 1);
      // A bracket left open in a prelude never gets here: the reader finds a
      // rule's "{" only outside brackets, so that is "unreadable CSS" above.
      const preludeFault = bracketFault(prelude);
      if (preludeFault?.kind === "closes nothing") {
        problems.push(
          `"${prelude}": a "${preludeFault.bracket}" that closes no bracket, so close each bracket once`,
        );
      }
      if (prelude.startsWith("@")) {
        const name = /^@([a-z-]+)/u.exec(prelude)?.[1] ?? "";
        if (groupingAtRules.has(name)) readBlock(body);
        else problems.push(`"@${name}" does not belong in a block's stylesheet`);
        continue;
      }
      const ruleSelectors = splitTop(prelude, ",").map((selector) =>
        selector.trim().replace(/\s+/gu, " "),
      );
      selectors.push(...ruleSelectors);
      if (findTop(body, "{") !== -1) {
        problems.push(`a nested rule inside "${prelude}": write it as its own rule`);
        continue;
      }
      for (const part of splitTop(body, ";")) {
        if (part.trim() === "") continue;
        const colon = part.indexOf(":");
        if (colon === -1) {
          problems.push(`a declaration without a value in "${prelude}": "${part.trim()}"`);
          continue;
        }
        const property = part.slice(0, colon).trim().toLowerCase();
        const value = part.slice(colon + 1).trim();
        // What a browser does with each of these two faults is as measured in
        // Chromium 158 (docs/decisions.md, M2-T17).
        const fault = bracketFault(value);
        if (fault !== null) {
          problems.push(
            `"${ruleSelectors.join(", ")}" { ${property}: ${value} }: ${
              fault.kind === "closes nothing"
                ? `a "${fault.bracket}" that closes no bracket: a browser drops this declaration and reads on after it, so close each bracket once`
                : "a bracket left open: a browser drops this declaration and the CSS after it, so close the bracket"
            }`,
          );
        }
        declarations.push({ selectors: ruleSelectors, property, value });
      }
    }
  };

  readBlock(stripComments(source));
  return { declarations, selectors, problems };
}

/** The CSS colour keywords, which name a colour without a variable. */
const namedColors = new Set(
  (
    "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown " +
    "burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan " +
    "darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid " +
    "darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet " +
    "deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro " +
    "ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki " +
    "lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow " +
    "lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray " +
    "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine " +
    "mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen " +
    "mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace " +
    "olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred " +
    "papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue " +
    "saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey " +
    "snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow " +
    "yellowgreen accentcolor accentcolortext activetext buttonborder buttonface buttontext canvas " +
    "canvastext field fieldtext graytext highlight highlighttext linktext mark marktext selecteditem " +
    "selecteditemtext visitedtext"
  ).split(" "),
);

/**
 * Functions that name a file or an element to draw: a block's stylesheet may name
 * none. `url()` and `image-set()` (also `-webkit-`) fetched in Chromium 158;
 * `image()`, `src()`, `cross-fade()` with strings and `element()` did not, and are
 * refused all the same.
 */
const loadingFunction =
  /(?:^|[^\w-])(?:url|src|(?:-webkit-)?image-set|image|cross-fade|element)\(/iu;

const colorFunction = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|light-dark)\(/iu;
const hexColor = /#[0-9a-f]{3,8}\b/iu;

/** Properties whose value is a space: margins, paddings, gaps. */
const spaceProperty =
  /^(?:margin|padding|scroll-margin|scroll-padding)(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?$|^(?:gap|row-gap|column-gap|grid-gap|grid-row-gap|grid-column-gap)$/u;
const radiusProperty = /^border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius$/u;
const globalKeywords = new Set(["inherit", "initial", "unset", "revert", "revert-layer"]);

/**
 * The properties whose value must come from one family of `--site-*` variables:
 * the family (`--site-<family>-…`), the other words the value may hold, and what
 * to write instead, for the message.
 */
const brandKinds: readonly {
  readonly matches: (property: string) => boolean;
  readonly family: string;
  readonly keywords: readonly string[];
  readonly advice: string;
}[] = [
  {
    matches: (property) => spaceProperty.test(property),
    family: "space",
    keywords: ["0", "auto"],
    advice: "margins, paddings and gaps are 0, auto or --site-space-* variables",
  },
  {
    matches: (property) => radiusProperty.test(property),
    family: "radius",
    keywords: ["0", "/"],
    advice: "corners are 0 or --site-radius-* variables",
  },
  {
    matches: (property) => property === "font-size",
    family: "text",
    keywords: [],
    advice: "text sizes are --site-text-* variables",
  },
  {
    matches: (property) => property === "line-height",
    family: "leading",
    keywords: [],
    advice: "line heights are var(--site-leading-body) or var(--site-leading-heading)",
  },
];

/** How a value from one family may be built, as the messages say it. */
const fromBrandRule =
  "each alone, or in calc(), min(), max() or clamp() with other such variables and plain numbers (no unit)";

/** Strings and `var(…)` names taken out of a value, so their words are not read as keywords. */
function withoutNames(value: string): string {
  let out = "";
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index] as string;
    if (character === '"' || character === "'") {
      index = endOfString(value, index) - 1;
      out += " ";
    } else {
      out += character;
    }
  }
  return out.replace(/var\(\s*--[\w-]+/gu, "var(");
}

/** Each `--name` a value reads with `var()`. */
const variablesIn = (value: string): string[] =>
  [...value.matchAll(/var\(\s*(--[\w-]+)/gu)].map((match) => match[1] as string);

/**
 * Whether a value is built only from `keywords`, the global keywords and
 * `--site-<family>-*` variables: each word one variable, or a calc(), min(), max()
 * or clamp() that holds at least one such variable and otherwise only plain
 * numbers (no unit), operators, brackets and commas.
 */
function fromBrand(value: string, family: string, keywords: readonly string[]): boolean {
  const variable = String.raw`var\(\s*--site-${family}-[\w-]+\s*\)`;
  for (const token of splitTop(value.trim(), " ").filter((part) => part !== "")) {
    if (keywords.includes(token) || globalKeywords.has(token)) continue;
    if (new RegExp(`^${variable}$`, "u").test(token)) continue;
    const call = /^(?:calc|min|max|clamp)\((.*)\)$/u.exec(token);
    if (call) {
      const inner = call[1] ?? "";
      const rest = inner.replace(new RegExp(variable, "gu"), " ");
      if (rest !== inner && /^[\s\d.+\-*/(),]*$/u.test(rest)) continue;
    }
    return false;
  }
  return true;
}

/** The text around `index`, on one line, for a message. */
const around = (text: string, index: number): string =>
  text
    .slice(Math.max(0, index - 20), index + 20)
    .replace(/\s+/gu, " ")
    .trim();

/**
 * What the string reader finds in a stylesheet, each with the text around it:
 * every backslash outside a quoted string (a browser reads an escaped name as the
 * name itself, `\75 rl(` as `url(`, while this check reads names as they are
 * written), and every quoted string an unescaped line break ends (a browser
 * reads what follows the break as CSS).
 */
function quotingProblems(text: string): { escapes: string[]; brokenStrings: string[] } {
  const escapes: string[] = [];
  const brokenStrings: string[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"' || character === "'") {
      const string = readString(text, index);
      if (string.brokenByLine) brokenStrings.push(around(text, index));
      index = string.end - 1;
    } else if (character === "\\") {
      escapes.push(around(text, index));
    }
  }
  return { escapes, brokenStrings };
}

export interface StyleCheckOptions {
  /**
   * The block whose stylesheet this is: every selector must name one of its own
   * classes (`sb-header`, `sb-header__menu`, `sb-header--centred`). Leave it out for
   * the base and primitive styles, which only must use the `sb-` prefix.
   */
  blockType?: string;
}

/**
 * What is wrong with a stylesheet, as sentences a block author can act on; empty
 * when nothing is. It checks that:
 * - no colour is written as a value: no hexadecimal colour, no colour function
 *   (`rgb()`, `hsl()`, `oklch()`…) and no colour keyword (`red`, `white`, `Canvas`);
 *   `transparent` and `currentColor` are allowed;
 * - `font-family` is `var(--site-font-heading)`, `var(--site-font-body)` or
 *   `inherit`, and the `font` shorthand is not used;
 * - text sizes (`font-size`) are `--site-text-*` variables, line heights
 *   `--site-leading-*`, margins, paddings and gaps `0`, `auto` or `--site-space-*`,
 *   corners `0` or `--site-radius-*`: each alone, or in `calc()`, `min()`, `max()`
 *   or `clamp()` with other variables of the same family and plain numbers (no
 *   unit); a global keyword (`inherit`, `initial`…) passes too. Every other
 *   property (widths, `inset`, `letter-spacing`, border widths…) may hold any
 *   value but a colour;
 * - every variable read is one of the `--site-*` variables `brandToCss` writes, and
 *   no variable is declared;
 * - every spelling that made Chromium 158 fetch a file in this task's
 *   measurements is refused (docs/decisions.md, M2-T17; other browsers and other
 *   spellings were not measured): no `url()` or `image-set()`, and also no
 *   `image()`, `src()`, `cross-fade()` or `element()`, which did not fetch there;
 *   no backslash outside a quoted string (an escaped `\75 rl(` is `url(` to a
 *   browser); no quoted string broken by a line break (the browser reads what
 *   follows as CSS); `@font-face` is refused as an at-rule that does not wrap
 *   rules, `@import` as a statement outside any rule;
 * - no bracket closes nothing in a declaration or a prelude (a rule's selectors,
 *   an at-rule's condition), and none is left open in a declaration;
 * - every class starts with `sb-`, and a block's every selector names its own class.
 */
export function findStyleProblems(source: string, options: StyleCheckOptions = {}): string[] {
  const { declarations, selectors, problems: readProblems } = parseCss(source);
  const problems = [...readProblems];
  const known = new Set<string>(siteVariableNames);

  const quoting = quotingProblems(stripComments(source));
  for (const near of quoting.brokenStrings) {
    problems.push(
      `near "${near}": a quoted string runs onto a new line. A browser ends the string at the line break and reads what follows as CSS, so close the quote on the same line; for a line break inside content, write \\A`,
    );
  }
  for (const near of quoting.escapes) {
    problems.push(
      `near "${near}": a backslash escape outside quotes. A browser reads an escaped name as the name itself (\\75 rl( is url(, which fetches a file), so write every name out plainly; an escape belongs only inside a quoted string, as in content: "\\201C"`,
    );
  }

  for (const selector of selectors) {
    const classes = [
      ...selector.replace(/\[[^\]]*\]/gu, "").matchAll(/\.(-?[_a-zA-Z][\w-]*)/gu),
    ].map((match) => match[1] as string);
    for (const name of classes) {
      if (!name.startsWith("sb-"))
        problems.push(`"${selector}": the class "${name}" must start with "sb-"`);
    }
    if (options.blockType !== undefined) {
      const own = new RegExp(`^sb-${options.blockType}(?:$|__|--)`, "u");
      if (!classes.some((name) => own.test(name))) {
        problems.push(
          `"${selector}" must name one of the block's own classes (sb-${options.blockType}…), so it styles only this block`,
        );
      }
    }
  }

  for (const { selectors: where, property, value } of declarations) {
    const at = `"${where.join(", ")}" { ${property}: ${value} }`;
    if (property.startsWith("--")) {
      problems.push(`${at}: a stylesheet does not declare variables; use the --site-* variables`);
    }
    for (const name of variablesIn(value)) {
      if (!known.has(name)) problems.push(`${at}: "${name}" is not one of the --site-* variables`);
    }
    const bare = withoutNames(value);
    if (hexColor.test(bare) || colorFunction.test(bare)) {
      problems.push(`${at}: write colours as --site-color-* variables`);
    } else {
      const words = bare.toLowerCase().match(/[a-z][a-z-]*/gu) ?? [];
      const named = words.find((word) => namedColors.has(word));
      if (named) problems.push(`${at}: "${named}" is a colour; use a --site-color-* variable`);
    }
    if (loadingFunction.test(bare)) {
      problems.push(
        `${at}: a stylesheet loads nothing (no url() or image-set()): pictures come from content through SiteImage, and nothing is fetched from another host`,
      );
    }
    if (property === "font") {
      problems.push(`${at}: set font-family and font-size on their own, from --site-* variables`);
    }
    if (
      property === "font-family" &&
      !/^var\(--site-font-(?:heading|body)\)$|^inherit$/u.test(value)
    ) {
      problems.push(`${at}: the font must be var(--site-font-heading) or var(--site-font-body)`);
    }
    const kind = brandKinds.find((candidate) => candidate.matches(property));
    if (kind && !fromBrand(value, kind.family, kind.keywords)) {
      problems.push(`${at}: ${kind.advice}, ${fromBrandRule}`);
    }
  }
  return problems;
}
