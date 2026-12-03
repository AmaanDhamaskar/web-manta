// Token discipline: raw colours and pixel radii live only in tokens.css.
//
// Reads every source and style file of the builder's interface parts
// (src/ui) and the gallery (src/app/dev/ui) and fails on a hex colour, a
// colour function (rgb, hsl, oklch and the like) or a pixel radius, including
// Tailwind arbitrary values such as `rounded-[6px]` or `bg-[#fff]`. The copied
// Stageshow kit (src/stageshow) is outside its scope, as are test files.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const appRoot = path.resolve(import.meta.dirname, "..", "..");
const scannedDirectories = ["src/ui", "src/app/dev/ui"];
const tokenFile = "src/ui/tokens.css";

interface Finding {
  line: number;
  kind: string;
  text: string;
}

const rules: ReadonlyArray<{ kind: string; pattern: RegExp }> = [
  {
    kind: "a hex colour",
    pattern: /(?<![\w&])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/giu,
  },
  {
    kind: "a colour function",
    pattern: /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/giu,
  },
  {
    kind: "a raw radius in a Tailwind class",
    pattern: /(?<![\w-])rounded(?:-[a-z]+)*-\[(?!var\()[^\]]*\]/giu,
  },
  {
    // Tailwind's static radii are still there after the scale is cleared: use rounded-pill or no class.
    kind: "a radius that is not a token",
    pattern: /(?<![\w-])rounded(?:-[a-z]{1,2})?-(?:full|none)(?![\w-])/gu,
  },
  {
    kind: "a pixel radius in CSS",
    pattern: /border(?:-[a-z]+)*-radius\s*:[^;}]*\d(?:\.\d+)?px/giu,
  },
  {
    kind: "a pixel radius in an inline style",
    pattern: /border[A-Za-z]*Radius\s*:\s*(?:["'`]?\s*\d)/gu,
  },
];

/** Every token-discipline violation in one file's text. */
function findViolations(source: string): Finding[] {
  const findings: Finding[] = [];
  source.split("\n").forEach((text, index) => {
    for (const rule of rules) {
      for (const match of text.matchAll(rule.pattern)) {
        findings.push({ line: index + 1, kind: rule.kind, text: match[0] });
      }
    }
  });
  return findings;
}

function sourceFiles(directory: string): string[] {
  return readdirSync(path.join(appRoot, directory), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(?:tsx?|css)$/u.test(entry.name))
    .map((entry) => path.relative(appRoot, path.join(entry.parentPath, entry.name)))
    .filter((file) => file !== tokenFile && !/\.test\.tsx?$/u.test(file))
    .sort();
}

describe("token discipline", () => {
  const files = scannedDirectories.flatMap(sourceFiles);

  it("scans the interface parts and the gallery", () => {
    expect(files).toContain("src/ui/Button.tsx");
    expect(files).toContain("src/ui/theme.css");
    expect(files).toContain("src/app/dev/ui/ui-gallery.tsx");
    expect(files).not.toContain(tokenFile);
    expect(files.some((file) => file.startsWith("src/stageshow"))).toBe(false);
  });

  it.each(files)("%s has no raw colour and no pixel radius", (file) => {
    const findings = findViolations(readFileSync(path.join(appRoot, file), "utf8"));
    expect(findings, `Move raw values into ${tokenFile} and use a token`).toEqual([]);
  });

  it("holds the raw values in the token file", () => {
    const tokens = readFileSync(path.join(appRoot, tokenFile), "utf8");
    expect(findViolations(tokens).length).toBeGreaterThan(0);
  });

  it.each([
    ["a hex colour in a Tailwind class", 'className="bg-[#fff]"', "a hex colour"],
    ["a long hex colour", "color: #2a5bd7;", "a hex colour"],
    ["a hex colour with alpha", "background: #0000000f;", "a hex colour"],
    ["rgb", "color: rgb(0 0 0 / 5%);", "a colour function"],
    ["rgba", "box-shadow: 0 1px rgba(0,0,0,.1);", "a colour function"],
    ["hsl", 'style={{ color: "hsl(210 50% 40%)" }}', "a colour function"],
    ["oklch", "fill: oklch(60% 0.1 250);", "a colour function"],
    ["a Tailwind pixel radius", 'className="rounded-[6px]"', "a raw radius in a Tailwind class"],
    ["a Tailwind side radius", 'className="rounded-tl-[4px]"', "a raw radius in a Tailwind class"],
    ["a CSS pixel radius", "  border-radius: 6px;", "a pixel radius in CSS"],
    ["a CSS corner radius", "border-top-left-radius: 0 8px;", "a pixel radius in CSS"],
    ["an inline radius", "style={{ borderRadius: 6 }}", "a pixel radius in an inline style"],
    ["Tailwind's full radius", 'className="rounded-full p-1"', "a radius that is not a token"],
    [
      "Tailwind's no radius",
      'className="data-open:rounded-t-none"',
      "a radius that is not a token",
    ],
  ])("catches a planted violation: %s", (_name, planted, kind) => {
    expect(findViolations(planted).map((finding) => finding.kind)).toContain(kind);
  });

  it.each([
    ["a token utility", 'className="rounded-md bg-surface text-fg-strong"'],
    ["a token in CSS", "border-radius: var(--ui-radius-md);"],
    ["a radius from a variable", 'className="rounded-[var(--ui-radius-lg)]"'],
    ["an HTML entity", "&#39;"],
    ["a link to a section", 'href="#buttons-title"'],
    ["color-mix of tokens", "color-mix(in srgb, var(--ui-accent), var(--ui-surface))"],
  ])("lets a token-based value through: %s", (_name, allowed) => {
    expect(findViolations(allowed)).toEqual([]);
  });
});
