import { describe, expect, it } from "vitest";

import { bakerySite, testRegistry } from "../fixtures";
import { checkInvariants } from "../invariants";
import { applyOp } from "../ops/apply";
import type { Section, Site } from "./site";
import { toLabelledJsonSchema } from "./labels";
import { parseSite } from "./parse-site";
import { parseWith } from "./problems";
import { hasVisibleText, isMissingDescription, linkSchema } from "./values";

/** The test before M2-T22, written out here so the comparison below does not read the code it checks. */
const before = /[^\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u;

describe("hasVisibleText", () => {
  it.each([
    ["empty text", false, ""],
    ["three spaces", false, "   "],
    ["a no-break space", false, "\u00a0"],
    ["a zero-width space", false, "\u200b"],
    ["tabs and line breaks", false, "\t\n\r"],
    ["direction marks, a word joiner and a soft hyphen", false, "\u200e\u200f\u2060\u00ad"],
    ["control characters", false, "\u0000\u0007\u001f"],
    ["an ideographic space and a Hangul filler", false, "\u3000\u3164"],
    ["a blank Braille cell", false, "\u2800"],
    ["blank Braille cells among spaces", false, " \u2800\u2800 "],
    ["the Arabic number sign", true, "\u0600"],
    ["the Arabic end of ayah", true, "\u06dd"],
    ["a Braille cell with a dot", true, "\u2801"],
    ["a letter among invisible characters", true, "\u200b\u00a0A\u200b"],
    ["Latin", true, "Order a cake"],
    ["Japanese", true, "ケーキを注文"],
    ["Arabic", true, "اطلب كعكة"],
    ["an emoji", true, "🍰"],
    ["a full stop", true, "."],
  ])("%s: seen %s", (_name, visible, text) => {
    expect(hasVisibleText(text)).toBe(visible);
  });

  it.each([
    ["nothing", null],
    ["undefined", undefined],
    ["a number", 5],
    ["a list of text", ["a"]],
    ["an object whose text is a letter", { toString: () => "a" }],
    [
      "a revoked proxy",
      (() => {
        const { proxy, revoke } = Proxy.revocable({}, {});
        revoke();
        return proxy;
      })(),
    ],
  ])("answers false, without throwing, for something that is not text: %s", (_name, value) => {
    expect(hasVisibleText(value)).toBe(false);
  });

  it("differs from the test before it for exactly the three characters decided, for every character", () => {
    const changed: string[] = [];
    for (let code = 0; code <= 0x10ffff; code += 1) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const character = String.fromCodePoint(code);
      if (hasVisibleText(character) !== before.test(character)) changed.push(code.toString(16));
    }
    expect(changed).toEqual(["600", "6dd", "2800"]);
  });

  it("is what tells a picture's description from a missing one, for every character", () => {
    const differ: string[] = [];
    for (let code = 0; code <= 0x10ffff; code += 1) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const character = String.fromCodePoint(code);
      if (isMissingDescription({ alt: character }) === hasVisibleText(character)) {
        differ.push(code.toString(16));
      }
    }
    expect(differ).toEqual([]);
  });

  it("decides the three characters for a picture's description too", () => {
    expect(isMissingDescription({ alt: "\u2800" })).toBe(true);
    expect(isMissingDescription({ alt: "\u0600" })).toBe(false);
    expect(isMissingDescription({ alt: "\u06dd" })).toBe(false);
  });
});

describe("a link's text", () => {
  const looksEmpty =
    "“Link text” looks empty: it has only spaces or other characters that can't be seen. Write something in it.";
  const isEmpty = "“Link text” is empty. Write something in it.";
  const refused: [string, string, string][] = [
    ["spaces", "   ", looksEmpty],
    ["a no-break space", "\u00a0", looksEmpty],
    ["a zero-width space", "\u200b", looksEmpty],
    ["a blank Braille cell", "\u2800", looksEmpty],
    ["empty text", "", isEmpty],
  ];
  const accepted: [string, string][] = [
    ["Latin", "Order a cake"],
    ["Japanese", "ケーキを注文"],
    ["Arabic", "اطلب كعكة"],
    ["an emoji", "🍰"],
    ["a letter among invisible characters", "\u200b\u00a0A\u200b"],
    ["the Arabic end of ayah", "\u06dd"],
  ];
  // The button of "Cake orders", and the first link of the menu at the top of every page.
  const places: [string, string, (string | number)[]][] = [
    ["a section's button", "sec_cakesorder", ["action", "label"]],
    ["a menu link in a list", "sec_header", ["menu", 0, "label"]],
  ];

  describe.each(places)("in %s, through an operation", (_place, sectionId, path) => {
    const setText = (text: string) => ({ type: "setProp", sectionId, path, value: text });

    it.each(refused)(
      "refuses %s, as the owner and as the AI, with one problem",
      (_n, text, message) => {
        for (const actor of ["owner", "ai"] as const) {
          expect(applyOp(bakerySite, setText(text), testRegistry, actor)).toEqual({
            ok: false,
            error: {
              code: "invalid-section",
              message,
              path: ["value"],
              field: path,
              problems: [
                {
                  code: text === "" ? "too-short" : "rule",
                  path: ["value"],
                  message,
                  field: "Link text",
                },
              ],
            },
          });
        }
      },
    );

    it.each(accepted)("accepts %s, as the owner and as the AI", (_name, text) => {
      for (const actor of ["owner", "ai"] as const) {
        const applied = applyOp(bakerySite, setText(text), testRegistry, actor);
        expect(applied.ok).toBe(true);
      }
    });
  });

  it("is accepted exactly when it has a character a person can see, for every character alone", () => {
    const label = linkSchema.shape.label;
    const differ: string[] = [];
    for (let code = 0; code <= 0x10ffff; code += 1) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const character = String.fromCodePoint(code);
      if (label.safeParse(character).success !== hasVisibleText(character)) {
        differ.push(code.toString(16));
      }
    }
    expect(differ).toEqual([]);
  });

  it("is refused in a link on its own, once, and too long text with nothing to see is two things to fix", () => {
    const link = (label: string) => ({ label, to: { kind: "url", href: "https://example.com" } });
    expect(parseWith(linkSchema, link("\u200b"), "section")).toEqual({
      ok: false,
      error: [{ code: "rule", path: ["label"], message: looksEmpty, field: "Link text" }],
    });
    expect(parseWith(linkSchema, link(""), "section")).toEqual({
      ok: false,
      error: [{ code: "too-short", path: ["label"], message: isEmpty, field: "Link text" }],
    });
    expect(parseWith(linkSchema, link("\u200b".repeat(81)), "section")).toMatchObject({
      ok: false,
      error: [
        {
          code: "too-long",
          message: "“Link text” is too long. Shorten it to 80 characters or fewer.",
        },
        { code: "rule", message: looksEmpty },
      ],
    });
  });

  it("in a site stored before it was refused, is still read, and the checks name it", () => {
    const stored: Site = {
      ...bakerySite,
      pages: bakerySite.pages.map((page) =>
        page.id !== "pg_cakes"
          ? page
          : {
              ...page,
              sections: page.sections.map((section: Section) => ({
                ...section,
                props: {
                  ...(section.props as object),
                  action: { label: "\u200b", to: { kind: "phone", number: "0113 496 0000" } },
                },
              })),
            },
      ),
    };
    expect(parseSite(stored)).toMatchObject({ ok: true });
    expect(checkInvariants(stored, testRegistry)).toMatchObject([
      {
        code: "invalid-props",
        message: `The “Test showcase” section on the page “Cake orders” has a problem. ${looksEmpty}`,
        node: { kind: "section", id: "sec_cakesorder" },
        field: ["action", "label"],
      },
    ]);
  });

  it("shows the AI its lengths, label and help; the rule is not in it", () => {
    expect(
      (toLabelledJsonSchema(linkSchema) as { properties: Record<string, unknown> }).properties
        .label,
    ).toEqual({
      type: "string",
      minLength: 1,
      maxLength: 80,
      label: "Link text",
      help: "The words people click, such as “Order a cake”.",
    });
  });
});
