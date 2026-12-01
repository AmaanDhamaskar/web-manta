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
