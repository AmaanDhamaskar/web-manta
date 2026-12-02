// The shared test helpers are tested too: each check must catch what it is for,
// or a block could pass it without meeting the contract.

import { createRegistry, field, imageSchema, linkSchema } from "@builder/site-model";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import * as z from "zod";

import { headerStyles } from "../blocks/header/styles";
import { defineBlock } from "../contract/define-block";
import { defineBlockComponent, type BlockComponentProps } from "../contract/renderable";
import { PageTitleHeading } from "../render/SectionRenderer";
import {
  checkBlock,
  expectRendersAccessibly,
  headingProblems,
  headingProblemsInEverySample,
  scanSample,
  scannedModes,
} from "./check-block";
import { rulesOffInJsdom, scanAccessibility } from "./accessibility";
import { findStyleProblems, parseCss } from "./css-check";
import { longestWordsKinds } from "./longest-words";
import { fieldsWithoutText, missingFromSample } from "./schema-checks";

describe("findStyleProblems", () => {
  const rule = (declaration: string, selector = ".sb-header") => `${selector} { ${declaration}; }`;
  const problems = (declaration: string, selector?: string) =>
    findStyleProblems(rule(declaration, selector), { blockType: "header" });

  it("passes the header's stylesheet", () => {
    expect(findStyleProblems(headerStyles, { blockType: "header" })).toEqual([]);
  });

  it("finds a colour written as a value, in any notation, in any property", () => {
    for (const declaration of [
      "color: #fff",
      "background: #1f6f5cff",
      "border: 1px solid rgb(0 0 0)",
      "box-shadow: 0 0 4px rgba(0, 0, 0, 0.2)",
      "color: hsl(10 50% 50%)",
      "color: oklch(0.5 0.1 200)",
      "outline-color: red",
      "background-color: White",
      "color: CanvasText",
      "text-decoration-color: color(srgb 1 0 0)",
    ]) {
      expect(problems(declaration), declaration).toHaveLength(1);
    }
    for (const declaration of [
      "color: var(--site-color-text)",
      "background: transparent",
      "border-color: currentColor",
      'content: "red"',
      "border-bottom: 2px solid var(--site-color-border)",
    ]) {
      expect(problems(declaration), declaration).toEqual([]);
    }
  });

  it("finds a font or a text size not from a variable, and the font shorthand", () => {
    expect(problems("font-family: Georgia, serif")).toHaveLength(1);
    expect(problems("font-family: var(--site-font-display)")).toHaveLength(2);
    expect(problems("font-size: 16px")).toHaveLength(1);
    expect(problems("font-size: 1.2em")).toHaveLength(1);
    expect(problems("font-size: smaller")).toHaveLength(1);
    expect(problems("font-size: calc(var(--site-text-lg) + 2px)")).toHaveLength(1);
    expect(problems("font-size: var(--site-space-3)")).toHaveLength(1);
    expect(problems("font: 700 1rem var(--site-font-body)")).toHaveLength(1);
    expect(problems("font-family: var(--site-font-heading)")).toEqual([]);
    expect(problems("font-size: var(--site-text-xl)")).toEqual([]);
    expect(problems("font-size: calc(var(--site-text-lg) * 1.25)")).toEqual([]);
  });

  it("finds a line height not from a --site-leading-* variable", () => {
    for (const declaration of [
      "line-height: 1.2",
      "line-height: 24px",
      "line-height: normal",
      "line-height: calc(1.5)",
      "line-height: var(--site-text-lg)",
    ]) {
      expect(problems(declaration), declaration).toEqual([
        `".sb-header" { ${declaration} }: line heights are var(--site-leading-body) or var(--site-leading-heading), each alone, or in calc(), min(), max() or clamp() with other such variables and plain numbers (no unit)`,
      ]);
    }
    for (const declaration of [
      "line-height: var(--site-leading-body)",
      "line-height: calc(var(--site-leading-heading) * 1.1)",
      "line-height: inherit",
    ]) {
      expect(problems(declaration), declaration).toEqual([]);
    }
  });

  it("finds a margin, padding or gap not from a --site-space-* variable", () => {
    for (const declaration of [
      "margin: 1rem",
      "padding: 0 12px",
      "gap: 8px",
      "margin-top: 5%",
      "padding-inline: 1em",
      "row-gap: calc(1rem + var(--site-space-1))",
      "margin: min(var(--site-space-4), 5vw)",
      "padding: var(--site-space-2, 8px)",
      "padding: calc(var(--site-radius-md) * 2)",
      "margin-block: var(--site-text-xl)",
      "gap: var(--site-width-content)",
      "padding: calc(2 * 3)",
    ]) {
      expect(problems(declaration), declaration).toHaveLength(1);
    }
    for (const declaration of [
      "margin: 0 auto",
      "padding: var(--site-space-3) var(--site-space-gutter)",
      "gap: var(--site-space-2)",
      "margin-top: calc(-1 * var(--site-space-2))",
      "padding: calc(var(--site-space-2) * 2)",
      "margin-inline: max(var(--site-space-2), var(--site-space-gutter))",
      "padding: inherit",
    ]) {
      expect(problems(declaration), declaration).toEqual([]);
    }
  });

  it("finds a corner not from a --site-radius-* variable", () => {
    expect(problems("border-radius: 4px")).toHaveLength(1);
    expect(problems("border-top-left-radius: 50%")).toHaveLength(1);
    expect(problems("border-radius: var(--site-space-2)")).toHaveLength(1);
    expect(problems("border-radius: calc(var(--site-space-2) * 2)")).toHaveLength(1);
    expect(problems("border-radius: calc(4px + var(--site-radius-sm))")).toHaveLength(1);
    expect(problems("border-radius: var(--site-radius-md)")).toEqual([]);
    expect(problems("border-radius: calc(var(--site-radius-md) * 2)")).toEqual([]);
    expect(problems("border-radius: var(--site-radius-md) / var(--site-radius-sm)")).toEqual([]);
    expect(problems("border-radius: 0")).toEqual([]);
  });

  it("leaves sizes, positions and letter spacing free", () => {
    for (const declaration of [
      "width: 12rem",
      "max-width: 36rem",
      "inset: 0",
      "inset-inline: auto 1rem",
      "min-height: 2.75rem",
      "grid-template-columns: minmax(0, 1fr) 20rem",
      "letter-spacing: 0.02em",
      "text-underline-offset: 0.35em",
    ]) {
      expect(problems(declaration), declaration).toEqual([]);
    }
  });

  it("lets color-mix() mix brand colours with each other, transparent and currentColor, and no literal colour", () => {
    for (const declaration of [
      "background-color: color-mix(in srgb, var(--site-color-primary) 20%, transparent)",
      "border-color: color-mix(in oklch, var(--site-color-text), currentColor)",
      "color: color-mix(in srgb, var(--site-color-primary), var(--site-color-background))",
    ]) {
      expect(problems(declaration), declaration).toEqual([]);
    }
    for (const declaration of [
      "background-color: color-mix(in srgb, var(--site-color-primary), white)",
      "background-color: color-mix(in srgb, var(--site-color-primary) 40%, #000)",
      "color: color-mix(in oklch, var(--site-color-text), oklch(0.5 0.1 200))",
    ]) {
      expect(problems(declaration), declaration).toHaveLength(1);
    }
  });

  it("finds anything that would fetch a file, so no block loads from another host", () => {
    for (const declaration of [
      "background: url(https://other.example/x.png)",
      'background-image: url("x.png")',
      'background-image: image-set("a.png" 1x, "b.png" 2x)',
      "background-image: -webkit-image-set(url(a.png) 1x)",
      "mask: url(#m)",
      "list-style-image: URL(dot.gif)",
      "border-image: cross-fade(url(a.png), url(b.png))",
    ]) {
      expect(problems(declaration), declaration).not.toEqual([]);
      expect(problems(declaration).join(" "), declaration).toContain("loads nothing");
    }
    expect(problems('content: "url(x)"')).toEqual([]);
  });

  // Each stylesheet here made Chromium 158 fetch its file (docs/decisions.md, M2-T17).
  it("refuses every spelling of a fetch that Chromium was measured to honour, escapes included", () => {
    const escape = "a backslash escape outside quotes";
    for (const [stylesheet, expected] of [
      [String.raw`.sb-header { background-image: \75 rl(x.png); }`, escape],
      [String.raw`.sb-header { background-image: u\72 l(x.png); }`, escape],
      [String.raw`.sb-header { background-image: \000055RL(x.png); }`, escape],
      [String.raw`.sb-header { background-image: \u\r\l(x.png); }`, escape],
      [String.raw`.sb-header { background-image: \69mage-set("x.png" 1x); }`, escape],
      [String.raw`.sb-header { b\61 ckground-image: url(x.png); }`, escape],
      [String.raw`@\69mport "x.css";`, escape],
      [`.sb-header { background-image: -webkit-image-set("x.png" 1x); }`, "loads nothing"],
      [`.sb-header::before { content: url(x.png); }`, "loads nothing"],
      [`.sb-header { cursor: url(x.png), auto; }`, "loads nothing"],
      [`.sb-header { filter: url(x.svg#f); }`, "loads nothing"],
      [`.sb-header { shape-outside: url(x.png); }`, "loads nothing"],
      [
        `.sb-header { border-image: -webkit-cross-fade(url(a.png), url(b.png), 50%) 4; }`,
        "loads nothing",
      ],
      [`@import url(x.css);`, "a statement outside any rule"],
      [`@import "x.css";`, "a statement outside any rule"],
      [
        `@font-face { font-family: "F"; src: url(x.woff2); } .sb-header { font-family: "F"; }`,
        '"@font-face" does not belong',
      ],
    ] as const) {
      const found = findStyleProblems(stylesheet, { blockType: "header" });
      expect(found.join(" "), stylesheet).toContain(expected);
    }
  });

  it("refuses image(), src(), element() and cross-fade() too, though Chromium 158 fetched nothing for them", () => {
    for (const declaration of [
      'background-image: image("x.png")',
      'background-image: src("x.png")',
      "background-image: element(#x)",
      'background-image: cross-fade("a.png", "b.png")',
    ]) {
      expect(problems(declaration).join(" "), declaration).toContain("loads nothing");
    }
  });

  // Each of these made Chromium 158 fetch its file (docs/decisions.md, M2-T17): a
  // browser ends a string at an unescaped line break, and a backslash before a line
  // break continues it.
  it("reads strings as a browser does, so nothing hides after a line break or between strings", () => {
    const broken = "a quoted string runs onto a new line";
    for (const [stylesheet, expected] of [
      [`.sb-header { quotes: "a\n; background-image: url(x.png); quotes: "\n; }`, broken],
      [`.sb-header { quotes: "a\r; background-image: url(x.png); quotes: "\r; }`, broken],
      [`.sb-header { quotes: "a\f; background-image: url(x.png); quotes: "\f; }`, broken],
      [`.sb-header { quotes: "a\n; background-image: url(x.png); quotes: "\n; }`, "loads nothing"],
      [
        `.sb-header { quotes: "a\n; background-image: \\75 rl(x.png); quotes: "\n; }`,
        "a backslash escape outside quotes",
      ],
      [`.sb-header::before { content: "a\\\n" url(x.png) "b"; }`, "loads nothing"],
      [`.sb-header::before { content: "a\\\r\n" url(x.png) "b"; }`, "loads nothing"],
    ] as const) {
      const found = findStyleProblems(stylesheet, { blockType: "header" });
      expect(found.join(" "), JSON.stringify(stylesheet)).toContain(expected);
    }
    // A string continued on the next line is one string, not a broken one.
    expect(problems(`content: "a\\\nb"`)).toEqual([]);
    expect(problems(`content: "a\\\r\nb"`)).toEqual([]);
  });

  it("finds a bracket that closes nothing, reads on after it, and finds one left open", () => {
    expect(
      findStyleProblems(".sb-header { width: min(100%, 40rem)); padding: 13px; line-height: 1; }", {
        blockType: "header",
      }).map((problem) => problem.slice(problem.indexOf("}: ") + 3)),
    ).toEqual([
      'a ")" that closes no bracket: a browser drops this declaration and reads on after it, so close each bracket once',
      expect.stringMatching(/^margins, paddings and gaps are/u),
      expect.stringMatching(/^line heights are/u),
    ]);
    expect(problems("width: min(100%, 40rem")).toEqual([
      '".sb-header" { width: min(100%, 40rem; }: a bracket left open: a browser drops this declaration and the CSS after it, so close the bracket',
    ]);
    // Brackets inside strings do not count.
    expect(problems('content: "(" ")" "]" "[("')).toEqual([]);
  });

  it("finds a bracket that closes nothing in a selector or an at-rule's prelude", () => {
    const rule = (prelude: string) =>
      findStyleProblems(`${prelude} { .sb-header { width: 1px; } }`, { blockType: "header" });
    expect(
      findStyleProblems(".sb-header:not(.sb-header--centred)) { width: 77px; }", {
        blockType: "header",
      }),
    ).toEqual([
      '".sb-header:not(.sb-header--centred))": a ")" that closes no bracket, so close each bracket once',
    ]);
    expect(
      findStyleProblems('.sb-header[data-x="y"]] { width: 77px; }', { blockType: "header" }),
    ).toEqual([
      '".sb-header[data-x="y"]]": a "]" that closes no bracket, so close each bracket once',
    ]);
    expect(rule("@media (min-width: 1px))")).toEqual([
      '"@media (min-width: 1px))": a ")" that closes no bracket, so close each bracket once',
    ]);
    expect(rule("@container (min-width: 1px))")).toHaveLength(1);
    expect(rule("@media (min-width: 1px)), (min-width: 2px)")).toEqual([
      '"@media (min-width: 1px)), (min-width: 2px)": a ")" that closes no bracket, so close each bracket once',
    ]);
    // At every level: a rule inside an at-rule, and an at-rule inside another.
    expect(
      findStyleProblems(
        "@media (min-width: 1px) { .sb-header:not(.sb-header--centred)) { width: 77px; } }",
        { blockType: "header" },
      ),
    ).toEqual([
      '".sb-header:not(.sb-header--centred))": a ")" that closes no bracket, so close each bracket once',
    ]);
    expect(
      findStyleProblems(
        "@media (min-width: 1px) { @supports (display: grid)) { .sb-header { width: 1px; } } }",
        { blockType: "header" },
      ),
    ).toEqual([
      '"@supports (display: grid))": a ")" that closes no bracket, so close each bracket once',
    ]);
    // Sound selectors and preludes pass.
    for (const prelude of [
      "@media (min-width: 48rem) and (max-width: 64rem)",
      "@container name (min-width: 30rem)",
      "@supports (display: grid) and (not (display: inline-grid))",
    ]) {
      expect(rule(prelude), prelude).toEqual([]);
    }
    for (const selector of [
      '.sb-header[title="a)b"]',
      ".sb-header:not(.sb-header--centred)",
      ".sb-header:has(.sb-header__x)",
      ".sb-header:is(.sb-header--a, .sb-header--b)",
      ".sb-header__link:nth-child(2n+1)",
    ]) {
      expect(problems("display: block", selector), selector).toEqual([]);
    }
  });

  it("allows an escape inside a quoted string, and nowhere else", () => {
    expect(problems(String.raw`content: "\201C"`)).toEqual([]);
    expect(problems(String.raw`content: '\201C'`)).toEqual([]);
    expect(problems(String.raw`content: "x"\75 rl(x.png)`).join(" ")).toContain(
      "a backslash escape outside quotes",
    );
    expect(problems("display: block", String.raw`.sb-header\:wide`)).toEqual([
      String.raw`near ".sb-header\:wide { display: bl": a backslash escape outside quotes. A browser reads an escaped name as the name itself (\75 rl( is url(, which fetches a file), so write every name out plainly; an escape belongs only inside a quoted string, as in content: "\201C"`,
    ]);
  });

  it("finds a variable that does not exist, and a variable declared", () => {
    expect(problems("color: var(--site-color-txt)")).toEqual([
      '".sb-header" { color: var(--site-color-txt) }: "--site-color-txt" is not one of the --site-* variables',
    ]);
    expect(problems("color: var(--brand)")).toHaveLength(1);
    expect(problems("--sb-gap: 4px")).toHaveLength(1);
  });

  it("finds a selector that does not name the block's own class, and a class without the sb- prefix", () => {
    expect(problems("display: block", "a")).toHaveLength(1);
    expect(problems("display: block", ".sb-hero__title")).toHaveLength(1);
    expect(problems("display: block", ".sb-headers")).toHaveLength(1);
    expect(problems("display: block", ".sb-header .menu")).toHaveLength(1);
    expect(problems("display: block", ".sb-header__menu, .sb-header--centred a[href]")).toEqual([]);
    expect(findStyleProblems(".x { display: block; }")).toHaveLength(1);
  });

  it("reads rules inside @media and @supports, and refuses other at-rules and nested rules", () => {
    expect(
      findStyleProblems(
        "@media (min-width: 48rem) { @supports (display: grid) { .sb-header { color: #000; } } }",
        { blockType: "header" },
      ),
    ).toHaveLength(1);
    expect(findStyleProblems('@font-face { font-family: "X"; }')).toHaveLength(1);
    expect(findStyleProblems("@import url(x.css);")).toHaveLength(1);
    expect(
      findStyleProblems(".sb-header { .sb-header__x { color: red; } }", { blockType: "header" }),
    ).toHaveLength(1);
    expect(
      findStyleProblems(".sb-header { color: var(--site-color-text)", { blockType: "header" }),
    ).toHaveLength(1);
  });

  it("reads declarations exactly, comments and strings included", () => {
    const parsed = parseCss(
      '/* a; } */ .sb-x, .sb-y::after { content: "a;b}"; margin: 0 } @media (x) { .sb-z { gap: 0 } }',
    );
    expect(parsed.problems).toEqual([]);
    expect(parsed.selectors).toEqual([".sb-x", ".sb-y::after", ".sb-z"]);
    expect(parsed.declarations.map((d) => `${d.property}=${d.value}`)).toEqual([
      'content="a;b}"',
      "margin=0",
      "gap=0",
    ]);
  });
});

describe("fieldsWithoutText", () => {
  it("names every field, at any depth, with no label or no help text", () => {
    const schema = z.strictObject({
      good: field(z.string().max(4), { label: "Good", help: "Fine." }),
      bare: z.string().max(4),
      group: field(
        z.strictObject({ inner: field(z.string().max(4), { label: "Inner", help: "" }) }),
        {
          label: "Group",
          help: "A group.",
        },
      ),
      list: field(z.array(field(linkSchema, { label: "Item", help: "" })).max(2), {
        label: "List",
        help: "A list.",
      }),
    });
    expect(fieldsWithoutText(schema)).toEqual([
      "bare has no label",
      "bare has no help text",
      "group.inner has no help text",
      "list[] has no help text",
    ]);
  });
});

describe("missingFromSample", () => {
  const schema = z.strictObject({
    name: field(z.string().max(10), { label: "Name", help: "A name." }),
    picture: field(imageSchema, {
      label: "Picture",
      help: "A picture.",
      start: { alt: "" },
    }).exactOptional(),
    items: field(
      z
        .array(
          field(
            z.strictObject({
              title: field(z.string().max(10), { label: "Title", help: "A title." }),
              tags: field(
                z
                  .array(field(z.string().max(5), { label: "Tag", help: "A tag.", start: "x" }))
                  .max(3),
                {
                  label: "Tags",
                  help: "Tags.",
                },
              ),
            }),
            { label: "Item", help: "An item.", start: { title: "x", tags: [] } },
          ),
        )
        .max(4),
      { label: "Items", help: "Items." },
    ),
  });

  it("names every optional field left out and every list with no item, at any depth", () => {
    expect(missingFromSample(schema, { name: "x", items: [] })).toEqual([
      "picture is left out",
      "items has no item",
    ]);
    expect(
      missingFromSample(schema, {
        name: "x",
        picture: { alt: "" },
        items: [{ title: "a", tags: [] }],
      }),
    ).toEqual(["items[0].tags has no item"]);
    expect(
      missingFromSample(schema, {
        name: "x",
        picture: { alt: "" },
        items: [{ title: "a", tags: ["t"] }],
      }),
    ).toEqual([]);
  });
});

describe("scanAccessibility", () => {
  it("finds what jsdom can judge: a picture with no description, a link with no name, a field with no label", async () => {
    const { container } = render(
      <div>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- the scan must find this */}
        <img src="x.png" />
        {/* eslint-disable-next-line jsx-a11y/anchor-has-content -- the scan must find this */}
        <a href="/x" />
        <input type="text" />
      </div>,
    );
    const found = (await scanAccessibility(container)).map((problem) => problem.rule).sort();
    expect(found).toEqual(["image-alt", "label", "link-name"]);
  });

  it("passes markup with nothing wrong, and turns off only the rules that need a real browser", async () => {
    const { container } = render(
      <nav aria-label="Main">
        <a href="/x">Home</a>
      </nav>,
    );
    expect(await scanAccessibility(container)).toEqual([]);
    expect(rulesOffInJsdom).toEqual(["color-contrast", "link-in-text-block", "target-size"]);
  });
});

describe("scanSample", () => {
  // A toy block whose export markup alone has a picture with no description.
  const schema = z.strictObject({
    heading: field(z.string().min(1).max(40), { label: "Heading", help: "The main line." }),
  });
  const shifty = defineBlock({
    type: "shifty",
    label: "Shifty",
    description: "Accessible in the builder only.",
    placement: "page",
    layouts: [{ id: "plain", label: "Plain", schema }],
    defaults: { plain: { heading: "Hello" } },
  });
  function Shifty({ props, context }: BlockComponentProps<typeof shifty.layouts>) {
    const described = context.mode === "builder" ? { alt: "The shop" } : {};
    return (
      <section className="sb-shifty">
        <h2>{props.heading}</h2>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- the export's picture has no description on purpose */}
        <img src="shop.png" {...described} />
      </section>
    );
  }
  const block = defineBlockComponent(shifty, Shifty, "", {
    full: { plain: { heading: "Full" } },
    examples: [],
  });
  const registry = createRegistry({ blocks: [shifty], fonts: [] });

  it("is run by checkBlock on both markups", () => {
    expect(scannedModes).toEqual(["builder", "export"]);
  });

  it("passes the builder's markup and catches the problem in the export's, which visitors get", async () => {
    const sample = { block, layout: "plain", props: { heading: "Hi" }, registry };
    const builder = await scanSample({ ...sample, mode: "builder" });
    expect(builder).toMatchObject({ placeholder: false, present: true, problems: [] });
    const exported = await scanSample({ ...sample, mode: "export" });
    expect(exported.present).toBe(true);
    expect(exported.problems.map((problem) => problem.rule)).toEqual(["image-alt"]);
  });

  it("is what checkBlock runs on every sample it renders: the export's markup fails it", async () => {
    await expect(
      expectRendersAccessibly(block, "plain", { heading: "Hi" }, registry),
    ).rejects.toThrow(/^export mode: /u);
  });
});

// Toy blocks for the heading case: one heading field, two layouts, drawn by `draw`.
const toyHeadingSchema = z.strictObject({
  heading: field(z.string().min(1).max(40), { label: "Heading", help: "The main line." }),
});
const toyDefinition = (type: string, placement: "page" | "header") =>
  defineBlock({
    type,
    label: "Toy",
    description: "A toy block for the shared checks.",
    placement,
    layouts: [
      { id: "plain", label: "Plain", schema: toyHeadingSchema },
      { id: "boxed", label: "Boxed", schema: toyHeadingSchema },
    ],
    defaults: { plain: { heading: "Hello" }, boxed: { heading: "Hello" } },
  });
type ToyProps = BlockComponentProps<ReturnType<typeof toyDefinition>["layouts"]>;

function toyBlock(
  type: string,
  draw: (props: ToyProps) => ReactNode,
  options: {
    placement?: "page" | "header";
    examples?: { name: string; layout: "plain" | "boxed"; props: { heading: string } }[];
  } = {},
) {
  const definition = toyDefinition(type, options.placement ?? "page");
  const block = defineBlockComponent(
    definition,
    (props: ToyProps) => <section className={`sb-${type}`}>{draw(props)}</section>,
    "",
    {
      full: { plain: { heading: "Full" }, boxed: { heading: "Full" } },
      examples: options.examples ?? [],
    },
  );
  return { block, registry: createRegistry({ blocks: [definition], fonts: [] }) };
}

/** The toy's heading at the level the renderer gives, as the contract asks. */
function ownHeading({ props, headingLevel }: ToyProps) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return <Heading>{props.heading}</Heading>;
}

describe("headingProblems", () => {
  it("asks for exactly one h1 at level 1, none at level 2, and no level skipped", () => {
    expect(headingProblems([1, 2, 3, 3, 2], 1)).toEqual([]);
    expect(headingProblems([2, 3, 2], 2)).toEqual([]);
    expect(headingProblems([], 2)).toEqual([]);
    expect(headingProblems([], 1)).toEqual([
      "given heading level 1, it has 0 h1 headings: write exactly one, the block's own heading as an h1, or PageTitleHeading({ context }) if it has none (contract/renderable.tsx, HeadingLevel)",
    ]);
    expect(headingProblems([1, 2, 1], 1)).toHaveLength(1);
    expect(headingProblems([1], 2)).toEqual([
      "given heading level 2, it has 1 h1 headings: only the page's lead section, given level 1, writes one; write the block's heading at headingLevel",
    ]);
    expect(headingProblems([2, 4], 2)).toEqual([
      "an h4 follows an h2: a heading is at most one level below the one before it (contract/renderable.tsx, HeadingLevel)",
    ]);
    expect(headingProblems([3], 2)).toEqual([
      "an h3 follows an h1: a heading is at most one level below the one before it (contract/renderable.tsx, HeadingLevel)",
    ]);
    expect(headingProblems([2], 1)).toEqual([
      expect.stringContaining("0 h1 headings"),
      expect.stringContaining("an h2 follows the top of the page"),
    ]);
  });
});

describe("headingProblemsInEverySample", () => {
  const problemsOf = ({ block, registry }: ReturnType<typeof toyBlock>) =>
    headingProblemsInEverySample(block, "plain", registry);

  it("passes a block that writes its heading at the level it is given", () => {
    expect(problemsOf(toyBlock("follows", ownHeading))).toEqual([]);
  });

  it("fails a block that ignores headingLevel, in every sample, in both markups", () => {
    const ignoring = problemsOf(toyBlock("ignoring", ({ props }) => <h2>{props.heading}</h2>));
    // Two problems (no h1; an h2 at the top of the page) in each of 2 markups of
    // 6 samples: the starting content, the full sample and 4 longest-words samples.
    expect(longestWordsKinds).toHaveLength(4);
    expect(ignoring).toHaveLength(24);
    expect(ignoring.slice(0, 2)).toEqual([
      "the starting content, at heading level 1, in builder mode: given heading level 1, it has 0 h1 headings: write exactly one, the block's own heading as an h1, or PageTitleHeading({ context }) if it has none (contract/renderable.tsx, HeadingLevel)",
      "the starting content, at heading level 1, in builder mode: an h2 follows the top of the page: a heading is at most one level below the one before it (contract/renderable.tsx, HeadingLevel)",
    ]);
    const alwaysTop = problemsOf(toyBlock("always-top", ({ props }) => <h1>{props.heading}</h1>));
    expect(alwaysTop[0]).toMatch(
      /^the starting content, at heading level 2, in builder mode: given heading level 2, it has 1 h1/u,
    );
  });

  it("fails a block that skips a level", () => {
    const skipping = toyBlock("skipping", (props) => (
      <>
        {ownHeading(props)}
        <h4>Opening hours</h4>
      </>
    ));
    expect(problemsOf(skipping)[0]).toMatch(
      /^the starting content, at heading level 1, in builder mode: an h4 follows an h1/u,
    );
  });

  it("fails a block whose headings are wrong only in an export, in an example or in the longest words", () => {
    const exportOnly = toyBlock("export-only", (props) =>
      props.context.mode === "builder" ? ownHeading(props) : <h2>{props.props.heading}</h2>,
    );
    expect(problemsOf(exportOnly)[0]).toMatch(
      /^the starting content, at heading level 1, in export mode: /u,
    );
    const exampleOnly = toyBlock(
      "example-only",
      (props) => (props.props.heading === "Broken" ? <h3>Broken</h3> : ownHeading(props)),
      { examples: [{ name: "broken", layout: "plain", props: { heading: "Broken" } }] },
    );
    expect(problemsOf(exampleOnly)[0]).toMatch(/^example "broken", at heading level 1, /u);
    const longOnly = toyBlock("long-only", (props) =>
      props.props.heading.length > 20 ? <h2>{props.props.heading}</h2> : ownHeading(props),
    );
    expect(problemsOf(longOnly)[0]).toMatch(
      /^the longest-words sample \([\w-]+\), at heading level 1, /u,
    );
  });

  it("asks a block with no heading of its own for the page's title at level 1, and nothing in the shared header", () => {
    const silent = toyBlock("silent", ({ props }) => <p>{props.heading}</p>);
    expect(problemsOf(silent)[0]).toMatch(/at heading level 1, .*it has 0 h1 headings/u);
    const titled = toyBlock("titled", ({ props, context, headingLevel }) => (
      <>
        {headingLevel === 1 ? PageTitleHeading({ context }) : null}
        <p>{props.heading}</p>
      </>
    ));
    expect(problemsOf(titled)).toEqual([]);
    const header = toyBlock("masthead", ({ props }) => <p>{props.heading}</p>, {
      placement: "header",
    });
    expect(problemsOf(header)).toEqual([]);
  });
});

describe("checkBlock, run on a toy block that meets the contract", () => {
  const toy = toyBlock("toy", ownHeading);
  checkBlock(toy.block, { registry: toy.registry });

  it("registers the heading case for every layout", ({ task }) => {
    const checks = task.suite?.tasks.find(
      (candidate) => candidate.name === 'the "toy" block, through the shared checks',
    );
    const layouts = checks?.type === "suite" ? checks.tasks : [];
    for (const layout of ["plain", "boxed"]) {
      const suite = layouts.find((candidate) => candidate.name === `layout "${layout}"`);
      const names = suite?.type === "suite" ? suite.tasks.map((test) => test.name) : [];
      expect(names, layout).toContain(
        "writes its headings at the level the renderer gives, in every sample, for the builder and an export",
      );
    }
  });
});
