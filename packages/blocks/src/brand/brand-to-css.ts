// The brand as `--site-*` CSS variables: every colour, font, text size, space and
// corner a block's stylesheet uses comes from one of these, so the whole look of
// a site changes from the brand alone.
//
// A brand is the owner's content. Nothing the brand holds is ever written as it
// is except a colour that is exactly "#" and six lowercase hexadecimal digits;
// fonts, sizes, spaces and corners are looked up in fixed tables by the brand's
// choice, and anything a table does not have (a brand read with problems) gets
// the standard value. So no value can end a declaration or a rule.

import type { Brand, BrandColors } from "@builder/site-model";

import { fontStack } from "./fonts";

/** The colour variables, by the brand colour each one holds. */
export const colorVariables = {
  background: "--site-color-background",
  surface: "--site-color-surface",
  text: "--site-color-text",
  mutedText: "--site-color-muted-text",
  primary: "--site-color-primary",
  onPrimary: "--site-color-on-primary",
  accent: "--site-color-accent",
  border: "--site-color-border",
} as const satisfies Record<keyof BrandColors, string>;

/** What a colour that is not a valid colour is written as: a plain, readable look. */
const fallbackColors: Readonly<Record<keyof BrandColors, string>> = {
  background: "#ffffff",
  surface: "#f5f5f4",
  text: "#1c1917",
  mutedText: "#57534e",
  primary: "#1c1917",
  onPrimary: "#ffffff",
  accent: "#a8a29e",
  border: "#d6d3d1",
};

type Scale = Brand["type"]["scale"];
type Space = Brand["space"];
type Radius = Brand["radius"];

/** The text sizes, smallest to largest, for each text size choice. */
const textSizes: Readonly<Record<Scale, Readonly<Record<TextStep, string>>>> = {
  compact: {
    sm: "0.8125rem",
    base: "0.9375rem",
    lg: "1.0625rem",
    xl: "1.25rem",
    "2xl": "1.5rem",
    "3xl": "clamp(1.75rem, 1.4rem + 1.5vw, 2.25rem)",
    "4xl": "clamp(2rem, 1.5rem + 2.2vw, 2.75rem)",
  },
  default: {
    sm: "0.875rem",
    base: "1rem",
    lg: "1.125rem",
    xl: "1.375rem",
    "2xl": "1.75rem",
    "3xl": "clamp(2rem, 1.5rem + 2vw, 2.75rem)",
    "4xl": "clamp(2.25rem, 1.6rem + 2.8vw, 3.5rem)",
  },
  large: {
    sm: "1rem",
    base: "1.125rem",
    lg: "1.25rem",
    xl: "1.5rem",
    "2xl": "2rem",
    "3xl": "clamp(2.25rem, 1.7rem + 2.4vw, 3.25rem)",
    "4xl": "clamp(2.5rem, 1.8rem + 3.2vw, 4rem)",
  },
};

const textSteps = ["sm", "base", "lg", "xl", "2xl", "3xl", "4xl"] as const;
type TextStep = (typeof textSteps)[number];

/** The eight spacing steps at standard spacing, in rem; the other choices scale them. */
const spaceSteps = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4] as const;
const spaceFactor: Readonly<Record<Space, number>> = { tight: 0.75, normal: 1, airy: 1.25 };
/** The room above and below a section, and at the sides of the page. */
const sectionSpace: Readonly<Record<Space, string>> = {
  tight: "clamp(2rem, 1.5rem + 2vw, 3rem)",
  normal: "clamp(3rem, 2rem + 4vw, 5rem)",
  airy: "clamp(4rem, 2.5rem + 6vw, 7rem)",
};
const gutter: Readonly<Record<Space, string>> = {
  tight: "clamp(1rem, 0.75rem + 1vw, 1.5rem)",
  normal: "clamp(1rem, 0.5rem + 2.5vw, 2.5rem)",
  airy: "clamp(1.25rem, 0.5rem + 3.5vw, 3.5rem)",
};

/** Corners: small (controls), medium (pictures, buttons), large (panels), and pill (round ends). */
const radii: Readonly<Record<Radius, Readonly<Record<RadiusStep, string>>>> = {
  none: { sm: "0", md: "0", lg: "0", pill: "0" },
  small: { sm: "2px", md: "4px", lg: "8px", pill: "999px" },
  medium: { sm: "4px", md: "8px", lg: "16px", pill: "999px" },
  large: { sm: "8px", md: "16px", lg: "24px", pill: "999px" },
};
const radiusSteps = ["sm", "md", "lg", "pill"] as const;
type RadiusStep = (typeof radiusSteps)[number];

/** Every `--site-*` variable, in the order `brandToCss` writes them. */
export const siteVariableNames = Object.freeze([
  ...Object.values(colorVariables),
  "--site-font-heading",
  "--site-font-body",
  ...textSteps.map((step) => `--site-text-${step}`),
  "--site-leading-body",
  "--site-leading-heading",
  ...spaceSteps.map((_, index) => `--site-space-${index + 1}`),
  "--site-space-section",
  "--site-space-gutter",
  "--site-width-content",
  "--site-width-text",
  ...radiusSteps.map((step) => `--site-radius-${step}`),
] as const);
export type SiteVariableName = (typeof siteVariableNames)[number];

const colorPattern = /^#[0-9a-f]{6}$/u;

/**
 * Reads a value from a brand that may not be what its type says (a site read with
 * problems), without throwing: a getter that throws reads as missing.
 */
function read(from: unknown, key: string): unknown {
  try {
    return from !== null && typeof from === "object"
      ? (from as Record<string, unknown>)[key]
      : undefined;
  } catch {
    return undefined;
  }
}

/** The value of `key` in `table` for the brand's choice, or the table's value for `standard`. */
function choose<Key extends string, Value>(
  table: Readonly<Record<Key, Value>>,
  choice: unknown,
  standard: Key,
): Value {
  return typeof choice === "string" && Object.hasOwn(table, choice)
    ? table[choice as Key]
    : table[standard];
}

/** A rem value without trailing zeros: 0.1875rem. */
const rem = (value: number): string => `${Number(value.toFixed(4))}rem`;

/**
 * Every `--site-*` variable and its value for `brand`, as an object, for an
 * element's `style` in React. Never throws, whatever `brand` holds.
 */
export function brandVariables(brand: Brand): Readonly<Record<SiteVariableName, string>> {
  const colors = read(brand, "color");
  const type = read(brand, "type");
  const space = read(brand, "space");
  const radius = read(brand, "radius");
  const heading = read(type, "heading");
  const body = read(type, "body");
  const sizes = choose(textSizes, read(type, "scale"), "default");
  const factor = choose(spaceFactor, space, "normal");
  const corners = choose(radii, radius, "small");

  const values: Partial<Record<SiteVariableName, string>> = {};
  for (const [key, name] of Object.entries(colorVariables) as [keyof BrandColors, string][]) {
    const color = read(colors, key);
    values[name] =
      typeof color === "string" && colorPattern.test(color) ? color : fallbackColors[key];
  }
  values["--site-font-heading"] = fontStack(typeof heading === "string" ? heading : "");
  values["--site-font-body"] = fontStack(typeof body === "string" ? body : "");
  for (const step of textSteps) values[`--site-text-${step}`] = sizes[step];
  values["--site-leading-body"] = "1.6";
  values["--site-leading-heading"] = "1.15";
  spaceSteps.forEach((step, index) => {
    values[`--site-space-${index + 1}`] = rem(step * factor);
  });
  values["--site-space-section"] = choose(sectionSpace, space, "normal");
  values["--site-space-gutter"] = choose(gutter, space, "normal");
  values["--site-width-content"] = "72rem";
  values["--site-width-text"] = "40rem";
  for (const step of radiusSteps) values[`--site-radius-${step}`] = corners[step];
  return Object.freeze(values as Record<SiteVariableName, string>);
}

/**
 * The brand as CSS declarations, one per line (`--site-color-text: #2b2118;`), for
 * a root selector in a `<style>` element (`.sb-site { … }`, `:root { … }`) or for
 * an element's `style` attribute. Never throws, whatever `brand` holds.
 */
export function brandToCss(brand: Brand): string {
  const values = brandVariables(brand);
  return siteVariableNames.map((name) => `${name}: ${values[name]};`).join("\n");
}
