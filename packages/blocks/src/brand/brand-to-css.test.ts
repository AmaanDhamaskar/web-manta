import type { Brand } from "@builder/site-model";
import { makeTestBrand } from "@builder/site-model/fixtures";
import { describe, expect, it } from "vitest";

import { brandToCss, brandVariables, colorVariables, siteVariableNames } from "./brand-to-css";
import { fontStack } from "./fonts";

/** The test brand with fonts from the real list. */
const brand = (): Brand => ({
  ...makeTestBrand(),
  type: { heading: "lora", body: "work-sans", scale: "default" },
});

/** The declarations of `brandToCss`, read back into an object. */
function declarations(css: string): Record<string, string> {
  return Object.fromEntries(
    css.split("\n").map((line) => {
      const match = /^(--site-[a-z0-9-]+): (.*);$/u.exec(line);
      if (!match) throw new Error(`Not a declaration: ${line}`);
      return [match[1] ?? "", match[2] ?? ""] as const;
    }),
  );
}

describe("brandToCss", () => {
  it("writes every --site-* variable once, one declaration a line, in the documented order", () => {
    const css = brandToCss(brand());
    const lines = css.split("\n");
    expect(lines.map((line) => line.slice(0, line.indexOf(":")))).toEqual([...siteVariableNames]);
    expect(siteVariableNames).toEqual([
      "--site-color-background",
      "--site-color-surface",
      "--site-color-text",
      "--site-color-muted-text",
      "--site-color-primary",
      "--site-color-on-primary",
      "--site-color-accent",
      "--site-color-border",
      "--site-font-heading",
      "--site-font-body",
      "--site-text-sm",
      "--site-text-base",
      "--site-text-lg",
      "--site-text-xl",
      "--site-text-2xl",
      "--site-text-3xl",
      "--site-text-4xl",
      "--site-leading-body",
      "--site-leading-heading",
      "--site-space-1",
      "--site-space-2",
      "--site-space-3",
      "--site-space-4",
      "--site-space-5",
      "--site-space-6",
      "--site-space-7",
      "--site-space-8",
      "--site-space-section",
      "--site-space-gutter",
      "--site-width-content",
      "--site-width-text",
      "--site-radius-sm",
      "--site-radius-md",
      "--site-radius-lg",
      "--site-radius-pill",
    ]);
  });

  it("writes each brand colour into its variable, as it is", () => {
    const values = declarations(brandToCss(brand()));
    const colors = brand().color;
    for (const [key, name] of Object.entries(colorVariables)) {
      expect(values[name], name).toBe(colors[key as keyof typeof colors]);
    }
    expect(values["--site-color-muted-text"]).toBe("#5f5040");
    expect(values["--site-color-on-primary"]).toBe("#ffffff");
  });

  it("writes the heading and text fonts as their stacks from the font list", () => {
    const values = declarations(brandToCss(brand()));
    expect(values["--site-font-heading"]).toBe(fontStack("lora"));
    expect(values["--site-font-body"]).toBe(fontStack("work-sans"));
    expect(values["--site-font-heading"]).toMatch(/^"Lora Variable", /u);
  });

  it("writes the text sizes for each size choice, growing from the smallest to the largest", () => {
    const sizes = (scale: Brand["type"]["scale"]) => {
      const values = declarations(brandToCss({ ...brand(), type: { ...brand().type, scale } }));
      return ["sm", "base", "lg", "xl", "2xl"].map((step) => values[`--site-text-${step}`]);
    };
    expect(sizes("compact")).toEqual(["0.8125rem", "0.9375rem", "1.0625rem", "1.25rem", "1.5rem"]);
    expect(sizes("default")).toEqual(["0.875rem", "1rem", "1.125rem", "1.375rem", "1.75rem"]);
    expect(sizes("large")).toEqual(["1rem", "1.125rem", "1.25rem", "1.5rem", "2rem"]);
    const values = declarations(brandToCss(brand()));
    expect(values["--site-text-3xl"]).toBe("clamp(2rem, 1.5rem + 2vw, 2.75rem)");
    expect(values["--site-text-4xl"]).toBe("clamp(2.25rem, 1.6rem + 2.8vw, 3.5rem)");
    expect(values["--site-leading-body"]).toBe("1.6");
    expect(values["--site-leading-heading"]).toBe("1.15");
  });

  it("writes the eight spacing steps, the section space and the gutter for each spacing choice", () => {
    const space = (choice: Brand["space"]) =>
      declarations(brandToCss({ ...brand(), space: choice }));
    const steps = (choice: Brand["space"]) =>
      [1, 2, 3, 4, 5, 6, 7, 8].map((step) => space(choice)[`--site-space-${step}`]);
    expect(steps("normal")).toEqual([
      "0.25rem",
      "0.5rem",
      "0.75rem",
      "1rem",
      "1.5rem",
      "2rem",
      "3rem",
      "4rem",
    ]);
    expect(steps("tight")).toEqual([
      "0.1875rem",
      "0.375rem",
      "0.5625rem",
      "0.75rem",
      "1.125rem",
      "1.5rem",
      "2.25rem",
      "3rem",
    ]);
    expect(steps("airy")).toEqual([
      "0.3125rem",
      "0.625rem",
      "0.9375rem",
      "1.25rem",
      "1.875rem",
      "2.5rem",
      "3.75rem",
      "5rem",
    ]);
    expect(space("tight")["--site-space-section"]).toBe("clamp(2rem, 1.5rem + 2vw, 3rem)");
    expect(space("normal")["--site-space-section"]).toBe("clamp(3rem, 2rem + 4vw, 5rem)");
    expect(space("airy")["--site-space-section"]).toBe("clamp(4rem, 2.5rem + 6vw, 7rem)");
    expect(space("tight")["--site-space-gutter"]).toBe("clamp(1rem, 0.75rem + 1vw, 1.5rem)");
    expect(space("normal")["--site-space-gutter"]).toBe("clamp(1rem, 0.5rem + 2.5vw, 2.5rem)");
    expect(space("airy")["--site-space-gutter"]).toBe("clamp(1.25rem, 0.5rem + 3.5vw, 3.5rem)");
    expect(space("normal")["--site-width-content"]).toBe("72rem");
    expect(space("normal")["--site-width-text"]).toBe("40rem");
  });

  it("writes the corners for each corner choice, square ones square even for round ends", () => {
    const corners = (radius: Brand["radius"]) => {
      const values = declarations(brandToCss({ ...brand(), radius }));
      return ["sm", "md", "lg", "pill"].map((step) => values[`--site-radius-${step}`]);
    };
    expect(corners("none")).toEqual(["0", "0", "0", "0"]);
    expect(corners("small")).toEqual(["2px", "4px", "8px", "999px"]);
    expect(corners("medium")).toEqual(["4px", "8px", "16px", "999px"]);
    expect(corners("large")).toEqual(["8px", "16px", "24px", "999px"]);
  });

  it("gives the same values as brandVariables, which React puts on the site's root", () => {
    expect(declarations(brandToCss(brand()))).toEqual({ ...brandVariables(brand()) });
  });

  describe("a brand that is not what its type says", () => {
    const hostile = [
      "red; } body { display: none } .x {",
      "#fff",
      "#FFFFFF",
      "#1f6f5c; background: url(https://evil.example/x)",
      "#1f6f5c\n--site-color-text: red",
      "</style><script>alert(1)</script>",
      "expression(alert(1))",
    ];

    it("never writes a colour that is not '#' and six lowercase hexadecimal digits", () => {
      for (const value of hostile) {
        const bad = { ...brand(), color: { ...brand().color, text: value, primary: value } };
        const css = brandToCss(bad);
        const values = declarations(css);
        expect(values["--site-color-text"], value).toBe("#1c1917");
        expect(values["--site-color-primary"], value).toBe("#1c1917");
        if (!/^#[0-9a-f]+$/iu.test(value)) expect(css).not.toContain(value);
        expect(css.split("\n")).toHaveLength(siteVariableNames.length);
      }
    });

    it("never writes a font id, a size, a space or a corner as it is: each is looked up, or standard", () => {
      const bad = {
        ...brand(),
        type: { heading: "lora; } * { color: red", body: "x</style>", scale: "huge; }" },
        space: "toString",
        radius: "__proto__",
      } as unknown as Brand;
      const values = declarations(brandToCss(bad));
      expect(values["--site-font-heading"]).toBe(fontStack("system-sans"));
      expect(values["--site-font-body"]).toBe(fontStack("system-sans"));
      expect(values["--site-text-base"]).toBe("1rem");
      expect(values["--site-space-4"]).toBe("1rem");
      expect(values["--site-radius-md"]).toBe("4px");
      expect(Object.values(values).join("")).not.toMatch(/[;{}<>]/u);
    });

    it("never throws: a missing part, a value that is not an object, a getter that throws", () => {
      const throwing = Object.defineProperty<Brand>({ ...brand() }, "color", {
        get() {
          throw new Error("no");
        },
      });
      for (const bad of [null, undefined, 42, "brand", {}, { color: null, type: 7 }, throwing]) {
        const css = brandToCss(bad as unknown as Brand);
        expect(css.split("\n")).toHaveLength(siteVariableNames.length);
        expect(declarations(css)["--site-color-background"]).toBe("#ffffff");
      }
    });
  });
});
