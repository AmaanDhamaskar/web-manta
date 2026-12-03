import {
  findFieldProblems,
  hasVisibleText,
  isMissingDescription,
  toLabelledJsonSchema,
} from "@builder/site-model";
import { describe, expect, it } from "vitest";
import * as z from "zod";

import { hasVisibleCharacter, textToFill } from "./text-to-fill";

describe("hasVisibleCharacter", () => {
  it.each([
    ["empty text", false, ""],
    ["three spaces", false, "   "],
    ["a no-break space and a zero-width space", false, "\u00a0\u200b"],
    ["tabs and line breaks", false, "\t\n\r"],
    ["direction marks, a word joiner and a soft hyphen", false, "\u200e\u200f\u2060\u00ad"],
    ["a control character", false, "\u0007"],
    ["an ideographic space", false, "\u3000"],
    ["a blank Braille cell", false, "\u2800"],
    ["the Arabic number sign", true, "\u0600"],
    ["the Arabic end of ayah", true, "\u06dd"],
    ["a letter among spaces", true, "  a "],
    ["a Japanese character", true, "カ"],
    ["an emoji", true, "🍰"],
    ["a full stop", true, "."],
  ])("%s: seen %s", (_name, visible, text) => {
    expect(hasVisibleCharacter(text)).toBe(visible);
  });

  it("counts as seen exactly what the site model counts in text and in a picture's description, for every character", () => {
    const differ: string[] = [];
    for (let code = 0; code <= 0x10ffff; code += 1) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const character = String.fromCodePoint(code);
      const seen = hasVisibleCharacter(character);
      if (seen !== hasVisibleText(character) || seen === isMissingDescription({ alt: character })) {
        differ.push(code.toString(16));
      }
    }
    expect(differ).toEqual([]);
  });
});

describe("textToFill", () => {
  const schema = z.strictObject({
    heading: textToFill(90, { label: "Heading", help: "The first words visitors read." }),
  });

  it("refuses text with nothing a person can see, naming the field by its label", () => {
    expect(schema.safeParse({ heading: "   " }).error?.issues).toMatchObject([
      {
        code: "custom",
        path: ["heading"],
        message:
          "“Heading” looks empty: it has only spaces or other characters that can't be seen. Write something in it.",
      },
    ]);
  });

  it("refuses a blank Braille cell and accepts the Arabic end of ayah, as the site model decides them", () => {
    expect(schema.safeParse({ heading: "\u2800" }).error?.issues).toMatchObject([
      { code: "custom", path: ["heading"] },
    ]);
    expect(schema.safeParse({ heading: "\u06dd" }).success).toBe(true);
  });

  it("leaves empty text to the site model's own message, and accepts text with a letter in it", () => {
    expect(schema.safeParse({ heading: "" }).error?.issues).toMatchObject([
      { code: "too_small", path: ["heading"] },
    ]);
    expect(schema.safeParse({ heading: " Fresh bread " }).success).toBe(true);
  });

  it("keeps its label, help and lengths for the AI's catalogue; the rule is not in it", () => {
    expect(toLabelledJsonSchema(schema).properties).toEqual({
      heading: {
        type: "string",
        minLength: 1,
        maxLength: 90,
        label: "Heading",
        help: "The first words visitors read.",
      },
    });
  });

  it("is a field the site model accepts in a block's schema", () => {
    expect(findFieldProblems(schema)).toEqual([]);
  });
});
