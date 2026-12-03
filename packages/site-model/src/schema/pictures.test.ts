// A picture that is only decoration, and how the checks tell a missing
// description from a decorative picture.

import { describe, expect, it } from "vitest";
import * as z from "zod";

import { bakerySite, testRegistry } from "../fixtures";
import { validateSection } from "../registry";
import { describeFields, findFieldProblems } from "./fields";
import { field, readFieldMeta } from "./labels";
import { parseWith } from "./problems";
import { imageSchema, isMissingDescription, type Image } from "./values";

const section = (picture: unknown) => ({
  id: "sec_p",
  block: "test-showcase",
  layout: "split",
  props: {
    heading: "Hello",
    body: "",
    picture,
    style: { spacing: "normal", highlight: false },
    side: "left",
  },
});

describe("a decorative picture", () => {
  it("validates with an empty description, and is stored exactly as written", () => {
    for (const picture of [
      { alt: "", decorative: true },
      { alt: "", decorative: true, assetId: "ast_shopfront", wanted: "A wheat pattern" },
    ]) {
      expect(parseWith(imageSchema, picture, "picture")).toEqual({ ok: true, value: picture });
      const given = section(picture);
      expect(validateSection(given, testRegistry, { placement: "page" })).toEqual({
        ok: true,
        value: given,
      });
    }
  });

  it("is refused with a description, in plain words, at the description", () => {
    expect(parseWith(imageSchema, { alt: "A cake", decorative: true }, "picture")).toEqual({
      ok: false,
      error: [
        {
          code: "rule",
          path: ["alt"],
          field: "Picture description",
          message:
            "A picture that is only decoration isn't read aloud, so it has no description. Remove the description, or say the picture isn't only decoration.",
        },
      ],
    });
    expect(validateSection(section({ alt: " ", decorative: true }), testRegistry)).toMatchObject({
      ok: false,
      error: { code: "invalid-props", path: ["picture", "alt"] },
    });
  });

  it("is said one way only: decorative is true, or left out", () => {
    expect(parseWith(imageSchema, { alt: "", decorative: false }, "picture")).toMatchObject({
      ok: false,
      error: [{ path: ["decorative"], field: "Only decoration" }],
    });
  });
});

describe("isMissingDescription", () => {
  it.each<[string, Image, boolean]>([
    ["an empty description", { alt: "" }, true],
    ["a description of spaces and line breaks", { alt: "  \n\t" }, true],
    [
      "an empty description on a chosen picture",
      { alt: "", assetId: "ast_a" as NonNullable<Image["assetId"]> },
      true,
    ],
    ["a description", { alt: "A tray of loaves" }, false],
    ["a decorative picture", { alt: "", decorative: true }, false],
    ["a description of zero-width spaces", { alt: "\u200b\u200b" }, true],
    ["a description of a direction mark", { alt: "\u200f" }, true],
    [
      "a description of invisible characters and spaces",
      { alt: " \u200b \u2060\ufeff\u3164 " },
      true,
    ],
    ["a description of control characters", { alt: "\u0000\u001f" }, true],
    ["one real letter among invisible characters", { alt: "\u200b a \u200f" }, false],
  ])("says %s is %s", (_name, picture, missing) => {
    expect(isMissingDescription(picture)).toBe(missing);
  });

  it.each([
    ["nothing", null],
    ["a number", 5],
    ["text", "A cake"],
    ["an object with no description", {}],
    ["a description that is not text", { alt: 5 }],
    [
      "a getter that throws",
      Object.defineProperty({}, "alt", {
        get: () => {
          throw new Error("A getter went wrong.");
        },
      }),
    ],
    [
      "a revoked proxy",
      (() => {
        const { proxy, revoke } = Proxy.revocable({}, {});
        revoke();
        return proxy;
      })(),
    ],
  ])("answers false, without throwing, for something that is not a picture: %s", (_name, value) => {
    expect(isMissingDescription(value as Image)).toBe(false);
  });

  it("finds the forgotten descriptions in the bakery site and not its decorative picture", () => {
    const pictures = bakerySite.pages.flatMap((page) =>
      page.sections.map((entry) => ({
        id: entry.id,
        picture: (entry.props as { picture: Image }).picture,
      })),
    );
    expect(
      pictures.filter((entry) => isMissingDescription(entry.picture)).map((entry) => entry.id),
    ).toEqual(["sec_homexmas", "sec_cakesorder"]);
    expect(
      pictures.filter((entry) => entry.picture.decorative === true).map((entry) => entry.id),
    ).toEqual(["sec_contactvisit"]);
  });
});

describe("recognising the picture", () => {
  const kindIn = (schema: z.ZodType) =>
    describeFields(z.strictObject({ x: field(schema, { label: "X", help: "X." }) }))[0]?.kind;

  it("does not take a copy without the picture's rule about decoration for a picture", () => {
    // It keeps the picture's mark through its parent, as Zod's clone API allows.
    const withoutRule = imageSchema.clone(
      { ...imageSchema._zod.def, checks: [] },
      { parent: true },
    );
    expect(readFieldMeta(withoutRule).kind).toBe("image");
    expect(withoutRule.safeParse({ alt: "A cake", decorative: true }).success).toBe(true);
    expect(kindIn(withoutRule)).toBe("group");
    expect(
      findFieldProblems(z.strictObject({ x: field(withoutRule, { label: "X", help: "X." }) })),
    ).not.toEqual([]);
  });

  it("still takes the picture and its accepted copies for a picture", () => {
    expect(kindIn(imageSchema)).toBe("image");
    expect(kindIn(imageSchema.refine((picture) => picture.alt !== "x", "Not x."))).toBe("image");
    expect(kindIn(field(imageSchema, { label: "P", help: "P." }))).toBe("image");
  });
});
