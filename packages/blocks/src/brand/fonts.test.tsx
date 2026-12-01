// A .tsx file only because the boundary rules let a React-free .ts test import
// its package's devDependencies, and the font packages are dependencies (product
// code names them; it never imports them). .tsx files in this package may import
// any package but Next.js and Node's built-ins.
//
// The shipped fonts are checked against their packages: the `@font-face` rules
// written here must be the ones each package's own stylesheet declares, every
// file they name must be in the package, and nothing may come from another host.
// The packages' stylesheets and files are reached through the test bundler (`?raw`
// and `?url`), since this package may not use Node's file system.

import dmSansItalic from "@fontsource-variable/dm-sans/wght-italic.css?raw";
import dmSansNormal from "@fontsource-variable/dm-sans/wght.css?raw";
import dmSansPackage from "@fontsource-variable/dm-sans/package.json";
import frauncesItalic from "@fontsource-variable/fraunces/wght-italic.css?raw";
import frauncesNormal from "@fontsource-variable/fraunces/wght.css?raw";
import frauncesPackage from "@fontsource-variable/fraunces/package.json";
import loraIndex from "@fontsource-variable/lora/index.css?raw";
import loraItalic from "@fontsource-variable/lora/wght-italic.css?raw";
import loraNormal from "@fontsource-variable/lora/wght.css?raw";
import loraPackage from "@fontsource-variable/lora/package.json";
import workSansItalic from "@fontsource-variable/work-sans/wght-italic.css?raw";
import workSansNormal from "@fontsource-variable/work-sans/wght.css?raw";
import workSansPackage from "@fontsource-variable/work-sans/package.json";
import { describe, expect, it } from "vitest";

import manifest from "../../package.json";
import {
  allFontFiles,
  fontById,
  fontChoices,
  fontFaceCss,
  fontFiles,
  fontPairings,
  fontStack,
  siteFonts,
  type ShippedFont,
} from "./fonts";

/** Each shipped font's own stylesheets (normal, then italic) and manifest, by id. */
const packages: Record<
  string,
  { css: string; manifest: { name: string; version: string; license: string } }
> = {
  lora: { css: loraNormal + loraItalic, manifest: loraPackage },
  "work-sans": { css: workSansNormal + workSansItalic, manifest: workSansPackage },
  fraunces: { css: frauncesNormal + frauncesItalic, manifest: frauncesPackage },
  "dm-sans": { css: dmSansNormal + dmSansItalic, manifest: dmSansPackage },
};

interface Face {
  family: string;
  style: string;
  weight: string;
  url: string;
  format: string;
  unicodeRange: string;
}

/** The `@font-face` rules of a stylesheet, each reduced to what a browser reads. */
function faces(css: string): Face[] {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/gu)].map((match) => {
    const body = match[1] ?? "";
    const value = (name: string) =>
      new RegExp(`${name}:\\s*([^;]*);`, "u").exec(body)?.[1]?.trim() ?? "";
    const src = /url\((['"]?)([^'")]*)\1\)\s*format\((['"])([^'"]*)\3\)/u.exec(value("src"));
    return {
      family: value("font-family").replace(/^['"]|['"]$/gu, ""),
      style: value("font-style"),
      weight: value("font-weight"),
      url: src?.[2] ?? "",
      format: src?.[4] ?? "",
      unicodeRange: value("unicode-range"),
    };
  });
}

const shipped = siteFonts.filter((font): font is ShippedFont => font.kind === "shipped");

describe("the font list", () => {
  it("offers two system stacks and four shipped fonts, in two pairings", () => {
    expect(siteFonts.map((font) => `${font.kind}:${font.id}`)).toEqual([
      "system:system-sans",
      "system:system-serif",
      "shipped:lora",
      "shipped:work-sans",
      "shipped:fraunces",
      "shipped:dm-sans",
    ]);
    expect(fontPairings.map((pairing) => [pairing.heading, pairing.body])).toEqual([
      ["lora", "work-sans"],
      ["fraunces", "dm-sans"],
    ]);
    for (const pairing of fontPairings) {
      expect(fontById(pairing.heading)?.kind).toBe("shipped");
      expect(fontById(pairing.body)?.kind).toBe("shipped");
    }
  });

  it("gives the registry each font's id and the label the owner sees", () => {
    expect(fontChoices).toEqual(siteFonts.map((font) => ({ id: font.id, label: font.label })));
    expect(fontChoices.map((font) => font.label)).toEqual([
      "Plain everyday font",
      "Classic everyday font",
      "Lora",
      "Work Sans",
      "Fraunces",
      "DM Sans",
    ]);
  });

  it("writes each font's stack with its family first and fallbacks every device has", () => {
    expect(fontStack("lora")).toBe(
      '"Lora Variable", ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
    );
    expect(fontStack("dm-sans")).toMatch(/^"DM Sans Variable", system-ui, .*sans-serif$/u);
    expect(fontStack("system-serif")).toBe(
      'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
    );
    // An id the list does not have (a brand read with problems) gets the first font.
    expect(fontStack("comic-sans")).toBe(fontStack("system-sans"));
  });

  it("depends on exactly the shipped fonts' packages, pinned, each under the SIL Open Font Licence", () => {
    const dependencies: Record<string, string> = manifest.dependencies;
    for (const font of shipped) {
      const own = packages[font.id];
      expect(own?.manifest.name).toBe(font.package);
      expect(dependencies[font.package]).toBe(own?.manifest.version);
      expect(own?.manifest.license).toBe("OFL-1.1");
      expect(font.licence).toEqual({ name: "OFL-1.1", path: "LICENSE" });
    }
    expect(Object.keys(dependencies).filter((name) => name.startsWith("@fontsource"))).toHaveLength(
      shipped.length,
    );
  });
});

describe("the shipped fonts' files", () => {
  it("are, for each font, exactly the faces its package declares: family, style, weights, file and characters", () => {
    for (const font of shipped) {
      const own = faces(packages[font.id]?.css ?? "");
      const ours = faces(fontFaceCss([font.id], (file) => `./${file.path}`));
      expect(own.length, font.id).toBeGreaterThan(0);
      const key = (face: Face) => `${face.style} ${face.url}`;
      expect(ours.map(key).sort(), font.id).toEqual(own.map(key).sort());
      expect(ours.sort((a, b) => key(a).localeCompare(key(b)))).toEqual(
        own.sort((a, b) => key(a).localeCompare(key(b))),
      );
    }
  });

  it("are what the package's main stylesheet loads for the normal style (Lora as the example)", () => {
    expect(loraIndex).toBe(loraNormal);
  });

  it("are all in their package, reached by name with no request to another host", async () => {
    const files = allFontFiles();
    expect(files.length).toBe(14 + 6 + 6 + 4);
    for (const file of files) {
      // Resolving the file through the package fails the test if it is not there.
      const address = (await import(/* @vite-ignore */ `${file.package}/${file.path}?url`)) as {
        default: string;
      };
      expect(address.default, file.name).toContain(file.name);
    }
    expect(new Set(files.map((file) => file.name)).size).toBe(files.length);
  });

  it("are named, in every package's own stylesheet, only by addresses inside the package", () => {
    for (const [id, { css }] of Object.entries(packages)) {
      const addresses = [...css.matchAll(/url\(([^)]*)\)/gu)].map((match) => match[1] ?? "");
      expect(addresses.length, id).toBeGreaterThan(0);
      for (const address of addresses)
        expect(address, id).toMatch(/^'?\.\/files\/[a-z0-9-]+\.woff2'?$/u);
      expect(css, id).not.toMatch(/https?:|\/\/|@import/u);
    }
  });
});

describe("fontFiles and fontFaceCss", () => {
  it("list a font's files once, normal then italic, in the package's order of subsets", () => {
    expect(
      fontFiles(["dm-sans", "dm-sans", "system-sans", "nope"]).map((file) => file.path),
    ).toEqual([
      "files/dm-sans-latin-ext-wght-normal.woff2",
      "files/dm-sans-latin-wght-normal.woff2",
      "files/dm-sans-latin-ext-wght-italic.woff2",
      "files/dm-sans-latin-wght-italic.woff2",
    ]);
    expect(fontFiles(["system-serif"])).toEqual([]);
  });

  it("write each address from the caller's function, so no font is fetched from another host", () => {
    const css = fontFaceCss(["work-sans"], (file) => `/fonts/${file.name}`);
    const addresses = [...css.matchAll(/url\("([^"]*)"\)/gu)].map((match) => match[1]);
    expect(addresses).toEqual(fontFiles(["work-sans"]).map((file) => `/fonts/${file.name}`));
    expect(css).toContain('font-family: "Work Sans Variable";');
    expect(css).toContain("font-display: swap;");
  });

  it("escape an address, so it cannot end the url() or the rule", () => {
    const css = fontFaceCss(["dm-sans"], () => '/x") } body { color: red } @import url("y\\\n');
    const rules = css.split("@font-face").length - 1;
    expect(rules).toBe(4);
    expect(css).not.toMatch(/"\)\s*\}\s*body/u);
    expect(css).toContain('url("/x\\22 ) } body { color: red } @import url(\\22 y\\5c \\a ")');
  });
});
