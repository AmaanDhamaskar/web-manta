// Contrast of the interface tokens, measured from the values in tokens.css.
//
// Each pair is a colour and the real background it is used on. Text needs
// 4.5:1 (WCAG 1.4.3); an edge, a mark, a state indicator or a focus
// indicator needs 3:1 (WCAG 1.4.11, 2.4.11). Translucent tokens are laid over
// the background they sit on. The last tests check that the components use
// the tokens these pairs measure, so a change to either side fails here.

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { highlightedItem } from "./classes";
import { chosenMark } from "./Segmented";

const uiDirectory = import.meta.dirname;
const tokenSource = readFileSync(path.join(uiDirectory, "tokens.css"), "utf8");

type Rgba = readonly [number, number, number, number];

/** The token's value as written in tokens.css, following var() references. */
function tokenValue(name: string): string {
  const match = new RegExp(`--ui-${name}:\\s*([^;]+);`, "u").exec(tokenSource);
  if (!match?.[1]) throw new Error(`No token --ui-${name} in tokens.css`);
  const value = match[1].trim();
  const reference = /^var\(--ui-([a-z-]+)\)$/u.exec(value);
  return reference?.[1] ? tokenValue(reference[1]) : value;
}

function parseColour(value: string): Rgba {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/iu.exec(value);
  if (hex) return [parseInt(hex[1]!, 16), parseInt(hex[2]!, 16), parseInt(hex[3]!, 16), 1];
  const rgb = /^rgb\((\d+) (\d+) (\d+)(?: \/ (\d+)%)?\)$/u.exec(value);
  if (rgb) {
    const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]) / 100;
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), alpha];
  }
  throw new Error(`Cannot read the colour ${value}`);
}

function over([red, green, blue, alpha]: Rgba, [baseRed, baseGreen, baseBlue]: Rgba): Rgba {
  const mix = (channel: number, base: number) => Math.round(channel * alpha + base * (1 - alpha));
  return [mix(red, baseRed), mix(green, baseGreen), mix(blue, baseBlue), 1];
}

function luminance([red, green, blue]: Rgba): number {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The contrast of a token over a background token, which may itself be
 * translucent over a third (the page under it, white by default).
 */
function contrast(foreground: string, background: string, under = "surface"): number {
  const base = over(parseColour(tokenValue(under)), [255, 255, 255, 1]);
  const ground = over(parseColour(tokenValue(background)), base);
  const ink = over(parseColour(tokenValue(foreground)), ground);
  const [light, dark] = [luminance(ink), luminance(ground)].sort((a, b) => b - a) as [
    number,
    number,
  ];
  return (light + 0.05) / (dark + 0.05);
}

const text = 4.5;
const nonText = 3;

// [what, foreground token, background token, the minimum]; translucent backgrounds sit on the surface.
const pairs: ReadonlyArray<readonly [string, string, string, number]> = [
  ["strong text on the surface", "text-strong", "surface", text],
  ["strong text on the canvas", "text-strong", "canvas", text],
  ["strong text on the well", "text-strong", "well", text],
  ["strong text on a quiet button", "text-strong", "fill", text],
  ["strong text on a pressed quiet button", "text-strong", "fill-press", text],
  ["text on the surface", "text", "surface", text],
  ["text on the canvas", "text", "canvas", text],
  ["text on the chrome", "text", "chrome", text],
  ["text on the well", "text", "well", text],
  ["text on a neutral badge", "text", "fill", text],
  ["faint text on the surface", "text-faint", "surface", text],
  ["faint text on the canvas", "text-faint", "canvas", text],
  ["faint text on the chrome", "text-faint", "chrome", text],
  ["faint text on the well (off controls)", "text-faint", "well", text],
  ["a placeholder on a hovered select", "text-faint", "fill", text],
  ["an icon on the surface", "icon", "surface", nonText],
  ["an icon on a hovered icon button", "icon", "fill-hover", nonText],
  ["a field's edge on the surface", "line-strong", "surface", nonText],
  ["a field's edge on the canvas", "line-strong", "canvas", nonText],
  ["the chosen Segmented option's edge on the track", "line-strong", "well", nonText],
  ["a switch that is off, on the surface", "line-strong", "surface", nonText],
  ["a switch's knob on its off track", "surface", "line-strong", nonText],
  ["the accent on the surface", "accent", "surface", text],
  ["the accent on the canvas", "accent", "canvas", text],
  ["the accent on the well", "accent", "well", nonText],
  ["white words on the accent", "on-accent", "accent", text],
  ["white words on the accent under the pointer", "on-accent", "accent-hover", text],
  ["accent words on the accent tint", "accent-text", "accent-soft", text],
  ["a highlighted list item against the popup", "accent", "raised", nonText],
  ["words in a highlighted list item", "on-accent", "accent", text],
  ["the focus ring on the surface", "focus", "surface", nonText],
  ["the focus ring on the canvas", "focus", "canvas", nonText],
  ["white words on danger", "on-danger", "danger", text],
  ["white words on danger under the pointer", "on-danger", "danger-hover", text],
  ["an error edge on the surface", "danger", "surface", nonText],
  ["danger words on the surface", "danger-text", "surface", text],
  ["danger words on the danger tint", "danger-text", "danger-soft", text],
  ["success words on the success tint", "success-text", "success-soft", text],
  ["warning words on the warning tint", "warning-text", "warning-soft", text],
  ["a success mark on the surface", "success", "surface", nonText],
  ["a success mark on the canvas", "success", "canvas", nonText],
  ["a warning mark on the canvas", "warning", "canvas", nonText],
];

describe("token contrast", () => {
  it.each(pairs)("%s meets its minimum", (_what, foreground, background, minimum) => {
    expect(contrast(foreground, background)).toBeGreaterThanOrEqual(minimum);
  });

  it("measures the known pairs as published (a check on the measuring itself)", () => {
    expect(contrast("accent", "surface")).toBeCloseTo(5.87, 2);
    expect(contrast("line-strong", "well")).toBeCloseTo(3.53, 2);
    expect(contrast("text-faint", "fill")).toBeCloseTo(4.73, 2);
  });

  it("would catch a selection cue that is too faint", () => {
    // The thumb's own fill and the old edge colour, against the track.
    expect(contrast("raised", "well")).toBeLessThan(nonText);
    expect(contrast("line", "well")).toBeLessThan(nonText);
  });
});

describe("the components use the measured tokens", () => {
  it("marks the chosen Segmented option with an edge in --ui-line-strong", () => {
    expect(chosenMark.split(" ")).toEqual(
      expect.arrayContaining(["inset-ring", "inset-ring-line-strong"]),
    );
    const segmented = readFileSync(path.join(uiDirectory, "Segmented.tsx"), "utf8");
    expect(segmented).toContain("data-checked:inset-ring data-checked:inset-ring-line-strong");
  });

  it("highlights a list item with the accent and white words", () => {
    expect(highlightedItem.split(" ")).toEqual([
      "data-highlighted:bg-accent",
      "data-highlighted:text-on-accent",
    ]);
    const select = readFileSync(path.join(uiDirectory, "Select.tsx"), "utf8");
    expect(select).toContain("highlightedItem");
    expect(select).not.toContain("data-highlighted:bg-fill");
  });
});
