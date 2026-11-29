// The brand: colours, fonts, spacing, corners and voice. Blocks read it only
// through CSS variables, so a site's whole look changes from here.

import * as z from "zod";

import { choice, field } from "./labels";
import { limits } from "./limits";

/**
 * A colour, written one way only: "#" and six lowercase hexadecimal digits,
 * such as "#1f6f5c". No alpha, no names, no other notations, so contrast can be
 * computed from it directly, every export can write it as it is, and two equal
 * colours are always the same string.
 */
export const colorSchema = z.string().regex(/^#[0-9a-f]{6}$/u);
export type Color = z.infer<typeof colorSchema>;

/**
 * A font, by the id of an entry in the font list that `packages/blocks` owns
 * (lowercase words joined by hyphens, such as "source-serif-4"). This package
 * does not know the list; a registry offers it (`BlockRegistry.fonts()`).
 */
export const fontIdSchema = z
  .string()
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
export type FontId = z.infer<typeof fontIdSchema>;

const colour = (label: string, help: string) => field(colorSchema, { label, help });

export const brandColorsSchema = z.strictObject({
  background: colour("Page background", "The colour behind everything on the page."),
  surface: colour("Panel background", "The colour of cards and panels that sit on the page."),
  text: colour("Text", "The colour of most writing on the site."),
  mutedText: colour("Quiet text", "A softer colour for less important writing."),
  primary: colour("Main colour", "Your main brand colour, used for buttons and highlights."),
  onPrimary: colour("Button text", "The colour of writing on top of the main colour."),
  accent: colour("Accent colour", "A second colour for small touches."),
  border: colour("Lines", "The colour of dividing lines and outlines."),
});

export const brandSchema = z.strictObject({
  locked: field(z.boolean(), {
    label: "Keep my look",
    help: "When on, the AI won't change your colours, fonts or style.",
  }),
  color: field(brandColorsSchema, {
    label: "Brand colours",
    help: "The colours your site is made from.",
  }),
  type: field(
    z.strictObject({
      heading: field(fontIdSchema, {
        label: "Heading font",
        help: "The font for headings.",
      }),
      body: field(fontIdSchema, { label: "Text font", help: "The font for everything else." }),
      scale: choice(
        { compact: "Compact", default: "Standard", large: "Large" },
        { label: "Text size", help: "How large writing is across the site." },
      ),
    }),
    { label: "Fonts", help: "The fonts your site uses, and how large they are." },
  ),
  space: choice(
    { tight: "Snug", normal: "Standard", airy: "Roomy" },
    { label: "Spacing", help: "How much room there is around things." },
  ),
  radius: choice(
    { none: "Square", small: "Slightly rounded", medium: "Rounded", large: "Very rounded" },
    { label: "Corners", help: "How rounded the corners of buttons, pictures and panels are." },
  ),
  voice: field(
    z.strictObject({
      tone: field(z.string().max(limits.voiceTone), {
        label: "Tone of voice",
        help: "How your site should sound, such as “warm and down to earth”.",
      }),
      avoid: field(z.array(z.string().min(1).max(limits.voiceAvoidItem)).max(limits.voiceAvoid), {
        label: "Words to avoid",
        help: "Words or phrases the AI should never use for your business.",
      }),
    }),
    { label: "Voice", help: "How your site should sound when the AI writes for it." },
  ),
});

export type BrandColors = z.infer<typeof brandColorsSchema>;
export type Brand = z.infer<typeof brandSchema>;
