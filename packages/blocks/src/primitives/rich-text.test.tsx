import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { testContext } from "../testing/render";
import { decodeText, parseRichText, richTextLinks } from "./rich-text";
import { SiteRichText } from "./SiteRichText";

const html = (text: string, mode: "builder" | "export" = "export") =>
  renderToStaticMarkup(
    <SiteRichText text={text} context={testContext({ mode })} field={["body"]} />,
  );

describe("formatted text", () => {
  it("reads paragraphs, line breaks, bold and italic", () => {
    expect(
      html("One **bold** and *italic* and __strong__ and _em_.\nNext line.\n\nSecond paragraph."),
    ).toBe(
      '<div class="sb-rich-text"><p>One <strong>bold</strong> and <em>italic</em> and <strong>strong</strong> and <em>em</em>.<br/>Next line.</p><p>Second paragraph.</p></div>',
    );
  });

  it("reads bulleted and numbered lists, an indented line continuing an item", () => {
    expect(html("Bring:\n- flour\n* sugar\n  and salt\n+ eggs\n\n3. preheat\n4) bake")).toBe(
      '<div class="sb-rich-text"><p>Bring:</p><ul><li>flour</li><li>sugar and salt</li><li>eggs</li></ul><ol start="3"><li>preheat</li><li>bake</li></ol></div>',
    );
    expect(parseRichText("1. one\n2. two")).toEqual([
      {
        type: "list",
        ordered: true,
        items: [[{ type: "text", value: "one" }], [{ type: "text", value: "two" }]],
      },
    ]);
  });

  it("links web, email and phone addresses, with bold inside a link", () => {
    expect(
      html(
        "[Call **us**](tel:01134960000), [mail](mailto:a@example.com) or [book](https://example.com/book).",
      ),
    ).toBe(
      '<div class="sb-rich-text"><p><a class="sb-link" href="tel:01134960000">Call <strong>us</strong></a>, <a class="sb-link" href="mailto:a@example.com">mail</a> or <a class="sb-link" href="https://example.com/book">book</a>.</p></div>',
    );
  });

  it("shows the words, not a link, for an address isSafeLinkAddress refuses once decoded", () => {
    const refused = [
      "[x](javascript:alert(1))",
      "[x](&#106;avascript:alert(1))",
      "[x](&#x6A;avascript:alert(1))",
      "[x](java&#x73;cript:alert(1))",
      "[x](javascript\\:alert(1))",
      "[x](JaVaScRiPt:alert(1))",
      "[x](data:text/html;base64,PHNjcmlwdD4=)",
      "[x](/menu)",
      "[x](page:pg_menu)",
      "[x](//evil.example)",
      "[x](https://exa&#x200B;mple.com)",
    ];
    for (const text of refused) {
      const markup = html(text);
      expect(markup, text).not.toContain("<a");
      expect(markup, text).not.toMatch(/href/u);
      expect(markup, text).toContain('<span class="sb-link--inert">x</span>');
    }
  });

  it("decodes escapes and character references in addresses before checking them, as CommonMark does", () => {
    expect(
      richTextLinks("[a](https://example.com/?a=1&amp;b=2) [b](https://example.com/\\_x)"),
    ).toEqual([
      { text: "a", href: "https://example.com/?a=1&b=2" },
      { text: "b", href: "https://example.com/_x" },
    ]);
    expect(richTextLinks("[c](&#106;avascript:alert(1))")).toEqual([{ text: "c" }]);
  });

  it("makes no link of words with nothing to see: the brackets and the address are text", () => {
    for (const label of [" ", "&nbsp;", "\u00a0", "\u200b", "\n", "  \t "]) {
      const text = `[${label}](https://example.com)`;
      const markup = html(text);
      expect(markup, text).not.toContain("<a");
      expect(markup, text).not.toContain("sb-link");
      expect(markup, text).toContain("](https://example.com)</p>");
      expect(richTextLinks(text), text).toEqual([]);
    }
    expect(html("See [ ](https://example.com).")).toBe(
      '<div class="sb-rich-text"><p>See [ ](https://example.com).</p></div>',
    );
    render(<SiteRichText text="[ ](https://example.com)" context={testContext()} field={["b"]} />);
    expect(screen.queryByRole("link")).toBeNull();
    // One letter is a name.
    expect(richTextLinks("[ a ](https://example.com)")).toEqual([
      { text: " a ", href: "https://example.com" },
    ]);
  });

  it("reads brackets in a plain address only in pairs or escaped, as CommonMark does, never cutting it short", () => {
    expect(richTextLinks("[x](https://example.com/a_(b))")).toEqual([
      { text: "x", href: "https://example.com/a_(b)" },
    ]);
    expect(html("[x](https://example.com/a_(b)c) after")).toBe(
      '<div class="sb-rich-text"><p><a class="sb-link" href="https://example.com/a_(b)c">x</a> after</p></div>',
    );
    expect(richTextLinks("[x](https://example.com/((a))) [y](https://example.com/a\\)b)")).toEqual([
      { text: "x", href: "https://example.com/((a))" },
      { text: "y", href: "https://example.com/a)b" },
    ]);
    // A bracket left open, whitespace, or an empty address: no link, all of it text.
    for (const text of [
      "[x](https://example.com/a_(b) after",
      "[x](https://example.com/a\\ b)",
      "[x](https://example.com/a b)",
      "[x](https://example.com/a\tb)",
      "[x](https://example.com/a\nb)",
      "[x](https://example.com/a\u00a0b)",
      "[x]()",
    ]) {
      expect(html(text), text).not.toContain("sb-link");
      expect(richTextLinks(text), text).toEqual([]);
    }
    expect(html("[x](javascript:alert(1))")).toBe(
      '<div class="sb-rich-text"><p><span class="sb-link--inert">x</span></p></div>',
    );
  });

  it("reads an address between < and > that holds no whitespace", () => {
    expect(html("[h](<https://example.com>)")).toBe(
      '<div class="sb-rich-text"><p><a class="sb-link" href="https://example.com">h</a></p></div>',
    );
    expect(richTextLinks("[h](<https://example.com/a)b>)")).toEqual([
      { text: "h", href: "https://example.com/a)b" },
    ]);
    // Whitespace inside is no address (CommonMark allows a space there): a phone
    // number's spaces would otherwise reach the href, which a link field never writes.
    expect(html("[h](<https://example.com/a b>)")).toBe(
      '<div class="sb-rich-text"><p>[h](&lt;https://example.com/a b&gt;)</p></div>',
    );
    // No address there: empty, whitespace or a "<" inside, or no ")" after the ">".
    for (const text of [
      "[h](<>)",
      "[x](<tel:+44 113 496 0000>)",
      "[h](<https://example.com/a\tb>)",
      "[h](<https://example.com/a\u00a0b>)",
      "[h](<https://exa<mple.com>)",
      "[h](<https://example.com/a\\\nb>)",
      "[h](<https://example.com>x)",
      "[h](<https://example.com>",
    ]) {
      expect(html(text), text).not.toContain("sb-link");
      expect(richTextLinks(text), text).toEqual([]);
    }
  });

  it("makes no link of an address holding a character reference to whitespace or a control character, in either form", () => {
    // Read as ordinary text, as for whitespace written in an address: a decoded
    // space would otherwise reach a phone number's href, which a link field never writes.
    expect(html("[x](tel:+44&#32;113&#32;496&#32;0000)")).toBe(
      '<div class="sb-rich-text"><p>[x](tel:+44 113 496 0000)</p></div>',
    );
    expect(html("[x](<tel:+44&#32;113&#32;496&#32;0000>)")).toBe(
      '<div class="sb-rich-text"><p>[x](&lt;tel:+44 113 496 0000&gt;)</p></div>',
    );
    expect(richTextLinks("Call [us](tel:(0113)&#32;496-0000) or [book](https://e.com).")).toEqual([
      { text: "book", href: "https://e.com" },
    ]);
    const addresses = [
      ...["&#32;", "&#x20;", "&#X20;", "&#0000032;", "&#x000020;"].map(
        (space) => `tel:+44${space}113${space}496${space}0000`,
      ),
      "tel:(0113)&#32;496-0000",
      ...["&#9;", "&#10;", "&#160;", "&nbsp;", "&#x85;", "&#x2028;", "&#x3000;", "&#xFEFF;"].map(
        (space) => `tel:+44${space}1134960000`,
      ),
      "tel:+44&#1;1134960000",
      "tel:+44&#127;1134960000",
      "https://example.com/a&#32;b",
      "https://example.com/&#32;",
      "&#32;https://example.com",
      "https://example.com/a&#x85;b",
      "mailto:a&#32;b@example.com",
      "mailto:a&#x2028;b@example.com",
    ];
    for (const address of addresses) {
      for (const text of [`[x](${address})`, `[x](<${address}>)`]) {
        expect(html(text), text).not.toContain("sb-link");
        expect(html(text), text).toContain("[x](");
        expect(richTextLinks(text), text).toEqual([]);
      }
    }
  });

  it("makes no link of an address holding any whitespace or control character written in it, in either form", () => {
    for (const character of ["\u0085", "\u2028", "\u3000", "\ufeff", "\u0001", "\u007f", "\v"]) {
      for (const address of [
        `tel:+44${character}1134960000`,
        `https://example.com/a${character}b`,
      ]) {
        for (const text of [`[x](${address})`, `[x](<${address}>)`]) {
          const label = JSON.stringify(text);
          expect(html(text), label).not.toContain("sb-link");
          expect(html(text), label).toContain("[x](");
          expect(richTextLinks(text), label).toEqual([]);
        }
      }
    }
  });

  it("still links an address whose references decode to no whitespace, in either form", () => {
    const cases: [string, string][] = [
      ["https://example.com/&#106;", "https://example.com/j"],
      ["&#x74;el:+441134960000", "tel:+441134960000"],
      ["tel:+44113496000&#49;", "tel:+441134960001"],
      ["https://example.com/?a=1&amp;b=2", "https://example.com/?a=1&b=2"],
      ["https://example.com/a&amp;#32;b", "https://example.com/a&#32;b"],
      ["https://example.com/a%20b", "https://example.com/a%20b"],
      // An escaped "&" starts no reference.
      ["https://example.com/a\\&#32;b", "https://example.com/a&#32;b"],
    ];
    for (const [address, href] of cases) {
      for (const text of [`[x](${address})`, `[x](<${address}>)`]) {
        expect(richTextLinks(text), text).toEqual([{ text: "x", href }]);
      }
    }
  });

  it("writes markup in the text as text, and decodes escapes and references", () => {
    expect(html('<script>alert(1)</script> <b onclick="x">hi</b>')).toBe(
      '<div class="sb-rich-text"><p>&lt;script&gt;alert(1)&lt;/script&gt; &lt;b onclick=&quot;x&quot;&gt;hi&lt;/b&gt;</p></div>',
    );
    expect(decodeText("\\*not italic\\* &amp; &copy; &#163; &#x20AC; &bogus; &#0; \\a")).toBe(
      "*not italic* & © £ € &bogus; � \\a",
    );
    expect(html("\\*plain\\* and 2 * 3 * 4 and snake_case_word")).toBe(
      '<div class="sb-rich-text"><p>*plain* and 2 * 3 * 4 and snake_case_word</p></div>',
    );
  });

  it("renders nothing for empty text, and marks the field in the builder only", () => {
    expect(html("")).toBe("");
    expect(html("  \n\n ")).toBe("");
    expect(html("Hi", "builder")).toBe(
      '<div class="sb-rich-text" data-field="[&quot;body&quot;]"><p>Hi</p></div>',
    );
  });

  it("reads the longest text quickly, however its markers are arranged", () => {
    const start = performance.now();
    for (const text of [
      "*a".repeat(2500),
      "[".repeat(5000),
      "**".repeat(2500),
      "_a ".repeat(1666),
      "[a](((".repeat(833),
      "[a](<".repeat(1000),
    ]) {
      parseRichText(text);
    }
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("is read by assistive technology as ordinary text, lists and links", () => {
    render(
      <SiteRichText
        text={"See [our menu](https://example.com/menu).\n\n- Bread"}
        context={testContext()}
        field={["body"]}
      />,
    );
    expect(screen.getByRole("link", { name: "our menu" }).getAttribute("href")).toBe(
      "https://example.com/menu",
    );
    expect(screen.getByRole("list")).toHaveTextContent("Bread");
  });
});
