// Formatted text: the small Markdown subset a `richTextSchema` field holds, read
// into a tree `SiteRichText` renders. React-free, so the checks can read the same
// links the renderer writes.
//
// What it reads:
// - paragraphs, separated by a blank line; a single line break inside one is kept
//   as a line break, since an owner who typed one meant it;
// - lists: lines starting with "- ", "* " or "+ " (bullets) or "1. " / "1) "
//   (numbered, from the first number); an indented line after an item continues it;
// - **bold** (or __bold__), *italic* (or _italic_, not inside a word);
// - links, [words](address) or [words](<address>), whose address must pass
//   `isSafeLinkAddress` once decoded: a web address, `mailto:` or `tel:`. A
//   plain address holds "(" and ")" only escaped or in pairs, as in CommonMark.
//   An address holding whitespace or a control character, written or as a
//   character reference (&#32;), is no address in either form: the brackets and
//   the address are shown as text, and what is inside them is read like the
//   rest of the text (bold, italic, a link written inside). Words with nothing
//   to see make no link.
//   Links to the site's own pages are made with a link field (by id, which the
//   site's checks follow), never inside formatted text;
// - backslash escapes of punctuation (\*) and character references (&amp;, &#106;,
//   &#x6A;), decoded as CommonMark decodes them, in text and in addresses alike.
// Everything else is text, written as it is: there is no HTML in formatted text.

import { isSafeLinkAddress } from "@builder/site-model";

import { hasVisibleCharacter } from "../contract/text-to-fill";

export type Inline =
  | { readonly type: "text"; readonly value: string }
  | { readonly type: "break" }
  | { readonly type: "strong"; readonly children: readonly Inline[] }
  | { readonly type: "em"; readonly children: readonly Inline[] }
  /** `href` is absent when the address is not one a link may have: the words are shown, not linked. */
  | { readonly type: "link"; readonly href?: string; readonly children: readonly Inline[] };

export type RichBlock =
  | { readonly type: "paragraph"; readonly children: readonly Inline[] }
  | {
      readonly type: "list";
      readonly ordered: boolean;
      /** A numbered list's first number, when it is not 1. */
      readonly start?: number;
      readonly items: readonly (readonly Inline[])[];
    };

/** ASCII punctuation: what a backslash may escape. */
const punctuation = /[!-/:-@[-`{-~]/u;

const namedReferences: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "©",
  reg: "®",
  trade: "™",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  pound: "£",
  euro: "€",
};

const reference = /^&(?:#[xX]([0-9a-fA-F]{1,6})|#([0-9]{1,7})|([a-zA-Z][a-zA-Z0-9]{1,31}));/u;

/**
 * The character a reference at the start of `text` stands for, and its length,
 * or `undefined`. A number that is no character (0, a surrogate, past U+10FFFF)
 * becomes U+FFFD, as in CommonMark.
 */
function readReference(text: string): { value: string; length: number } | undefined {
  const match = reference.exec(text);
  if (!match) return undefined;
  const [whole, hex, decimal, name] = match;
  if (name !== undefined) {
    const value = Object.hasOwn(namedReferences, name) ? namedReferences[name] : undefined;
    return value === undefined ? undefined : { value, length: whole.length };
  }
  const code = hex !== undefined ? parseInt(hex, 16) : parseInt(decimal ?? "", 10);
  const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
  return { value: valid ? String.fromCodePoint(code) : "\ufffd", length: whole.length };
}

/** Text with its backslash escapes and character references decoded. */
export function decodeText(text: string): string {
  let out = "";
  for (let index = 0; index < text.length;) {
    const character = text[index] as string;
    const next = text[index + 1];
    if (character === "\\" && next !== undefined && punctuation.test(next)) {
      out += next;
      index += 2;
      continue;
    }
    if (character === "&") {
      const found = readReference(text.slice(index));
      if (found) {
        out += found.value;
        index += found.length;
        continue;
      }
    }
    out += character;
    index += 1;
  }
  return out;
}

/** How deep bold, italic and links may nest before their markers are read as text. */
const maxDepth = 12;

/** The position of the first unescaped `marker` at or after `from`, or -1. */
function findCloser(text: string, marker: string, from: number): number {
  for (let index = from; index < text.length; index += 1) {
    if (text[index] === "\\") {
      index += 1;
      continue;
    }
    if (text.startsWith(marker, index)) return index;
  }
  return -1;
}

/** The position of the `]` that closes the `[` at `open`, counting nested brackets, or -1. */
function findLabelEnd(text: string, open: number): number {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    const character = text[index];
    if (character === "\\") {
      index += 1;
    } else if (character === "[") {
      depth += 1;
    } else if (character === "]") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

/** Whitespace or a control character: what no address may hold. */
const spaceOrControl = /[\s\p{Cc}]/u;

/**
 * Whether the character at `index` is whitespace or a control character, or
 * starts a character reference that decodes to one (`&#32;`, `&#x9;`, `&nbsp;`).
 */
function spaceAt(text: string, index: number): boolean {
  const character = text[index] as string;
  if (spaceOrControl.test(character)) return true;
  return character === "&" && spaceOrControl.test(readReference(text.slice(index))?.value ?? "");
}

/**
 * The address of a link after its `(`: between `<` and `>`, with no unescaped
 * `<` inside; or written plainly, holding a `(` or `)` only escaped or as a
 * balanced pair, as CommonMark reads it. In either form, whitespace or a control
 * character, written or as a character reference, means there is no address
 * (CommonMark allows spaces between `<` and `>`). The raw address and the
 * position after the link's `)`, or `undefined` when there is no address there,
 * or it is empty.
 */
function readDestination(text: string, from: number): { raw: string; next: number } | undefined {
  if (text[from] === "<") {
    for (let index = from + 1; index < text.length; index += 1) {
      const character = text[index] as string;
      if (character === "\\" && punctuation.test(text[index + 1] ?? "")) index += 1;
      else if (spaceAt(text, index) || character === "<") return undefined;
      else if (character === ">") {
        return index > from + 1 && text[index + 1] === ")"
          ? { raw: text.slice(from + 1, index), next: index + 2 }
          : undefined;
      }
    }
    return undefined;
  }
  let depth = 0;
  for (let index = from; index < text.length; index += 1) {
    const character = text[index] as string;
    if (character === "\\" && punctuation.test(text[index + 1] ?? "")) index += 1;
    else if (spaceAt(text, index)) return undefined;
    else if (character === "(") depth += 1;
    else if (character === ")") {
      if (depth === 0) {
        return index > from ? { raw: text.slice(from, index), next: index + 1 } : undefined;
      }
      depth -= 1;
    }
  }
  return undefined;
}

/** The words of inline nodes as a person reads them, a line break as a space. */
function textOf(nodes: readonly Inline[]): string {
  return nodes
    .map((node) =>
      node.type === "text"
        ? node.value
        : node.type === "break"
          ? " "
          : "children" in node
            ? textOf(node.children)
            : "",
    )
    .join("");
}

const wordCharacter = /[\p{L}\p{N}]/u;

/** One paragraph's or item's text, read into inline nodes. */
function parseInline(text: string, depth: number, inLink: boolean): Inline[] {
  const nodes: Inline[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer !== "") nodes.push({ type: "text", value: decodeText(buffer) });
    buffer = "";
  };

  for (let index = 0; index < text.length;) {
    const character = text[index] as string;
    const next = text[index + 1];

    if (character === "\\" && next !== undefined && punctuation.test(next)) {
      buffer += text.slice(index, index + 2);
      index += 2;
      continue;
    }
    if (character === "\n") {
      flush();
      nodes.push({ type: "break" });
      index += 1;
      continue;
    }
    if (depth < maxDepth && !inLink && character === "[") {
      const end = findLabelEnd(text, index);
      const destination =
        end > index + 1 && text[end + 1] === "(" ? readDestination(text, end + 2) : undefined;
      const children = destination ? parseInline(text.slice(index + 1, end), depth + 1, true) : [];
      // Words a person can see, or no link: a link must have a name. Without
      // one, the brackets and the address are text like any other.
      if (destination && hasVisibleCharacter(textOf(children))) {
        flush();
        const href = decodeText(destination.raw);
        nodes.push({ type: "link", ...(isSafeLinkAddress(href) ? { href } : {}), children });
        index = destination.next;
        continue;
      }
    }
    if (depth < maxDepth && (character === "*" || character === "_")) {
      const double = next === character;
      const marker = double ? character + character : character;
      const before = index > 0 ? (text[index - 1] as string) : "";
      const insideWord = character === "_" && wordCharacter.test(before);
      const start = index + marker.length;
      const close = insideWord ? -1 : findSingleCloser(text, marker, start);
      if (close > start && !/\s/u.test(text[start] ?? " ")) {
        flush();
        const children = parseInline(text.slice(start, close), depth + 1, inLink);
        nodes.push({ type: double ? "strong" : "em", children });
        index = close + marker.length;
        continue;
      }
    }
    buffer += character;
    index += 1;
  }
  flush();
  return nodes;
}

/**
 * The closing marker for emphasis: the same marker, not escaped, not preceded by
 * a space, and (for a single marker) not part of a double one; for `_`, not
 * followed by a letter or digit.
 */
function findSingleCloser(text: string, marker: string, from: number): number {
  for (let index = findCloser(text, marker, from); index !== -1;) {
    const doubled = marker.length === 1 && text[index + 1] === marker;
    const afterSpace = /\s/u.test(text[index - 1] ?? " ");
    const intoWord = marker[0] === "_" && wordCharacter.test(text[index + marker.length] ?? "");
    if (!doubled && !afterSpace && !intoWord) return index;
    index = findCloser(text, marker, index + (doubled ? 2 : 1));
  }
  return -1;
}

const bullet = /^[-*+][ \t]+(.*)$/u;
const numbered = /^([0-9]{1,9})[.)][ \t]+(.*)$/u;

/** Formatted text read into paragraphs and lists. Never throws. */
export function parseRichText(source: string): RichBlock[] {
  if (typeof source !== "string") return [];
  const blocks: RichBlock[] = [];
  const chunks = source.replace(/\r\n?/gu, "\n").split(/\n[ \t]*\n/u);
  for (const chunk of chunks) {
    const lines = chunk.split("\n");
    let paragraph: string[] = [];
    let list: { ordered: boolean; start: number; items: string[] } | undefined;
    const endParagraph = () => {
      const text = paragraph.join("\n").trim();
      if (text !== "") blocks.push({ type: "paragraph", children: parseInline(text, 0, false) });
      paragraph = [];
    };
    const endList = () => {
      if (!list) return;
      blocks.push({
        type: "list",
        ordered: list.ordered,
        ...(list.ordered && list.start !== 1 ? { start: list.start } : {}),
        items: list.items.map((item) => parseInline(item.trim(), 0, false)),
      });
      list = undefined;
    };
    for (const line of lines) {
      const trimmed = line.trimStart();
      const bulletItem = bullet.exec(trimmed);
      const numberedItem = bulletItem ? null : numbered.exec(trimmed);
      if (bulletItem || numberedItem) {
        const ordered = numberedItem !== null;
        const text = (bulletItem ? bulletItem[1] : numberedItem?.[2]) ?? "";
        endParagraph();
        if (list && list.ordered !== ordered) endList();
        if (!list) {
          list = { ordered, start: ordered ? Number(numberedItem?.[1]) : 1, items: [] };
        }
        list.items.push(text);
      } else if (list && line !== trimmed && trimmed !== "") {
        // An indented line after an item continues that item.
        const last = list.items.length - 1;
        list.items[last] = `${list.items[last] ?? ""} ${trimmed}`;
      } else {
        endList();
        paragraph.push(line);
      }
    }
    endParagraph();
    endList();
  }
  return blocks;
}

/** Every link written in formatted text, with its address when it may have one. */
export function richTextLinks(source: string): { text: string; href?: string }[] {
  const links: { text: string; href?: string }[] = [];
  const visit = (nodes: readonly Inline[]) => {
    for (const node of nodes) {
      if (node.type === "link") {
        links.push({ text: textOf(node.children), ...(node.href ? { href: node.href } : {}) });
      } else if (node.type === "strong" || node.type === "em") {
        visit(node.children);
      }
    }
  };
  for (const block of parseRichText(source)) {
    if (block.type === "paragraph") visit(block.children);
    else block.items.forEach(visit);
  }
  return links;
}
