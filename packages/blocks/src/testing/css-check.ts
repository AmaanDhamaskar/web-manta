// The check every block's stylesheet passes: every colour, font, space and corner
// comes from a `--site-*` variable, every variable it names exists, and it styles
// only its own markup. A small reader of the CSS the blocks write (rules, `@media`
// and `@supports`, declarations); anything it does not know is a problem.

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
  /** What the reader could not read, or refuses (an at-rule other than `@media` or `@supports`). */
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

/** The position just past the string that starts at `start`. */
function endOfString(text: string, start: number): number {
  const quote = text[start];
  for (let index = start + 1; index < text.length; index += 1) {
    if (text[index] === "\\") index += 1;
    else if (text[index] === quote) return index + 1;
  }
  return text.length;
}

/** The position of the first `wanted` character at the top level (outside strings and brackets), or -1. */
function findTop(text: string, wanted: string, from = 0): number {
  let depth = 0;
  for (let index = from; index < text.length; index += 1) {
    const character = text[index] as string;
    if (character === '"' || character === "'") {
      index = endOfString(text, index) - 1;
    } else if (character === "(" || character === "[") {
      depth += 1;
    } else if (character === ")" || character === "]") {
      depth -= 1;
    } else if (depth === 0 && wanted.includes(character)) {
      return index;
    }
  }
  return -1;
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
        declarations.push({
          selectors: ruleSelectors,
          property: part.slice(0, colon).trim().toLowerCase(),
          value: part.slice(colon + 1).trim(),
        });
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

/** Functions that make the browser fetch a file: a block's stylesheet may name none. */
const loadingFunction =
  /(?:^|[^\w-])(?:url|src|(?:-webkit-)?image-set|image|cross-fade|element)\(/iu;

const colorFunction = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|light-dark)\(/iu;
const hexColor = /#[0-9a-f]{3,8}\b/iu;

/** Properties whose value is a space: only `0`, `auto` and `--site-*` variables. */
const spaceProperty =
  /^(?:margin|padding|scroll-margin|scroll-padding)(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?$|^(?:gap|row-gap|column-gap|grid-gap|grid-row-gap|grid-column-gap)$/u;
const radiusProperty = /^border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius$/u;
const globalKeywords = new Set(["inherit", "initial", "unset", "revert", "revert-layer"]);

/** Strings and `var(…)` names taken out of a value, so their words are not read as keywords. */
const withoutNames = (value: string): string =>
  value.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/gu, " ").replace(/var\(\s*--[\w-]+/gu, "var(");

/** Each `--name` a value reads with `var()`. */
const variablesIn = (value: string): string[] =>
  [...value.matchAll(/var\(\s*(--[\w-]+)/gu)].map((match) => match[1] as string);

/** Whether a space or corner value is built only from 0, `--site-*` variables and plain numbers. */
function onlyVariables(value: string, allowed: (token: string) => boolean): boolean {
  for (const token of splitTop(value.trim(), " ").filter((part) => part !== "")) {
    if (allowed(token) || globalKeywords.has(token)) continue;
    const call = /^(calc|min|max|clamp)\((.*)\)$/u.exec(token);
    if (call) {
      // Inside a calculation: variables, numbers without units and operators only.
      const inner = (call[2] ?? "").replace(/var\(\s*--site-[\w-]+\s*\)/gu, " ");
      if (/^[\s\d.+\-*/(),]*$/u.test(inner)) continue;
    }
    if (/^var\(\s*--site-[\w-]+\s*\)$/u.test(token)) continue;
    return false;
  }
  return true;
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
 * - `font-family` is a `--site-font-*` variable, `font-size` a `--site-text-*`
 *   variable, and the `font` shorthand is not used;
 * - margins, paddings and gaps are `0`, `auto` or `--site-*` variables (in
 *   `calc()` with plain numbers if need be); corners are `0` or `--site-radius-*`;
 * - every variable read is one of the `--site-*` variables `brandToCss` writes, and
 *   no variable is declared;
 * - nothing is loaded: no `url()`, `image-set()` or other function that fetches a file;
 * - every class starts with `sb-`, and a block's every selector names its own class.
 */
export function findStyleProblems(source: string, options: StyleCheckOptions = {}): string[] {
  const { declarations, selectors, problems: readProblems } = parseCss(source);
  const problems = [...readProblems];
  const known = new Set<string>(siteVariableNames);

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
    if (property === "font-size" && !/^var\(--site-text-[\w-]+\)$|^inherit$/u.test(value)) {
      problems.push(`${at}: text sizes are --site-text-* variables`);
    }
    if (
      spaceProperty.test(property) &&
      !onlyVariables(value, (token) => token === "0" || token === "auto")
    ) {
      problems.push(`${at}: spaces are 0, auto or --site-space-* variables`);
    }
    if (
      radiusProperty.test(property) &&
      !onlyVariables(
        value,
        (token) => token === "0" || token === "/" || /^var\(--site-radius-[\w-]+\)$/u.test(token),
      )
    ) {
      problems.push(`${at}: corners are 0 or --site-radius-* variables`);
    }
    if (radiusProperty.test(property) && /var\(\s*--site-(?!radius-)/u.test(value)) {
      problems.push(`${at}: corners are --site-radius-* variables`);
    }
  }
  return problems;
}
