// A block's stylesheet is plain CSS, kept as text in the block's `styles.ts`:
//
//   export const headerStyles = css`
//     .sb-header { … }
//   `;
//
// Text, not a `.css` file the code imports, because importing a `.css` file is a
// bundler feature that does not work in all three places a block renders: Next.js
// (Turbopack) treats every `.css` import from a component as a stylesheet of the
// app and refuses to hand it over as text, even with a `?raw` rule; Vite and
// `react-dom/server` each need something else again. Text in a module works in all
// of them with no build step, and the exports write it out as `.css` files.
//
// The `css` tag only joins the text as written: it takes no values, so a
// stylesheet cannot be built from anything but its own words, and Prettier formats
// the text inside it as CSS.

/** Plain CSS, exactly as written (backslashes kept, as CSS expects them). */
export function css(strings: TemplateStringsArray, ...values: never[]): string {
  if (values.length > 0) throw new Error("A stylesheet takes no values: write the CSS out.");
  return strings.raw.join("");
}
